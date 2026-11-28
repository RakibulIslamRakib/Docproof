import type { ExtractionStatus, ValueStatus } from '@docproof/shared';

const EXTRACTION_STYLES: Record<ExtractionStatus, string> = {
  queued: 'bg-slate-100 text-slate-700 border-slate-300',
  extracting: 'bg-blue-50 text-blue-700 border-blue-300 animate-pulse',
  extracted: 'bg-emerald-50 text-emerald-700 border-emerald-300',
  failed: 'bg-red-50 text-red-700 border-red-300',
  superseded: 'bg-amber-50 text-amber-700 border-amber-300',
};

const VALUE_STYLES: Record<ValueStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-300',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  corrected: 'bg-indigo-50 text-indigo-800 border-indigo-300',
  carried_over: 'bg-sky-50 text-sky-800 border-sky-300',
};

export function ExtractionStatusBadge({
  status,
  errorMessage,
}: {
  status: ExtractionStatus;
  errorMessage?: string | null;
}) {
  return (
    <span
      title={errorMessage || undefined}
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${EXTRACTION_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function ValueStatusBadge({ status }: { status: ValueStatus }) {
  const label = status.replace('_', ' ');
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${VALUE_STYLES[status]}`}
    >
      {label}
    </span>
  );
}
