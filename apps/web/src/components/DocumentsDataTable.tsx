'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { DocumentListItemDto } from '@docproof/shared';
import { ExtractionStatusBadge } from './StatusBadge';

interface DocumentsDataTableProps {
  documents: DocumentListItemDto[];
  loading: boolean;
  onRetry: (docId: string) => void;
}

export function DocumentsDataTable({
  documents,
  loading,
  onRetry,
}: DocumentsDataTableProps) {
  const [globalFilter, setGlobalFilter] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);

  const columns = useMemo<ColumnDef<DocumentListItemDto>[]>(
    () => [
      {
        accessorKey: 'title',
        header: 'Title',
        cell: ({ row }) => (
          <Link
            href={`/documents/${row.original.id}`}
            className="font-medium text-slate-900 hover:text-indigo-600 hover:underline"
          >
            {row.original.title}
          </Link>
        ),
      },
      {
        accessorKey: 'type',
        header: 'Type',
        cell: ({ row }) => (
          <span className="capitalize text-slate-600">
            {row.original.type.replace('_', ' ')}
          </span>
        ),
      },
      {
        accessorKey: 'currentVersionNumber',
        header: 'Version',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-slate-700">
            V{row.original.currentVersionNumber}
          </span>
        ),
      },
      {
        accessorKey: 'extractionStatus',
        header: 'Extraction Status',
        cell: ({ row }) => {
          const doc = row.original;
          return (
            <div className="flex items-center gap-2">
              <ExtractionStatusBadge
                status={doc.extractionStatus}
                errorMessage={doc.errorMessage}
              />
              {doc.extractionStatus === 'failed' && (
                <button
                  type="button"
                  onClick={() => onRetry(doc.id)}
                  title={doc.errorMessage || 'Retry extraction'}
                  className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-100"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              )}
            </div>
          );
        },
      },
      {
        id: 'progress',
        header: 'Review Progress',
        enableSorting: false,
        cell: ({ row }) => {
          const { pending, approved, corrected, carried_over, total } =
            row.original.progress;
          if (total === 0) {
            return <span className="text-xs text-slate-400">—</span>;
          }
          const reviewed = approved + corrected + carried_over;
          const pct = Math.round((reviewed / total) * 100);
          return (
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
          );
        },
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">Action</span>,
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-right">
            <Link
              href={`/documents/${row.original.id}`}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Review
            </Link>
          </div>
        ),
      },
    ],
    [onRetry],
  );

  const table = useReactTable({
    data: documents,
    columns,
    state: {
      globalFilter,
      sorting,
    },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    globalFilterFn: (row, _columnId, filterValue) => {
      const q = String(filterValue).trim().toLowerCase();
      if (!q) return true;
      const d = row.original;
      return (
        d.title.toLowerCase().includes(q) ||
        d.type.replace('_', ' ').toLowerCase().includes(q) ||
        d.extractionStatus.toLowerCase().includes(q) ||
        `v${d.currentVersionNumber}`.includes(q)
      );
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: {
        pageSize: 10,
      },
    },
  });

  const filteredCount = table.getFilteredRowModel().rows.length;
  const { pageIndex, pageSize } = table.getState().pagination;
  const startRow = filteredCount === 0 ? 0 : pageIndex * pageSize + 1;
  const endRow = Math.min((pageIndex + 1) * pageSize, filteredCount);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={globalFilter}
            onChange={(e) => {
              setGlobalFilter(e.target.value);
              table.setPageIndex(0);
            }}
            placeholder="Search by title, type, or status..."
            aria-label="Search documents"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
          {globalFilter && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setGlobalFilter('');
                table.setPageIndex(0);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span>Rows per page:</span>
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => table.setPageSize(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-slate-900 focus:outline-none"
          >
            {[5, 10, 25].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  return (
                    <th key={header.id} className="px-5 py-3.5 whitespace-nowrap">
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 hover:text-slate-800"
                        >
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                          <ArrowUpDown className="h-3 w-3 text-slate-400" />
                        </button>
                      ) : (
                        flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                  Loading documents...
                </td>
              </tr>
            ) : table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-slate-500">
                  {globalFilter
                    ? 'No documents match your search.'
                    : 'No documents yet. Upload a PDF to begin.'}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-5 py-4">
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <span>
          Showing {startRow}–{endRow} of {filteredCount} document
          {filteredCount === 1 ? '' : 's'}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          <span className="px-2 font-medium text-slate-700">
            Page {table.getPageCount() === 0 ? 0 : pageIndex + 1} of{' '}
            {table.getPageCount()}
          </span>
          <button
            type="button"
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
