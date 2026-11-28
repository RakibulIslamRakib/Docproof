import {
  EXPECTED_FIELDS,
  validateEvidenceQuote,
  type DocumentType,
  type ExtractedFieldResult,
  type FieldValueType,
} from '@docproof/shared';

export interface ValidatedFieldRecord {
  fieldName: string;
  fieldType: FieldValueType;
  value: string | null;
  evidenceQuote: string | null;
  startOffset: number | null;
  endOffset: number | null;
  isGap: boolean;
  gapReason: string | null;
}

export function validateExtractedFields(
  documentType: DocumentType,
  parsedText: string,
  extractedFields: Record<string, ExtractedFieldResult>,
): ValidatedFieldRecord[] {
  const expectedDefs = EXPECTED_FIELDS[documentType];

  return expectedDefs.map((def) => {
    const raw = extractedFields[def.field];
    if (!raw || raw.value === null || raw.value === undefined) {
      return {
        fieldName: def.field,
        fieldType: def.type,
        value: null,
        evidenceQuote: null,
        startOffset: null,
        endOffset: null,
        isGap: true,
        gapReason: raw?.reason || 'Field not present in document',
      };
    }

    const match = validateEvidenceQuote(parsedText, raw.evidenceQuote);
    if (!match.isValid) {
      return {
        fieldName: def.field,
        fieldType: def.type,
        value: null,
        evidenceQuote: null,
        startOffset: null,
        endOffset: null,
        isGap: true,
        gapReason: 'Evidence quote not found verbatim in source text',
      };
    }

    return {
      fieldName: def.field,
      fieldType: def.type,
      value: String(raw.value),
      evidenceQuote: raw.evidenceQuote,
      startOffset: match.startOffset,
      endOffset: match.endOffset,
      isGap: false,
      gapReason: null,
    };
  });
}
