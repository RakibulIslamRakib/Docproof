import { z } from 'zod';
import type { DocumentType } from './types.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_REGEX = /^-?\$(\d+|\d{1,3}(,\d{3})+)(\.\d{2})?$/;
const PERCENT_REGEX = /^-?\d+(\.\d+)?%$/;

function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_REGEX.test(dateStr)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const nonEmptyStringSchema = z.string().trim().min(1);

export const dateValueSchema = z
  .string()
  .refine(isValidCalendarDate, { message: 'Expected valid YYYY-MM-DD date' });

export const moneyValueSchema = z
  .string()
  .regex(MONEY_REGEX, { message: 'Expected money format like $5,230.29 or $1,985' });

export const percentValueSchema = z
  .string()
  .regex(PERCENT_REGEX, { message: 'Expected percent format like 4.2%, 5%, or -1.5%' });

export const nonNegativeIntSchema = z.number().int().nonnegative();

export function extractedFieldSchema<T extends z.ZodTypeAny>(valueSchema: T) {
  return z
    .object({
      value: valueSchema.nullable(),
      evidenceQuote: z.string().nullable(),
      reason: z.string().nullable(),
    })
    .superRefine((field, ctx) => {
      if (field.value !== null) {
        if (!field.evidenceQuote || field.evidenceQuote.trim().length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['evidenceQuote'],
            message: 'Non-null value requires a non-empty evidenceQuote',
          });
        }
      } else {
        if (!field.reason || field.reason.trim().length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['reason'],
            message: 'Null value (gap) requires a non-empty reason',
          });
        }
      }
    });
}

export type ExtractedFieldResult<T = string | number> = {
  value: T | null;
  evidenceQuote: string | null;
  reason: string | null;
};

export const invoiceExtractionSchema = z
  .object({
    invoice_number: extractedFieldSchema(nonEmptyStringSchema),
    issue_date: extractedFieldSchema(dateValueSchema),
    due_date: extractedFieldSchema(dateValueSchema),
    vendor_name: extractedFieldSchema(nonEmptyStringSchema),
    total_amount: extractedFieldSchema(moneyValueSchema),
  })
  .superRefine((data, ctx) => {
    if (data.issue_date.value && data.due_date.value) {
      if (data.issue_date.value > data.due_date.value) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['due_date', 'value'],
          message: `due_date (${data.due_date.value}) must be on or after issue_date (${data.issue_date.value})`,
        });
      }
    }
  });

export const leaseExtractionSchema = z.object({
  tenant_name: extractedFieldSchema(nonEmptyStringSchema),
  monthly_rent: extractedFieldSchema(moneyValueSchema),
  security_deposit: extractedFieldSchema(moneyValueSchema),
  lease_start: extractedFieldSchema(dateValueSchema),
  term_months: extractedFieldSchema(nonNegativeIntSchema),
});

export const marketReportExtractionSchema = z.object({
  report_quarter: extractedFieldSchema(nonEmptyStringSchema),
  market_area: extractedFieldSchema(nonEmptyStringSchema),
  vacancy_rate: extractedFieldSchema(percentValueSchema),
  average_rent_1br: extractedFieldSchema(moneyValueSchema),
  year_over_year_rent_growth: extractedFieldSchema(percentValueSchema),
  median_household_income: extractedFieldSchema(moneyValueSchema),
});

export const EXTRACTION_SCHEMAS = {
  invoice: invoiceExtractionSchema,
  lease: leaseExtractionSchema,
  market_report: marketReportExtractionSchema,
} as const satisfies Record<DocumentType, z.ZodTypeAny>;

export const reviewValueRequestSchema = z
  .object({
    action: z.enum(['approved', 'corrected']),
    correctedValue: z.string().optional(),
    note: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'corrected' && (!data.correctedValue || data.correctedValue.trim().length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correctedValue'],
        message: 'correctedValue is required when action is corrected',
      });
    }
  });

function isAllowedLlmBaseUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export const updateLlmSettingsSchema = z.object({
  provider: z.enum(['gemini', 'openai', 'anthropic']),
  model: z.string().trim().min(1, 'Model name is required'),
  baseUrl: z
    .string()
    .trim()
    .refine((val) => val === '' || isAllowedLlmBaseUrl(val), {
      message: 'Base URL must be a valid public https:// URL',
    })
    .nullable()
    .optional(),
  apiKey: z.string().trim().optional(),
});
