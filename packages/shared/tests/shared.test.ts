import { describe, expect, it } from 'vitest';
import {
  EXPECTED_FIELDS,
  EXTRACTION_SCHEMAS,
  invoiceExtractionSchema,
  leaseExtractionSchema,
  marketReportExtractionSchema,
  normalizeWhitespace,
  validateEvidenceQuote,
} from '../src/index.js';

describe('EXPECTED_FIELDS', () => {
  it('defines expected fields for invoice, lease, and market_report', () => {
    expect(EXPECTED_FIELDS.invoice).toHaveLength(5);
    expect(EXPECTED_FIELDS.lease).toHaveLength(5);
    expect(EXPECTED_FIELDS.market_report).toHaveLength(6);
    expect(Object.keys(EXTRACTION_SCHEMAS)).toEqual([
      'invoice',
      'lease',
      'market_report',
    ]);
  });
});

describe('Extraction Zod schemas', () => {
  it('validates a valid invoice with issue_date <= due_date', () => {
    const result = invoiceExtractionSchema.safeParse({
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
        value: '$5,230.29',
        evidenceQuote: 'Total Due: $5,230.29',
        reason: null,
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects invoice when issue_date > due_date', () => {
    const result = invoiceExtractionSchema.safeParse({
      invoice_number: {
        value: 'INV-2025-0847',
        evidenceQuote: 'Invoice Number: INV-2025-0847',
        reason: null,
      },
      issue_date: {
        value: '2025-10-20',
        evidenceQuote: 'Issue Date: 2025-10-20',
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
        value: '$5,230.29',
        evidenceQuote: 'Total Due: $5,230.29',
        reason: null,
      },
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid calendar dates like 2025-02-30', () => {
    const result = leaseExtractionSchema.safeParse({
      tenant_name: { value: 'Dana Okafor', evidenceQuote: 'Dana Okafor', reason: null },
      monthly_rent: { value: '$2,350.00', evidenceQuote: '$2,350.00', reason: null },
      security_deposit: { value: '$3,525.00', evidenceQuote: '$3,525.00', reason: null },
      lease_start: { value: '2025-02-30', evidenceQuote: 'Feb 30, 2025', reason: null },
      term_months: { value: 24, evidenceQuote: 'twenty-four (24) months', reason: null },
    });
    expect(result.success).toBe(false);
  });

  it('accepts whole-dollar money ($1,985), negative/integer percents, and null gaps with reason', () => {
    const result = marketReportExtractionSchema.safeParse({
      report_quarter: { value: 'Q3 2025', evidenceQuote: 'Reporting Period: Q3 2025', reason: null },
      market_area: { value: 'Eastport-Harborview Submarket', evidenceQuote: 'Market Area: Eastport-Harborview Submarket', reason: null },
      vacancy_rate: { value: '4.2%', evidenceQuote: 'vacancy rate declined to 4.2%', reason: null },
      average_rent_1br: { value: '$1,985', evidenceQuote: 'reached $1,985 per month', reason: null },
      year_over_year_rent_growth: { value: '-1.5%', evidenceQuote: 'declined -1.5%', reason: null },
      median_household_income: {
        value: null,
        evidenceQuote: null,
        reason: 'Field not present in document',
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects non-null value without evidenceQuote and null value without reason', () => {
    const missingQuote = leaseExtractionSchema.safeParse({
      tenant_name: { value: 'Dana Okafor', evidenceQuote: null, reason: null },
      monthly_rent: { value: '$2,350.00', evidenceQuote: '$2,350.00', reason: null },
      security_deposit: { value: '$3,525.00', evidenceQuote: '$3,525.00', reason: null },
      lease_start: { value: '2025-03-01', evidenceQuote: 'March 1, 2025', reason: null },
      term_months: { value: 24, evidenceQuote: '24 months', reason: null },
    });
    expect(missingQuote.success).toBe(false);

    const missingReason = marketReportExtractionSchema.safeParse({
      report_quarter: { value: 'Q3 2025', evidenceQuote: 'Q3 2025', reason: null },
      market_area: { value: 'Eastport', evidenceQuote: 'Eastport', reason: null },
      vacancy_rate: { value: '5%', evidenceQuote: '5%', reason: null },
      average_rent_1br: { value: '$1,985', evidenceQuote: '$1,985', reason: null },
      year_over_year_rent_growth: { value: '3.8%', evidenceQuote: '3.8%', reason: null },
      median_household_income: { value: null, evidenceQuote: null, reason: null },
    });
    expect(missingReason.success).toBe(false);
  });
});

describe('evidence-matcher', () => {
  it('normalizes whitespace cleanly', () => {
    expect(normalizeWhitespace('  Total   Due:\n\t  $5,230.29  ')).toBe('Total Due: $5,230.29');
  });

  it('matches exact substring first', () => {
    const text = 'Invoice Number: INV-2025-0847\nIssue Date: 2025-09-14';
    const match = validateEvidenceQuote(text, 'Invoice Number: INV-2025-0847');
    expect(match).toEqual({
      isValid: true,
      startOffset: 0,
      endOffset: 29,
      matchedText: 'Invoice Number: INV-2025-0847',
    });
  });

  it('falls back to whitespace-normalized regex for PDF line wraps and table spacing', () => {
    const text = 'Average asking rent for a one-bedroom unit reached $1,985\nper month,   a year-over-year increase of 3.8%.';
    const match = validateEvidenceQuote(text, 'reached $1,985 per month');
    expect(match.isValid).toBe(true);
    expect(match.matchedText).toBe('reached $1,985\nper month');
    expect(match.startOffset).toBeGreaterThan(0);
    expect(match.endOffset).toBeGreaterThan(match.startOffset!);
  });

  it('rejects hallucinated quotes not present in parsedText', () => {
    const text = 'Reporting Period: Q3 2025\nMarket Area: Eastport-Harborview Submarket';
    const match = validateEvidenceQuote(text, 'Median household income is $95,000');
    expect(match).toEqual({
      isValid: false,
      startOffset: null,
      endOffset: null,
      matchedText: null,
    });
  });
});
