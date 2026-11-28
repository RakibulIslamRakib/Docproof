import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parsePdfBuffer } from '../src/services/pdf-parser.service.js';
import {
  GeminiExtractorService,
  type LlmCompletionClient,
} from '../src/services/gemini-extractor.service.js';
import { validateExtractedFields } from '../src/services/evidence-validator.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DOCS_DIR = path.resolve(__dirname, '../../../fixtures/documents');

describe('pdf-parser.service', () => {
  it('extracts invoice-001.pdf and invoice-001.v2.pdf preserving key lines', async () => {
    const v1Buf = await readFile(path.join(FIXTURES_DOCS_DIR, 'invoice-001.pdf'));
    const v2Buf = await readFile(path.join(FIXTURES_DOCS_DIR, 'invoice-001.v2.pdf'));

    const v1Text = await parsePdfBuffer(v1Buf);
    const v2Text = await parsePdfBuffer(v2Buf);

    expect(v1Text).toContain('INV-2025-0847');
    expect(v1Text).toContain('$5,230.29');
    expect(v2Text).toContain('INVOICE (REVISED)');
    expect(v2Text).toContain('$6,126.45');
  });
});

describe('GeminiExtractorService & hallucination defense', () => {
  it('retries on Zod schema failure and succeeds when LLM self-corrects', async () => {
    let calls = 0;
    const mockClient: LlmCompletionClient = {
      async completeJson() {
        calls += 1;
        if (calls === 1) {
          return JSON.stringify({
            invoice_number: { value: 'INV-2025-0847', evidenceQuote: 'Invoice Number: INV-2025-0847', reason: null },
            issue_date: { value: '2025-10-20', evidenceQuote: 'Issue Date: 2025-10-20', reason: null },
            due_date: { value: '2025-10-14', evidenceQuote: 'Due Date: 2025-10-14', reason: null },
            vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC', reason: null },
            total_amount: { value: '$5,230.29', evidenceQuote: 'Total Due: $5,230.29', reason: null },
          });
        }
        return JSON.stringify({
          invoice_number: { value: 'INV-2025-0847', evidenceQuote: 'Invoice Number: INV-2025-0847', reason: null },
          issue_date: { value: '2025-09-14', evidenceQuote: 'Issue Date: 2025-09-14', reason: null },
          due_date: { value: '2025-10-14', evidenceQuote: 'Due Date: 2025-10-14', reason: null },
          vendor_name: { value: 'MERIDIAN OFFICE SUPPLIES LLC', evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC', reason: null },
          total_amount: { value: '$5,230.29', evidenceQuote: 'Total Due: $5,230.29', reason: null },
        });
      },
    };

    const service = new GeminiExtractorService(mockClient);
    const res = await service.extract('invoice', 'Invoice Number: INV-2025-0847');
    expect(calls).toBe(2);
    expect(res.fields.issue_date.value).toBe('2025-09-14');
    expect(res.promptLog).toContain('Attempt 2');
  });

  it('converts fields to Gaps with Schema validation failed after 3 invalid attempts', async () => {
    const mockClient: LlmCompletionClient = {
      async completeJson() {
        return '{ invalid json';
      },
    };

    const service = new GeminiExtractorService(mockClient);
    const res = await service.extract('invoice', 'some text');
    expect(res.fields.invoice_number).toEqual({
      value: null,
      evidenceQuote: null,
      reason: 'Schema validation failed',
    });
  });

  it('rejects tampered/hallucinated evidenceQuote and stores as Gap', () => {
    const parsedText = [
      'MERIDIAN OFFICE SUPPLIES LLC',
      'Invoice Number: INV-2025-0847',
      'Issue Date: 2025-09-14',
      'Due Date: 2025-10-14',
      'Total Due: $5,230.29',
    ].join('\n');

    const validated = validateExtractedFields('invoice', parsedText, {
      invoice_number: {
        value: 'INV-2025-0847',
        evidenceQuote: 'Invoice Number: INV-2025-0847',
        reason: null,
      },
      issue_date: {
        value: '2025-09-14',
        evidenceQuote: 'Issue Date: 2025-09-14',
        reason: null,
      },
      due_date: {
        value: '2025-10-14',
        evidenceQuote: 'Due Date: 2025-10-14',
        reason: null,
      },
      vendor_name: {
        value: 'MERIDIAN OFFICE SUPPLIES LLC',
        evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC',
        reason: null,
      },
      total_amount: {
        value: '$9,999.99',
        evidenceQuote: 'Total Due: $9,999.99',
        reason: null,
      },
    });

    const totalField = validated.find((f) => f.fieldName === 'total_amount');
    expect(totalField).toMatchObject({
      value: null,
      isGap: true,
      gapReason: 'Evidence quote not found verbatim in source text',
    });

    const invoiceNumberField = validated.find((f) => f.fieldName === 'invoice_number');
    expect(invoiceNumberField).toMatchObject({
      value: 'INV-2025-0847',
      isGap: false,
      startOffset: 29,
    });
  });
});
