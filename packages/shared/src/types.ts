export type DocumentType = 'invoice' | 'lease' | 'market_report';

export type ExtractionStatus =
  | 'queued'
  | 'extracting'
  | 'extracted'
  | 'failed'
  | 'superseded';

export type ValueStatus =
  | 'pending'
  | 'approved'
  | 'corrected'
  | 'carried_over';

export type ReviewAction = 'approved' | 'corrected';

export type FieldValueType = 'string' | 'date' | 'money' | 'percent' | 'number';

export interface ExpectedFieldDefinition {
  field: string;
  type: FieldValueType;
}

export interface ProgressCounts {
  pending: number;
  approved: number;
  corrected: number;
  carried_over: number;
  total: number;
}

export interface ValueReviewDto {
  id: string;
  extractedValueId: string;
  action: ReviewAction;
  correctedValue: string | null;
  note: string | null;
  reviewedAt: string;
}

export interface PreviousValueDto {
  id: string;
  versionNumber: number;
  fieldName: string;
  value: string | null;
  evidenceQuote: string | null;
  isGap: boolean;
  gapReason: string | null;
  status: ValueStatus;
  review: ValueReviewDto | null;
}

export interface ExtractedValueDto {
  id: string;
  versionId: string;
  fieldName: string;
  fieldType: FieldValueType;
  value: string | null;
  evidenceQuote: string | null;
  startOffset: number | null;
  endOffset: number | null;
  isGap: boolean;
  gapReason: string | null;
  status: ValueStatus;
  previousValueId: string | null;
  previousValue: PreviousValueDto | null;
  review: ValueReviewDto | null;
}

export interface DocumentVersionSummaryDto {
  id: string;
  versionNumber: number;
  extractionStatus: ExtractionStatus;
  errorMessage: string | null;
  createdAt: string;
}

export interface DocumentListItemDto {
  id: string;
  type: DocumentType;
  title: string;
  currentVersionNumber: number;
  extractionStatus: ExtractionStatus;
  errorMessage: string | null;
  progress: ProgressCounts;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentDetailDto {
  id: string;
  type: DocumentType;
  title: string;
  currentVersionNumber: number;
  selectedVersion: {
    id: string;
    versionNumber: number;
    fileName: string;
    parsedText: string | null;
    extractionStatus: ExtractionStatus;
    errorMessage: string | null;
    createdAt: string;
    values: ExtractedValueDto[];
  };
  versions: DocumentVersionSummaryDto[];
  progress: ProgressCounts;
}

export interface CreateDocumentResponseDto {
  documentId: string;
  versionId: string;
  versionNumber: number;
  extractionStatus: ExtractionStatus;
}

export interface ReviewValueRequestDto {
  action: ReviewAction;
  correctedValue?: string;
  note?: string;
}

export type LlmProviderType = 'gemini' | 'openai' | 'anthropic';

export interface LlmSettingsDto {
  provider: LlmProviderType;
  model: string;
  baseUrl: string | null;
  hasApiKey: boolean;
  maskedApiKey: string | null;
  source: 'database' | 'env';
}

export interface UpdateLlmSettingsRequestDto {
  provider: LlmProviderType;
  model: string;
  baseUrl?: string | null;
  apiKey?: string;
}
