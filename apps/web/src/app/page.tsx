'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import type { DocumentListItemDto } from '@docproof/shared';
import { fetchDocuments, retryDocumentExtraction } from '../lib/api';
import { DocumentsDataTable } from '../components/DocumentsDataTable';
import { UploadModal } from '../components/UploadModal';

export default function DocumentListPage() {
  const [documents, setDocuments] = useState<DocumentListItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchDocuments();
      setDocuments(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasInFlight = documents.some(
    (d) => d.extractionStatus === 'queued' || d.extractionStatus === 'extracting',
  );

  useEffect(() => {
    if (!hasInFlight) return;
    const timer = setInterval(() => {
      void load();
    }, 2000);
    return () => clearInterval(timer);
  }, [hasInFlight, load]);

  const handleRetry = useCallback(
    async (docId: string) => {
      try {
        await retryDocumentExtraction(docId);
        await load();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Retry failed');
      }
    },
    [load],
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Documents
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review extracted fields against verbatim source quotes or upload revised PDFs.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowUpload(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            Upload Document
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <DocumentsDataTable
        documents={documents}
        loading={loading}
        onRetry={(id) => void handleRetry(id)}
      />

      {showUpload && (
        <UploadModal
          mode="new-document"
          onClose={() => setShowUpload(false)}
          onSuccess={() => void load()}
        />
      )}
    </div>
  );
}
