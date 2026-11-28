import type { Prisma } from '@docproof/database';
import { normalizeWhitespace, validateEvidenceQuote } from '@docproof/shared';
import type { ValidatedFieldRecord } from './evidence-validator.service.js';

export interface PreviousFieldSnapshot {
  id: string;
  fieldName: string;
  value: string | null;
  evidenceQuote: string | null;
  isGap: boolean;
  gapReason: string | null;
  review: {
    action: 'approved' | 'corrected';
    correctedValue: string | null;
    note: string | null;
    reviewedAt: Date;
  } | null;
}

export interface CarryOverDecision {
  status: 'pending' | 'carried_over';
  previousValueId: string | null;
  clonedReview: {
    action: 'approved' | 'corrected';
    correctedValue: string | null;
    note: string | null;
    reviewedAt: Date;
  } | null;
}

export function evaluateFieldCarryOver(
  newField: ValidatedFieldRecord,
  newParsedText: string,
  prevField: PreviousFieldSnapshot | undefined,
): CarryOverDecision {
  if (!prevField) {
    return {
      status: 'pending',
      previousValueId: null,
      clonedReview: null,
    };
  }

  let isUnchanged = false;

  if (!newField.isGap && !prevField.isGap) {
    const quoteStillPresent = validateEvidenceQuote(
      newParsedText,
      prevField.evidenceQuote,
    ).isValid;
    const valueMatches =
      normalizeWhitespace(prevField.value ?? '') ===
      normalizeWhitespace(newField.value ?? '');
    isUnchanged = quoteStillPresent && valueMatches;
  } else if (newField.isGap && prevField.isGap) {
    isUnchanged =
      normalizeWhitespace(prevField.gapReason ?? '') ===
      normalizeWhitespace(newField.gapReason ?? '');
  }

  if (isUnchanged) {
    return {
      status: 'carried_over',
      previousValueId: prevField.id,
      clonedReview: prevField.review
        ? {
            action: prevField.review.action,
            correctedValue: prevField.review.correctedValue,
            note: prevField.review.note,
            reviewedAt: prevField.review.reviewedAt,
          }
        : null,
    };
  }

  return {
    status: 'pending',
    previousValueId: prevField.id,
    clonedReview: null,
  };
}

export async function supersedeInFlightVersions(
  tx: Prisma.TransactionClient,
  documentId: string,
  beforeVersionNumber: number,
): Promise<number> {
  const result = await tx.documentVersion.updateMany({
    where: {
      documentId,
      versionNumber: { lt: beforeVersionNumber },
      extractionStatus: { in: ['queued', 'extracting'] },
    },
    data: {
      extractionStatus: 'superseded',
    },
  });
  return result.count;
}

export async function persistExtractedValuesWithCarryOver(
  tx: Prisma.TransactionClient,
  params: {
    documentId: string;
    versionId: string;
    versionNumber: number;
    parsedText: string;
    fields: ValidatedFieldRecord[];
  },
): Promise<void> {
  const prevVersion = await tx.documentVersion.findFirst({
    where: {
      documentId: params.documentId,
      versionNumber: { lt: params.versionNumber },
      extractionStatus: 'extracted',
    },
    orderBy: { versionNumber: 'desc' },
    include: {
      values: {
        include: { review: true },
      },
    },
  });

  const prevByField = new Map<string, PreviousFieldSnapshot>();
  if (prevVersion) {
    for (const v of prevVersion.values) {
      prevByField.set(v.fieldName, {
        id: v.id,
        fieldName: v.fieldName,
        value: v.value,
        evidenceQuote: v.evidenceQuote,
        isGap: v.isGap,
        gapReason: v.gapReason,
        review: v.review
          ? {
              action: v.review.action,
              correctedValue: v.review.correctedValue,
              note: v.review.note,
              reviewedAt: v.review.reviewedAt,
            }
          : null,
      });
    }
  }

  for (const field of params.fields) {
    const decision = evaluateFieldCarryOver(
      field,
      params.parsedText,
      prevByField.get(field.fieldName),
    );

    // Idempotent insert: ON CONFLICT (version_id, field_name) DO NOTHING
    const existing = await tx.extractedValue.findUnique({
      where: {
        versionId_fieldName: {
          versionId: params.versionId,
          fieldName: field.fieldName,
        },
      },
    });
    if (existing) {
      continue;
    }

    const created = await tx.extractedValue.create({
      data: {
        versionId: params.versionId,
        fieldName: field.fieldName,
        fieldType: field.fieldType,
        value: field.value,
        evidenceQuote: field.evidenceQuote,
        startOffset: field.startOffset,
        endOffset: field.endOffset,
        isGap: field.isGap,
        gapReason: field.gapReason,
        status: decision.status,
        previousValueId: decision.previousValueId,
      },
    });

    if (decision.clonedReview) {
      await tx.valueReview.create({
        data: {
          extractedValueId: created.id,
          action: decision.clonedReview.action,
          correctedValue: decision.clonedReview.correctedValue,
          note: decision.clonedReview.note,
          reviewedAt: decision.clonedReview.reviewedAt,
        },
      });
    }
  }
}
