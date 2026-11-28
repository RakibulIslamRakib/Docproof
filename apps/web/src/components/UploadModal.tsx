'use client';

import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { DocumentType } from '@docproof/shared';
import { uploadNewDocument, uploadNewVersion } from '../lib/api';

interface UploadModalProps {
  mode: 'new-document' | 'new-version';
  documentId?: string;
  documentTitle?: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function UploadModal({
  mode,
  documentId,
  documentTitle,
  onClose,
  onSuccess,
}: UploadModalProps) {
  const [type, setType] = useState<DocumentType>('invoice');
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setError('Please select a PDF file.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      if (mode === 'new-document') {
        if (!title.trim()) {
          setError('Please enter a document title.');
          setSubmitting(false);
          return;
        }
        await uploadNewDocument({ type, title: title.trim(), file });
      } else if (documentId) {
        await uploadNewVersion(documentId, file);
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">
            {mode === 'new-document'
              ? 'Upload Document'
              : `Upload New Version${documentTitle ? ` — ${documentTitle}` : ''}`}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'new-document' && (
            <>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Document Type
                </label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as DocumentType)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                >
                  <option value="invoice">Invoice</option>
                  <option value="lease">Lease</option>
                  <option value="market_report">Market Report</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-slate-700">
                  Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Invoice — Meridian Office Supplies"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              PDF File
            </label>
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-medium file:text-slate-700"
            />
          </div>

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {submitting ? 'Uploading...' : 'Upload & Queue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
