import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Queue } from 'bullmq';
import type { PrismaClient } from '@docproof/database';
import {
  reviewValueRequestSchema,
  type CreateDocumentResponseDto,
  type DocumentDetailDto,
  type DocumentListItemDto,
  type DocumentType,
  type ExtractionStatus,
  type FieldValueType,
  type ValueStatus,
} from '@docproof/shared';
import {
  enqueueExtractionJob,
  type ExtractionJobPayload,
} from '../queue/extraction.queue.js';
import { computeProgressCounts } from '../services/progress.service.js';
import { supersedeInFlightVersions } from '../services/carryover.service.js';

export interface RoutesDeps {
  prisma: PrismaClient;
  queue: Pick<Queue<ExtractionJobPayload>, 'add' | 'getJob'>;
  uploadDir: string;
}

const VALID_DOC_TYPES = new Set<DocumentType>(['invoice', 'lease', 'market_report']);

export async function registerDocumentRoutes(
  app: FastifyInstance,
  deps: RoutesDeps,
): Promise<void> {
  const { prisma, queue, uploadDir } = deps;

  app.get('/health', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  });

  app.get('/documents', async () => {
    const docs = await prisma.document.findMany({
      orderBy: { updatedAt: 'desc' },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
          include: {
            values: {
              select: { status: true },
            },
          },
        },
      },
    });

    const items: DocumentListItemDto[] = docs.map((doc) => {
      const currentVersion =
        doc.versions.find((v) => v.versionNumber === doc.currentVersionNumber) ??
        doc.versions[0];

      return {
        id: doc.id,
        type: doc.type as DocumentType,
        title: doc.title,
        currentVersionNumber: doc.currentVersionNumber,
        extractionStatus: (currentVersion?.extractionStatus ?? 'queued') as ExtractionStatus,
        errorMessage: currentVersion?.errorMessage ?? null,
        progress: computeProgressCounts(
          (currentVersion?.values ?? []).map((v) => ({
            status: v.status as ValueStatus,
          })),
        ),
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
      };
    });

    return { documents: items };
  });

  app.post('/documents', async (request, reply) => {
    const parts = request.parts();
    let type: string | undefined;
    let title: string | undefined;
    let fileName: string | undefined;
    let fileBuffer: Buffer | undefined;

    for await (const part of parts) {
      if (part.type === 'file') {
        fileName = part.filename || 'document.pdf';
        fileBuffer = await part.toBuffer();
      } else if (part.fieldname === 'type') {
        type = String(part.value);
      } else if (part.fieldname === 'title') {
        title = String(part.value);
      }
    }

    if (!type || !VALID_DOC_TYPES.has(type as DocumentType)) {
      return reply.status(400).send({
        error: 'Invalid or missing document type (expected invoice, lease, or market_report)',
      });
    }
    if (!title || title.trim().length === 0) {
      return reply.status(400).send({ error: 'Missing document title' });
    }
    if (!fileBuffer || fileBuffer.length === 0) {
      return reply.status(400).send({ error: 'Missing PDF file' });
    }
    if (!fileBuffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      return reply.status(400).send({ error: 'Uploaded file is not a valid PDF' });
    }

    await mkdir(uploadDir, { recursive: true });
    const fileHash = createHash('sha256').update(fileBuffer).digest('hex');
    const safeName = (fileName || 'document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const diskName = `${Date.now()}-${fileHash.slice(0, 8)}-${safeName}`;
    const filePath = path.join(uploadDir, diskName);
    await writeFile(filePath, fileBuffer);

    const created = await prisma.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          type: type as DocumentType,
          title: title.trim(),
          currentVersionNumber: 1,
        },
      });

      const version = await tx.documentVersion.create({
        data: {
          documentId: doc.id,
          versionNumber: 1,
          fileName: safeName,
          filePath,
          fileHash,
          extractionStatus: 'queued',
        },
      });

      return { doc, version };
    });

    try {
      await enqueueExtractionJob(queue, created.version.id);
    } catch (err) {
      request.log.warn(
        { err, versionId: created.version.id },
        'Redis enqueue failed after Postgres commit; background reconciler will pick up queued version',
      );
    }

    const response: CreateDocumentResponseDto = {
      documentId: created.doc.id,
      versionId: created.version.id,
      versionNumber: created.version.versionNumber,
      extractionStatus: 'queued',
    };

    return reply.status(201).send(response);
  });

  app.post<{ Params: { id: string } }>('/documents/:id/versions', async (request, reply) => {
    const { id } = request.params;
    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    const file = await request.file();
    if (!file) {
      return reply.status(400).send({ error: 'Missing PDF file' });
    }

    const fileBuffer = await file.toBuffer();
    if (fileBuffer.length === 0) {
      return reply.status(400).send({ error: 'Uploaded PDF file is empty' });
    }
    if (!fileBuffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      return reply.status(400).send({ error: 'Uploaded file is not a valid PDF' });
    }

    await mkdir(uploadDir, { recursive: true });
    const fileHash = createHash('sha256').update(fileBuffer).digest('hex');
    const safeName = (file.filename || 'document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const diskName = `${doc.id}-${Date.now()}-${fileHash.slice(0, 8)}-${safeName}`;
    const filePath = path.join(uploadDir, diskName);
    await writeFile(filePath, fileBuffer);

    const version = await prisma.$transaction(async (tx) => {
      const latestDoc = await tx.document.findUniqueOrThrow({
        where: { id: doc.id },
        select: { currentVersionNumber: true },
      });
      const nextVersionNumber = latestDoc.currentVersionNumber + 1;

      await supersedeInFlightVersions(tx, doc.id, nextVersionNumber);

      await tx.document.update({
        where: { id: doc.id },
        data: { currentVersionNumber: nextVersionNumber },
      });

      return tx.documentVersion.create({
        data: {
          documentId: doc.id,
          versionNumber: nextVersionNumber,
          fileName: safeName,
          filePath,
          fileHash,
          extractionStatus: 'queued',
        },
      });
    });

    try {
      await enqueueExtractionJob(queue, version.id);
    } catch (err) {
      request.log.warn(
        { err, versionId: version.id },
        'Redis enqueue failed after Postgres commit; background reconciler will pick up queued version',
      );
    }

    const response: CreateDocumentResponseDto = {
      documentId: doc.id,
      versionId: version.id,
      versionNumber: version.versionNumber,
      extractionStatus: 'queued',
    };

    return reply.status(201).send(response);
  });

  app.get<{ Params: { id: string }; Querystring: { version?: string } }>(
    '/documents/:id',
    async (request, reply) => {
      const { id } = request.params;
      const doc = await prisma.document.findUnique({
        where: { id },
        include: {
          versions: {
            orderBy: { versionNumber: 'desc' },
            select: {
              id: true,
              versionNumber: true,
              extractionStatus: true,
              errorMessage: true,
              createdAt: true,
            },
          },
        },
      });

      if (!doc) {
        return reply.status(404).send({ error: 'Document not found' });
      }

      const requestedVersion = request.query.version
        ? Number(request.query.version)
        : doc.currentVersionNumber;

      if (!Number.isInteger(requestedVersion) || requestedVersion < 1) {
        return reply.status(400).send({ error: 'Invalid version query parameter' });
      }

      const selectedVersion = await prisma.documentVersion.findUnique({
        where: {
          documentId_versionNumber: {
            documentId: doc.id,
            versionNumber: requestedVersion,
          },
        },
        include: {
          values: {
            orderBy: { createdAt: 'asc' },
            include: {
              review: true,
              previousValue: {
                include: {
                  version: { select: { versionNumber: true } },
                  review: true,
                },
              },
            },
          },
        },
      });

      if (!selectedVersion) {
        return reply.status(404).send({ error: `Version ${requestedVersion} not found` });
      }

      const progress = computeProgressCounts(
        selectedVersion.values.map((v) => ({ status: v.status as ValueStatus })),
      );

      const dto: DocumentDetailDto = {
        id: doc.id,
        type: doc.type as DocumentType,
        title: doc.title,
        currentVersionNumber: doc.currentVersionNumber,
        selectedVersion: {
          id: selectedVersion.id,
          versionNumber: selectedVersion.versionNumber,
          fileName: selectedVersion.fileName,
          parsedText: selectedVersion.parsedText,
          extractionStatus: selectedVersion.extractionStatus as ExtractionStatus,
          errorMessage: selectedVersion.errorMessage,
          createdAt: selectedVersion.createdAt.toISOString(),
          values: selectedVersion.values.map((v) => ({
            id: v.id,
            versionId: v.versionId,
            fieldName: v.fieldName,
            fieldType: v.fieldType as FieldValueType,
            value: v.value,
            evidenceQuote: v.evidenceQuote,
            startOffset: v.startOffset,
            endOffset: v.endOffset,
            isGap: v.isGap,
            gapReason: v.gapReason,
            status: v.status as ValueStatus,
            previousValueId: v.previousValueId,
            previousValue: v.previousValue
              ? {
                  id: v.previousValue.id,
                  versionNumber: v.previousValue.version.versionNumber,
                  fieldName: v.previousValue.fieldName,
                  value: v.previousValue.value,
                  evidenceQuote: v.previousValue.evidenceQuote,
                  isGap: v.previousValue.isGap,
                  gapReason: v.previousValue.gapReason,
                  status: v.previousValue.status as ValueStatus,
                  review: v.previousValue.review
                    ? {
                        id: v.previousValue.review.id,
                        extractedValueId: v.previousValue.review.extractedValueId,
                        action: v.previousValue.review.action,
                        correctedValue: v.previousValue.review.correctedValue,
                        note: v.previousValue.review.note,
                        reviewedAt: v.previousValue.review.reviewedAt.toISOString(),
                      }
                    : null,
                }
              : null,
            review: v.review
              ? {
                  id: v.review.id,
                  extractedValueId: v.review.extractedValueId,
                  action: v.review.action,
                  correctedValue: v.review.correctedValue,
                  note: v.review.note,
                  reviewedAt: v.review.reviewedAt.toISOString(),
                }
              : null,
          })),
        },
        versions: doc.versions.map((v) => ({
          id: v.id,
          versionNumber: v.versionNumber,
          extractionStatus: v.extractionStatus as ExtractionStatus,
          errorMessage: v.errorMessage,
          createdAt: v.createdAt.toISOString(),
        })),
        progress,
      };

      return dto;
    },
  );

  app.post<{ Params: { id: string } }>('/values/:id/review', async (request, reply) => {
    const { id } = request.params;
    const parsed = reviewValueRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Invalid review payload',
        details: parsed.error.flatten(),
      });
    }

    const existing = await prisma.extractedValue.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Extracted value not found' });
    }

    const { action, correctedValue, note } = parsed.data;
    const nextStatus = action === 'approved' ? 'approved' : 'corrected';

    const updated = await prisma.$transaction(async (tx) => {
      const review = await tx.valueReview.upsert({
        where: { extractedValueId: id },
        create: {
          extractedValueId: id,
          action,
          correctedValue: action === 'corrected' ? correctedValue!.trim() : null,
          note: note?.trim() || null,
        },
        update: {
          action,
          correctedValue: action === 'corrected' ? correctedValue!.trim() : null,
          note: note?.trim() || null,
          reviewedAt: new Date(),
        },
      });

      const value = await tx.extractedValue.update({
        where: { id },
        data: { status: nextStatus },
      });

      return { value, review };
    });

    return {
      id: updated.value.id,
      status: updated.value.status,
      review: {
        id: updated.review.id,
        extractedValueId: updated.review.extractedValueId,
        action: updated.review.action,
        correctedValue: updated.review.correctedValue,
        note: updated.review.note,
        reviewedAt: updated.review.reviewedAt.toISOString(),
      },
    };
  });

  app.get<{ Params: { id: string } }>('/documents/:id/progress', async (request, reply) => {
    const { id } = request.params;
    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    const currentVersion = await prisma.documentVersion.findUnique({
      where: {
        documentId_versionNumber: {
          documentId: doc.id,
          versionNumber: doc.currentVersionNumber,
        },
      },
      include: {
        values: { select: { status: true } },
      },
    });

    return computeProgressCounts(
      (currentVersion?.values ?? []).map((v) => ({
        status: v.status as ValueStatus,
      })),
    );
  });

  app.post<{ Params: { id: string } }>('/documents/:id/retry', async (request, reply) => {
    const { id } = request.params;
    const doc = await prisma.document.findUnique({ where: { id } });
    if (!doc) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    const version = await prisma.documentVersion.findUnique({
      where: {
        documentId_versionNumber: {
          documentId: doc.id,
          versionNumber: doc.currentVersionNumber,
        },
      },
    });

    if (!version) {
      return reply.status(404).send({ error: 'Current document version not found' });
    }

    const updated = await prisma.documentVersion.updateMany({
      where: { id: version.id, extractionStatus: 'failed' },
      data: {
        extractionStatus: 'queued',
        errorMessage: null,
      },
    });
    if (updated.count === 0) {
      return reply.status(409).send({
        error: `Cannot retry version in status "${version.extractionStatus}"`,
      });
    }

    const existingJob = await queue.getJob(`extract-${version.id}`);
    if (existingJob) {
      await existingJob.remove();
    }

    try {
      await enqueueExtractionJob(queue, version.id);
    } catch (err) {
      request.log.warn(
        { err, versionId: version.id },
        'Redis enqueue failed after Postgres commit; background reconciler will pick up queued version',
      );
    }

    return {
      documentId: doc.id,
      versionId: version.id,
      versionNumber: version.versionNumber,
      extractionStatus: 'queued',
    };
  });
}
