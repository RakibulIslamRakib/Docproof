'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, RefreshCw, RotateCcw } from 'lucide-react';
import type { DocumentListItemDto } from '@docproof/shared';
import { fetchDocuments, retryDocumentExtraction } from '../lib/api';
import { ExtractionStatusBadge } from '../components/StatusBadge';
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

  async function handleRetry(docId: string) {
    try {
      await retryDocumentExtraction(docId);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    }
  }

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

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-3.5">Title</th>
              <th className="px-5 py-3.5">Type</th>
              <th className="px-5 py-3.5">Version</th>
              <th className="px-5 py-3.5">Extraction Status</th>
              <th className="px-5 py-3.5">Review Progress</th>
              <th className="px-5 py-3.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                  Loading documents...
                </td>
              </tr>
            ) : documents.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                  No documents yet. Upload a PDF to begin.
                </td>
              </tr>
            ) : (
              documents.map((doc) => {
                const { pending, approved, corrected, carried_over, total } =
                  doc.progress;
                const reviewed = approved + corrected + carried_over;
                const pct = total > 0 ? Math.round((reviewed / total) * 100) : 0;

                return (
                  <tr key={doc.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-4 font-medium text-slate-900">
                      <Link
                        href={`/documents/${doc.id}`}
                        className="hover:text-indigo-600 hover:underline"
                      >
                        {doc.title}
                      </Link>
                    </td>
                    <td className="px-5 py-4 capitalize text-slate-600">
                      {doc.type.replace('_', ' ')}
                    </td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-700">
                      V{doc.currentVersionNumber}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <ExtractionStatusBadge
                          status={doc.extractionStatus}
                          errorMessage={doc.errorMessage}
                        />
                        {doc.extractionStatus === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void handleRetry(doc.id)}
                            title={doc.errorMessage || 'Retry extraction'}
                            className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-100"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Retry
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      {total === 0 ? (
                        <span className="text-xs text-slate-400">—</span>
                      ) : (
                        <div className="w-56 space-y-1">
                          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              style={{ width: `${(approved / total) * 100}%` }}
                              className="bg-emerald-500"
                            />
                            <div
                              style={{ width: `${(corrected / total) * 100}%` }}
                              className="bg-indigo-500"
                            />
                            <div
                              style={{ width: `${(carried_over / total) * 100}%` }}
                              className="bg-sky-500"
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500">
                            <span>
                              {pending} pending · {approved} ok · {corrected} corr ·{' '}
                              {carried_over} carried
                            </span>
                            <span className="font-medium text-slate-700">{pct}%</span>
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        href={`/documents/${doc.id}`}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Review
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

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
