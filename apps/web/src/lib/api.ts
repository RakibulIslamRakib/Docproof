import type {
  CreateDocumentResponseDto,
  DocumentDetailDto,
  DocumentListItemDto,
  DocumentType,
  LlmSettingsDto,
  ReviewValueRequestDto,
  UpdateLlmSettingsRequestDto,
} from '@docproof/shared';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed with status ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchDocuments(): Promise<DocumentListItemDto[]> {
  const res = await fetch(`${API_URL}/documents`, { cache: 'no-store' });
  const data = await handleResponse<{ documents: DocumentListItemDto[] }>(res);
  return data.documents;
}

export async function fetchDocumentDetail(
  id: string,
  version?: number,
): Promise<DocumentDetailDto> {
  const query = version ? `?version=${version}` : '';
  const res = await fetch(`${API_URL}/documents/${id}${query}`, {
    cache: 'no-store',
  });
  return handleResponse<DocumentDetailDto>(res);
}

export async function uploadNewDocument(params: {
  type: DocumentType;
  title: string;
  file: File;
}): Promise<CreateDocumentResponseDto> {
  const form = new FormData();
  form.append('type', params.type);
  form.append('title', params.title);
  form.append('file', params.file);

  const res = await fetch(`${API_URL}/documents`, {
    method: 'POST',
    body: form,
  });
  return handleResponse<CreateDocumentResponseDto>(res);
}

export async function uploadNewVersion(
  documentId: string,
  file: File,
): Promise<CreateDocumentResponseDto> {
  const form = new FormData();
  form.append('file', file);

  const res = await fetch(`${API_URL}/documents/${documentId}/versions`, {
    method: 'POST',
    body: form,
  });
  return handleResponse<CreateDocumentResponseDto>(res);
}

export async function submitValueReview(
  valueId: string,
  payload: ReviewValueRequestDto,
): Promise<void> {
  const res = await fetch(`${API_URL}/values/${valueId}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await handleResponse(res);
}

export async function retryDocumentExtraction(documentId: string): Promise<void> {
  const res = await fetch(`${API_URL}/documents/${documentId}/retry`, {
    method: 'POST',
  });
  await handleResponse(res);
}

export async function fetchLlmSettings(): Promise<LlmSettingsDto> {
  const res = await fetch(`${API_URL}/settings/llm`, { cache: 'no-store' });
  return handleResponse<LlmSettingsDto>(res);
}

export async function updateLlmSettings(
  payload: UpdateLlmSettingsRequestDto,
): Promise<LlmSettingsDto> {
  const res = await fetch(`${API_URL}/settings/llm`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleResponse<LlmSettingsDto>(res);
}

export async function clearLlmApiKey(): Promise<LlmSettingsDto> {
  const res = await fetch(`${API_URL}/settings/llm/key`, {
    method: 'DELETE',
  });
  return handleResponse<LlmSettingsDto>(res);
}

export async function testLlmConnection(): Promise<{
  ok: boolean;
  provider?: string;
  model?: string;
  latencyMs?: number;
  error?: string;
}> {
  const res = await fetch(`${API_URL}/settings/llm/test`, {
    method: 'POST',
  });
  return handleResponse(res);
}
