'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Edit3,
  History,
  Loader2,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { DocumentDetailDto, ExtractedValueDto } from '@docproof/shared';
import {
  fetchDocumentDetail,
  retryDocumentExtraction,
  submitValueReview,
} from '../../../lib/api';
import {
  ExtractionStatusBadge,
  ValueStatusBadge,
} from '../../../components/StatusBadge';
import { UploadModal } from '../../../components/UploadModal';
import { CorrectModal } from '../../../components/CorrectModal';

function DocumentReviewWorkbench() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const versionParam = searchParams.get('version');
  const selectedVersionNum = versionParam ? Number(versionParam) : undefined;

  const [detail, setDetail] = useState<DocumentDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null);
  const [showUploadVersion, setShowUploadVersion] = useState(false);
  const [correctingField, setCorrectingField] = useState<ExtractedValueDto | null>(
    null,
  );

  const highlightRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await fetchDocumentDetail(params.id, selectedVersionNum);
      setDetail(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load document');
    } finally {
      setLoading(false);
    }
  }, [params.id, selectedVersionNum]);

  useEffect(() => {
    void load();
  }, [load]);

  const status = detail?.selectedVersion.extractionStatus;
  useEffect(() => {
    if (status !== 'queued' && status !== 'extracting') return;
    const timer = setInterval(() => {
      void load();
    }, 2000);
    return () => clearInterval(timer);
  }, [status, load]);

  useEffect(() => {
    if (activeFieldId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeFieldId]);

  async function handleApprove(valueId: string) {
    try {
      await submitValueReview(valueId, { action: 'approved' });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve value');
    }
  }

  async function handleRetry() {
    if (!detail) return;
    try {
      await retryDocumentExtraction(detail.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to retry extraction');
    }
  }

  function renderHighlightedText(
    parsedText: string | null,
    selectedField: ExtractedValueDto | undefined,
  ) {
    if (!parsedText) {
      return (
        <p className="text-sm italic text-slate-400">
          Parsed text is not available yet for this version.
        </p>
      );
    }

    if (
      !selectedField ||
      selectedField.startOffset === null ||
      selectedField.endOffset === null ||
      selectedField.startOffset < 0 ||
      selectedField.endOffset <= selectedField.startOffset
    ) {
      return <pre className="whitespace-pre-wrap font-mono text-xs leading-6 text-slate-800">{parsedText}</pre>;
    }

    const before = parsedText.slice(0, selectedField.startOffset);
    const match = parsedText.slice(selectedField.startOffset, selectedField.endOffset);
    const after = parsedText.slice(selectedField.endOffset);

    return (
      <pre className="whitespace-pre-wrap font-mono text-xs leading-6 text-slate-800">
        {before}
        <mark
          ref={(el) => {
            highlightRef.current = el;
          }}
          className="rounded bg-amber-200 px-0.5 text-slate-900 ring-2 ring-amber-400"
        >
          {match}
        </mark>
        {after}
      </pre>
    );
  }

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading workbench...</div>;
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" />
          Back to Documents
        </Link>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error || 'Document not found'}
        </div>
      </div>
    );
  }

  const activeField = detail.selectedVersion.values.find(
    (v) => v.id === activeFieldId,
  );
  const { pending, approved, corrected, carried_over, total } = detail.progress;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="space-y-1">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Documents
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-bold text-slate-900">{detail.title}</h1>
            <ExtractionStatusBadge
              status={detail.selectedVersion.extractionStatus}
              errorMessage={detail.selectedVersion.errorMessage}
            />
          </div>
          <p className="text-xs text-slate-500">
            {pending} pending · {approved} approved · {corrected} corrected ·{' '}
            {carried_over} carried over ({total} total)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <History className="h-4 w-4 text-slate-400" />
            <select
              value={detail.selectedVersion.versionNumber}
              onChange={(e) => {
                setActiveFieldId(null);
                router.push(`/documents/${detail.id}?version=${e.target.value}`);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
            >
              {detail.versions.map((v) => (
                <option key={v.id} value={v.versionNumber}>
                  Version {v.versionNumber} ({v.extractionStatus})
                </option>
              ))}
            </select>
          </div>

          {detail.selectedVersion.extractionStatus === 'failed' && (
            <button
              type="button"
              onClick={() => void handleRetry()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100"
            >
              <RotateCcw className="h-4 w-4" />
              Retry Extraction
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowUploadVersion(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            <Upload className="h-4 w-4" />
            Upload New Version
          </button>
        </div>
      </div>

      {detail.selectedVersion.errorMessage && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Extraction error: {detail.selectedVersion.errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-6">
          <div className="sticky top-6 rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-sm font-semibold text-slate-800">
                Source Text — V{detail.selectedVersion.versionNumber} (
                {detail.selectedVersion.fileName})
              </h2>
              <p className="text-xs text-slate-500">
                Click any extracted field card on the right to highlight its verbatim quote.
              </p>
            </div>
            <div className="max-h-[72vh] overflow-y-auto p-4">
              {renderHighlightedText(detail.selectedVersion.parsedText, activeField)}
            </div>
          </div>
        </section>

        <section className="space-y-3 lg:col-span-6">
          {detail.selectedVersion.values.length === 0 ? (
            detail.selectedVersion.extractionStatus === 'queued' ||
            detail.selectedVersion.extractionStatus === 'extracting' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-5 shadow-sm">
                  <div className="flex items-center gap-3">
                    <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                    <div>
                      <h3 className="text-sm font-semibold text-indigo-950">
                        {detail.selectedVersion.extractionStatus === 'queued'
                          ? 'Queued for Extraction'
                          : 'Extracting & Verifying Evidence...'}
                      </h3>
                      <p className="text-xs text-indigo-700">
                        Polling automatically every 2s until extraction completes.
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-4 gap-2 text-[11px] font-medium">
                    {[
                      { label: '1. Queued', active: true },
                      {
                        label: '2. Parse PDF',
                        active: detail.selectedVersion.extractionStatus === 'extracting',
                      },
                      {
                        label: '3. LLM & Zod',
                        active: detail.selectedVersion.extractionStatus === 'extracting',
                      },
                      { label: '4. Verbatim Check', active: false },
                    ].map((step) => (
                      <div
                        key={step.label}
                        className={`rounded-lg border px-2.5 py-1.5 text-center ${
                          step.active
                            ? 'border-indigo-300 bg-white text-indigo-800 shadow-xs'
                            : 'border-indigo-100 bg-indigo-50/40 text-indigo-400'
                        }`}
                      >
                        {step.label}
                      </div>
                    ))}
                  </div>
                </div>
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="h-3 w-28 rounded bg-slate-200" />
                    <div className="mt-3 h-5 w-48 rounded bg-slate-200" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No extracted fields available for this version.
              </div>
            )
          ) : (
            detail.selectedVersion.values.map((field) => {
              const isSelected = field.id === activeFieldId;
              const isCorrected =
                field.status === 'corrected' ||
                (field.status === 'carried_over' &&
                  field.review?.action === 'corrected');
              const displayValue = isCorrected
                ? field.review?.correctedValue ?? field.value
                : field.value;
              const showChangedDiff =
                field.status === 'pending' && field.previousValue !== null;

              return (
                <div
                  key={field.id}
                  onClick={() => setActiveFieldId(field.id)}
                  className={`cursor-pointer rounded-xl border bg-white p-4 shadow-sm transition ${
                    isSelected
                      ? 'border-indigo-500 ring-2 ring-indigo-100'
                      : field.isGap
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {field.fieldName}
                      </span>
                      <div className="mt-1 flex flex-wrap items-baseline gap-2">
                        {field.isGap ? (
                          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-800">
                            <AlertTriangle className="h-4 w-4 text-amber-600" />
                            Gap — No Value Extracted
                          </span>
                        ) : (
                          <>
                            <span className="text-base font-semibold text-slate-900">
                              {displayValue}
                            </span>
                            {isCorrected && field.value && (
                              <span className="text-xs text-slate-400 line-through">
                                {field.value}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {field.isGap && (
                        <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                          Gap
                        </span>
                      )}
                      <ValueStatusBadge status={field.status} />
                    </div>
                  </div>

                  {field.isGap && field.gapReason && (
                    <div className="mt-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <span className="font-semibold">Gap reason:</span> {field.gapReason}
                    </div>
                  )}

                  {field.evidenceQuote && (
                    <blockquote className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
                      “{field.evidenceQuote}”
                    </blockquote>
                  )}

                  {field.review?.note && (
                    <p className="mt-2 text-xs text-slate-600">
                      <span className="font-medium text-slate-700">Reviewer note:</span>{' '}
                      {field.review.note}
                    </p>
                  )}

                  {showChangedDiff && field.previousValue && (
                    <div className="mt-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
                      <div className="font-semibold">
                        Changed from V{field.previousValue.versionNumber}
                      </div>
                      <div className="mt-0.5">
                        Previous value:{' '}
                        <span className="font-mono font-medium">
                          {field.previousValue.review?.correctedValue ??
                            field.previousValue.value ??
                            'Gap'}
                        </span>
                        {field.previousValue.review && (
                          <span className="ml-2 text-orange-700">
                            (was {field.previousValue.review.action}
                            {field.previousValue.review.note
                              ? `: "${field.previousValue.review.note}"`
                              : ''}
                            )
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div
                    className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void handleApprove(field.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {field.isGap ? 'Confirm Gap' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCorrectingField(field)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Correct
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </section>
      </div>

      {showUploadVersion && (
        <UploadModal
          mode="new-version"
          documentId={detail.id}
          documentTitle={detail.title}
          onClose={() => setShowUploadVersion(false)}
          onSuccess={() => {
            router.push(`/documents/${detail.id}`);
            void load();
          }}
        />
      )}

      {correctingField && (
        <CorrectModal
          valueId={correctingField.id}
          fieldName={correctingField.fieldName}
          initialValue={
            correctingField.review?.correctedValue ?? correctingField.value ?? ''
          }
          initialNote={correctingField.review?.note ?? ''}
          onClose={() => setCorrectingField(null)}
          onSuccess={() => void load()}
        />
      )}
    </div>
  );
}

export default function DocumentReviewPage() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-slate-500">
          Loading workbench...
        </div>
      }
    >
      <DocumentReviewWorkbench />
    </Suspense>
  );
}
