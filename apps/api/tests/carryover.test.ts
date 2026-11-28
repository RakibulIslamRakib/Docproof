import { describe, expect, it, vi } from 'vitest';
import {
  evaluateFieldCarryOver,
  persistExtractedValuesWithCarryOver,
  supersedeInFlightVersions,
  type PreviousFieldSnapshot,
} from '../src/services/carryover.service.js';
import { validateExtractedFields } from '../src/services/evidence-validator.service.js';
import { computeProgressCounts } from '../src/services/progress.service.js';
import { processDocumentVersionExtraction } from '../src/services/extraction-processor.service.js';
import { reconcileStuckAndQueuedVersions } from '../src/queue/extraction.queue.js';

const INVOICE_V1_TEXT = [
  'MERIDIAN OFFICE SUPPLIES LLC',
  'INVOICE',
  'Invoice Number: INV-2025-0847',
  'Issue Date: 2025-09-14',
  'Due Date: 2025-10-14',
  'Payment Terms: Net 30',
  'Total Due: $5,230.29',
].join('\n');

const INVOICE_V2_TEXT = [
  'MERIDIAN OFFICE SUPPLIES LLC',
  'INVOICE (REVISED)',
  'Invoice Number: INV-2025-0847',
  'Issue Date: 2025-09-14',
  'Due Date: 2025-11-13',
  'Payment Terms: Net 60',
  'Total Due: $6,126.45',
  'This revised invoice supersedes the version issued on 2025-09-14.',
].join('\n');

describe('carryover.service', () => {
  it('invoice-001 V1 -> V2 produces 3 carried_over and 2 pending fields', () => {
    const v1Snapshots: PreviousFieldSnapshot[] = [
      {
        id: 'v1-inv',
        fieldName: 'invoice_number',
        value: 'INV-2025-0847',
        evidenceQuote: 'Invoice Number: INV-2025-0847',
        isGap: false,
        gapReason: null,
        review: {
          action: 'approved',
          correctedValue: null,
          note: null,
          reviewedAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
      {
        id: 'v1-issue',
        fieldName: 'issue_date',
        value: '2025-09-14',
        evidenceQuote: 'Issue Date: 2025-09-14',
        isGap: false,
        gapReason: null,
        review: {
          action: 'approved',
          correctedValue: null,
          note: null,
          reviewedAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
      {
        id: 'v1-due',
        fieldName: 'due_date',
        value: '2025-10-14',
        evidenceQuote: 'Due Date: 2025-10-14',
        isGap: false,
        gapReason: null,
        review: {
          action: 'approved',
          correctedValue: null,
          note: null,
          reviewedAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
      {
        id: 'v1-vendor',
        fieldName: 'vendor_name',
        value: 'MERIDIAN OFFICE SUPPLIES LLC',
        evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC',
        isGap: false,
        gapReason: null,
        review: {
          action: 'corrected',
          correctedValue: 'Meridian Office Supplies LLC',
          note: 'Title case',
          reviewedAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
      {
        id: 'v1-total',
        fieldName: 'total_amount',
        value: '$5,230.29',
        evidenceQuote: 'Total Due: $5,230.29',
        isGap: false,
        gapReason: null,
        review: {
          action: 'approved',
          correctedValue: null,
          note: null,
          reviewedAt: new Date('2026-01-01T00:00:00Z'),
        },
      },
    ];

    const v2Validated = validateExtractedFields('invoice', INVOICE_V2_TEXT, {
      invoice_number: { value: 'INV-2025-0847', evidenceQuote: 'Invoice Number: INV-2025-0847', reason: null },
      issue_date: { value: '2025-09-14', evidenceQuote: 'Issue Date: 2025-09-14', reason: null },
      due_date: { value: '2025-11-13', evidenceQuote: 'Due Date: 2025-11-13', reason: null },
      vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC', reason: null },
      total_amount: { value: '$6,126.45', evidenceQuote: 'Total Due: $6,126.45', reason: null },
    });

    const prevMap = new Map(v1Snapshots.map((s) => [s.fieldName, s]));
    const decisions = v2Validated.map((field) => ({
      fieldName: field.fieldName,
      decision: evaluateFieldCarryOver(field, INVOICE_V2_TEXT, prevMap.get(field.fieldName)),
    }));

    const carriedOver = decisions.filter((d) => d.decision.status === 'carried_over');
    const pending = decisions.filter((d) => d.decision.status === 'pending');

    expect(carriedOver.map((d) => d.fieldName)).toEqual([
      'invoice_number',
      'issue_date',
      'vendor_name',
    ]);
    expect(pending.map((d) => d.fieldName)).toEqual(['due_date', 'total_amount']);

    const vendorDecision = decisions.find((d) => d.fieldName === 'vendor_name')!.decision;
    expect(vendorDecision.clonedReview?.action).toBe('corrected');
    expect(vendorDecision.clonedReview?.correctedValue).toBe('Meridian Office Supplies LLC');
  });

  it('keeps unchanged fields pending in V2 when V1 had no human review', () => {
    const unreviewedV1: PreviousFieldSnapshot = {
      id: 'v1-inv',
      fieldName: 'invoice_number',
      value: 'INV-2025-0847',
      evidenceQuote: 'Invoice Number: INV-2025-0847',
      isGap: false,
      gapReason: null,
      review: null,
    };

    const v2Field = validateExtractedFields('invoice', INVOICE_V2_TEXT, {
      invoice_number: { value: 'INV-2025-0847', evidenceQuote: 'Invoice Number: INV-2025-0847', reason: null },
      issue_date: { value: '2025-09-14', evidenceQuote: 'Issue Date: 2025-09-14', reason: null },
      due_date: { value: '2025-11-13', evidenceQuote: 'Due Date: 2025-11-13', reason: null },
      vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC', reason: null },
      total_amount: { value: '$6,126.45', evidenceQuote: 'Total Due: $6,126.45', reason: null },
    })[0];

    const decision = evaluateFieldCarryOver(v2Field, INVOICE_V2_TEXT, unreviewedV1);
    expect(decision.status).toBe('pending');
    expect(decision.clonedReview).toBeNull();
    expect(decision.previousValueId).toBe('v1-inv');
  });

  it('preserves multi-version chain V1 reviewed -> V2 carry-over -> V3 carry-over', () => {
    const v2Snapshot: PreviousFieldSnapshot = {
      id: 'v2-inv',
      fieldName: 'invoice_number',
      value: 'INV-2025-0847',
      evidenceQuote: 'Invoice Number: INV-2025-0847',
      isGap: false,
      gapReason: null,
      review: {
        action: 'approved',
        correctedValue: null,
        note: 'Verified in V1',
        reviewedAt: new Date('2026-01-01T00:00:00Z'),
      },
    };

    const v3Text = `${INVOICE_V2_TEXT}\nNote: Updated delivery contact.`;
    const v3Field = validateExtractedFields('invoice', v3Text, {
      invoice_number: { value: 'INV-2025-0847', evidenceQuote: 'Invoice Number: INV-2025-0847', reason: null },
      issue_date: { value: '2025-09-14', evidenceQuote: 'Issue Date: 2025-09-14', reason: null },
      due_date: { value: '2025-11-13', evidenceQuote: 'Due Date: 2025-11-13', reason: null },
      vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC', reason: null },
      total_amount: { value: '$6,126.45', evidenceQuote: 'Total Due: $6,126.45', reason: null },
    })[0];

    const v3Decision = evaluateFieldCarryOver(v3Field, v3Text, v2Snapshot);
    expect(v3Decision.status).toBe('carried_over');
    expect(v3Decision.previousValueId).toBe('v2-inv');
    expect(v3Decision.clonedReview?.note).toBe('Verified in V1');
  });

  it('marks in-flight V1 as superseded when V2 arrives', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const fakeTx = {
      documentVersion: { updateMany },
    } as never;

    const count = await supersedeInFlightVersions(fakeTx, 'doc-1', 2);
    expect(count).toBe(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        documentId: 'doc-1',
        versionNumber: { lt: 2 },
        extractionStatus: { in: ['queued', 'extracting'] },
      },
      data: { extractionStatus: 'superseded' },
    });
  });

  it('is idempotent when persistExtractedValuesWithCarryOver or extraction runs twice', async () => {
    const existingStore = new Set<string>(['ver-1:invoice_number']);
    const createVal = vi.fn().mockResolvedValue({ id: 'new-val' });

    const fakeTx = {
      documentVersion: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      extractedValue: {
        findUnique: vi.fn().mockImplementation(async ({ where }) => {
          const key = `${where.versionId_fieldName.versionId}:${where.versionId_fieldName.fieldName}`;
          return existingStore.has(key) ? { id: 'already-exists' } : null;
        }),
        create: createVal,
      },
      valueReview: { create: vi.fn() },
    } as never;

    await persistExtractedValuesWithCarryOver(fakeTx, {
      documentId: 'doc-1',
      versionId: 'ver-1',
      versionNumber: 1,
      parsedText: INVOICE_V1_TEXT,
      fields: [
        {
          fieldName: 'invoice_number',
          fieldType: 'string',
          value: 'INV-2025-0847',
          evidenceQuote: 'Invoice Number: INV-2025-0847',
          startOffset: 0,
          endOffset: 29,
          isGap: false,
          gapReason: null,
        },
      ],
    });

    expect(createVal).not.toHaveBeenCalled();

    // Also verify atomic claim skips duplicate worker execution when 0 rows claimed
    const fakePrisma = {
      $executeRaw: vi.fn().mockResolvedValue(0),
    } as never;
    const outcome = await processDocumentVersionExtraction('ver-1', { prisma: fakePrisma });
    expect(outcome.status).toBe('skipped');
  });

  it('computes accurate progress counts', () => {
    const progress = computeProgressCounts([
      { status: 'pending' },
      { status: 'pending' },
      { status: 'approved' },
      { status: 'corrected' },
      { status: 'carried_over' },
    ]);
    expect(progress).toEqual({
      pending: 2,
      approved: 1,
      corrected: 1,
      carried_over: 1,
      total: 5,
    });
  });

  it('startup reconciler resets stuck extracting rows after Redis FLUSHALL and re-enqueues', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const add = vi.fn().mockResolvedValue({});

    const fakePrisma = {
      documentVersion: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'ver-stuck', extractionStatus: 'extracting' },
          { id: 'ver-queued', extractionStatus: 'queued' },
        ]),
        updateMany,
      },
    } as never;

    const fakeQueue = {
      getActive: vi.fn().mockResolvedValue([]),
      getJob: vi.fn().mockResolvedValue(null),
      add,
    };

    const result = await reconcileStuckAndQueuedVersions(fakePrisma, fakeQueue);
    expect(result).toEqual({ resetCount: 1, enqueuedCount: 2 });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'ver-stuck', extractionStatus: 'extracting' },
      data: { extractionStatus: 'queued' },
    });
    expect(add).toHaveBeenCalledTimes(2);
  });
});
