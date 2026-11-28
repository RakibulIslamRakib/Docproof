import { readFile } from 'node:fs/promises';
import type { PrismaClient } from '@docproof/database';
import type { DocumentType } from '@docproof/shared';
import { parsePdfBuffer } from './pdf-parser.service.js';
import { GeminiExtractorService } from './gemini-extractor.service.js';
import { validateExtractedFields } from './evidence-validator.service.js';
import { persistExtractedValuesWithCarryOver } from './carryover.service.js';
import { resolveRuntimeLlmConfig } from './llm-settings.service.js';

export interface ExtractionProcessorDeps {
  prisma: PrismaClient;
  extractor?: GeminiExtractorService;
  parsePdf?: (buffer: Buffer) => Promise<string>;
  readPdfFile?: (filePath: string) => Promise<Buffer>;
  attemptNumber?: number;
  maxAttempts?: number;
}

export async function processDocumentVersionExtraction(
  versionId: string,
  deps: ExtractionProcessorDeps,
): Promise<{ status: 'skipped' | 'extracted' | 'failed' | 'superseded' }> {
  const {
    prisma,
    extractor = new GeminiExtractorService(undefined, () =>
      resolveRuntimeLlmConfig(prisma),
    ),
    parsePdf = parsePdfBuffer,
    readPdfFile = (filePath: string) => readFile(filePath),
    attemptNumber = 1,
    maxAttempts = 1,
  } = deps;

  // Atomic claim: prevents duplicate or superseded execution.
  const claimedRows = await prisma.$executeRaw`
    UPDATE document_versions
    SET extraction_status = 'extracting', updated_at = NOW()
    WHERE id = ${versionId} AND extraction_status = 'queued'
  `;

  if (claimedRows === 0) {
    return { status: 'skipped' };
  }

  const version = await prisma.documentVersion.findUnique({
    where: { id: versionId },
    include: { document: true },
  });

  if (!version) {
    return { status: 'skipped' };
  }

  try {
    const buffer = await readPdfFile(version.filePath);
    const parsedText = await parsePdf(buffer);
    const docType = version.document.type as DocumentType;

    const extracted = await extractor.extract(docType, parsedText);
    const validatedFields = validateExtractedFields(
      docType,
      parsedText,
      extracted.fields,
    );

    const outcome = await prisma.$transaction(async (tx) => {
      const fresh = await tx.documentVersion.findUnique({
        where: { id: version.id },
        select: { extractionStatus: true },
      });

      if (!fresh || fresh.extractionStatus === 'superseded') {
        return 'superseded' as const;
      }

      await persistExtractedValuesWithCarryOver(tx, {
        documentId: version.documentId,
        versionId: version.id,
        versionNumber: version.versionNumber,
        parsedText,
        fields: validatedFields,
      });

      await tx.documentVersion.update({
        where: { id: version.id },
        data: {
          parsedText,
          promptLog: extracted.promptLog,
          rawResponse: extracted.rawResponse,
          extractionStatus: 'extracted',
          errorMessage: null,
        },
      });

      return 'extracted' as const;
    });

    return { status: outcome };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : 'Unknown extraction error';

    if (attemptNumber < maxAttempts) {
      await prisma.documentVersion.updateMany({
        where: {
          id: version.id,
          extractionStatus: 'extracting',
        },
        data: {
          extractionStatus: 'queued',
          errorMessage,
        },
      });
      throw err;
    }

    await prisma.documentVersion.updateMany({
      where: {
        id: version.id,
        extractionStatus: 'extracting',
      },
      data: {
        extractionStatus: 'failed',
        errorMessage,
      },
    });

    return { status: 'failed' };
  }
}
