import { createHash } from 'node:crypto';
import { readFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { validateEvidenceQuote } from '@docproof/shared';

const prisma = new PrismaClient();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const FIXTURES_DIR = path.join(REPO_ROOT, 'fixtures');
const UPLOADS_DIR = process.env.UPLOAD_DIR || path.join(REPO_ROOT, 'uploads');

interface SeedValueDef {
  fieldName: string;
  fieldType: string;
  value: string | null;
  evidenceQuote: string | null;
  isGap: boolean;
  gapReason: string | null;
}

interface SeedDocDef {
  id: string;
  type: 'invoice' | 'lease' | 'market_report';
  title: string;
  fileName: string;
  fixtureRelPath: string;
  parsedText: string;
  values: SeedValueDef[];
}

const SEED_DOCS: SeedDocDef[] = [
  {
    id: 'doc-invoice-001',
    type: 'invoice',
    title: 'Invoice — Meridian Office Supplies',
    fileName: 'invoice-001.pdf',
    fixtureRelPath: 'documents/invoice-001.pdf',
    parsedText: [
      'MERIDIAN OFFICE SUPPLIES LLC',
      '482 Commerce Way, Suite 210',
      'Eastport, CA 94702',
      '',
      'INVOICE',
      '',
      'Invoice Number: INV-2025-0847',
      'Issue Date: 2025-09-14',
      'Due Date: 2025-10-14',
      'Payment Terms: Net 30',
      '',
      'Bill To:',
      'Lomi Labs Inc.',
      '900 Mission Street, Floor 5',
      'San Francisco, CA 94103',
      '',
      'Description                              Qty    Unit Price      Amount',
      '----------------------------------------------------------------------',
      'Standing desk, model SD-400                4       $589.00   $2,356.00',
      'Ergonomic chair, model EC-220              4       $412.50   $1,650.00',
      'Monitor arm, dual, model MA-2              6        $89.00     $534.00',
      'Delivery and assembly                      1       $275.00     $275.00',
      '----------------------------------------------------------------------',
      '                                        Subtotal:            $4,815.00',
      '                                        Sales Tax (8.625%):    $415.29',
      '                                        Total Due:           $5,230.29',
      '',
      'Please reference the invoice number on all payments.',
      'Payments by ACH to the account on file. A late fee of 1.5% per month',
      'applies to balances outstanding past the due date.',
    ].join('\n'),
    values: [
      {
        fieldName: 'invoice_number',
        fieldType: 'string',
        value: 'INV-2025-0847',
        evidenceQuote: 'Invoice Number: INV-2025-0847',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'issue_date',
        fieldType: 'date',
        value: '2025-09-14',
        evidenceQuote: 'Issue Date: 2025-09-14',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'due_date',
        fieldType: 'date',
        value: '2025-10-14',
        evidenceQuote: 'Due Date: 2025-10-14',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'vendor_name',
        fieldType: 'string',
        value: 'MERIDIAN OFFICE SUPPLIES LLC',
        evidenceQuote: 'MERIDIAN OFFICE SUPPLIES LLC',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'total_amount',
        fieldType: 'money',
        value: '$5,230.29',
        evidenceQuote: 'Total Due: $5,230.29',
        isGap: false,
        gapReason: null,
      },
    ],
  },
  {
    id: 'doc-lease-001',
    type: 'lease',
    title: 'Lease excerpt — 1200 Harbor Street, Unit 4B',
    fileName: 'lease-excerpt-001.pdf',
    fixtureRelPath: 'documents/lease-excerpt-001.pdf',
    parsedText: [
      'RESIDENTIAL LEASE AGREEMENT (EXCERPT)',
      '',
      'Premises: 1200 Harbor Street, Unit 4B, Eastport, CA 94701',
      '',
      '1. PARTIES. This Lease Agreement is entered into between Harborview',
      'Residential LP ("Landlord") and Dana Okafor ("Tenant").',
      '',
      '2. TERM. The initial term of this Lease shall be twenty-four (24)',
      'months, commencing on March 1, 2025 and ending on February 28, 2027,',
      'unless terminated earlier in accordance with this Agreement.',
      '',
      '3. RENT. Tenant shall pay Landlord monthly rent of $2,350.00, due on',
      'the first day of each calendar month. Rent received after the fifth',
      'day of the month is subject to a late charge of $75.00.',
      '',
      '4. SECURITY DEPOSIT. Upon execution of this Agreement, Tenant shall',
      'deposit with Landlord the sum of $3,525.00 as a security deposit,',
      'to be held and disbursed in accordance with applicable law.',
      '',
      '5. UTILITIES. Tenant is responsible for electricity, gas, and',
      'internet service. Landlord pays for water, sewer, and refuse',
      'collection.',
      '',
      '6. OCCUPANCY. The Premises shall be occupied solely by Tenant and',
      "one additional registered occupant. Subletting requires Landlord's",
      'prior written consent.',
    ].join('\n'),
    values: [
      {
        fieldName: 'tenant_name',
        fieldType: 'string',
        value: 'Dana Okafor',
        evidenceQuote: 'Dana Okafor ("Tenant")',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'monthly_rent',
        fieldType: 'money',
        value: '$2,350.00',
        evidenceQuote: 'monthly rent of $2,350.00',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'security_deposit',
        fieldType: 'money',
        value: '$3,525.00',
        evidenceQuote: 'sum of $3,525.00 as a security deposit',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'lease_start',
        fieldType: 'date',
        value: '2025-03-01',
        evidenceQuote: 'commencing on March 1, 2025',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'term_months',
        fieldType: 'number',
        value: '24',
        evidenceQuote: 'twenty-four (24) months',
        isGap: false,
        gapReason: null,
      },
    ],
  },
  {
    id: 'doc-report-001',
    type: 'market_report',
    title: 'Market report excerpt — Eastport Rental Market, Q3',
    fileName: 'market-report-excerpt-001.pdf',
    fixtureRelPath: 'documents/market-report-excerpt-001.pdf',
    parsedText: [
      'EASTPORT RENTAL MARKET REPORT (EXCERPT)',
      'Prepared by Shoreline Market Analytics',
      '',
      'Reporting Period: Q3 2025',
      'Market Area: Eastport-Harborview Submarket',
      '',
      'MARKET OVERVIEW',
      '',
      'The Eastport-Harborview Submarket continued to tighten through the',
      'third quarter. The overall vacancy rate declined to 4.2%, down from',
      '4.9% in the prior quarter, driven by steady absorption of the two',
      'projects delivered in late 2024 and no new completions this quarter.',
      '',
      'Average asking rent for a one-bedroom unit reached $1,985 per month,',
      'a year-over-year increase of 3.8%. Two-bedroom units averaged $2,540',
      'per month over the same period. Concessions remain limited to',
      'select lease-ups, with most stabilized properties offering none.',
      '',
      'SUPPLY',
      '',
      'No new units were delivered in Q3. One project of 96 units at',
      'Dockside Commons remains under construction, with completion',
      'expected in Q2 2026. No additional projects have broken ground',
      'this year, suggesting constrained supply through at least 2027.',
      '',
      'OUTLOOK',
      '',
      'Shoreline Market Analytics expects vacancy to remain below 5%',
      'through the next four quarters, with rent growth moderating toward',
      '3% as affordability pressure builds at the upper end of the market.',
    ].join('\n'),
    values: [
      {
        fieldName: 'report_quarter',
        fieldType: 'string',
        value: 'Q3 2025',
        evidenceQuote: 'Reporting Period: Q3 2025',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'market_area',
        fieldType: 'string',
        value: 'Eastport-Harborview Submarket',
        evidenceQuote: 'Market Area: Eastport-Harborview Submarket',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'vacancy_rate',
        fieldType: 'percent',
        value: '4.2%',
        evidenceQuote: 'overall vacancy rate declined to 4.2%',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'average_rent_1br',
        fieldType: 'money',
        value: '$1,985',
        evidenceQuote: 'reached $1,985 per month',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'year_over_year_rent_growth',
        fieldType: 'percent',
        value: '3.8%',
        evidenceQuote: 'year-over-year increase of 3.8%',
        isGap: false,
        gapReason: null,
      },
      {
        fieldName: 'median_household_income',
        fieldType: 'money',
        value: null,
        evidenceQuote: null,
        isGap: true,
        gapReason: 'Field not present in document',
      },
    ],
  },
];

async function seed() {
  await mkdir(UPLOADS_DIR, { recursive: true });

  for (const doc of SEED_DOCS) {
    const existing = await prisma.document.findUnique({ where: { id: doc.id } });
    if (existing) {
      continue;
    }

    const srcPath = path.join(FIXTURES_DIR, doc.fixtureRelPath);
    const destPath = path.join(UPLOADS_DIR, `${doc.id}-v1-${doc.fileName}`);
    await copyFile(srcPath, destPath);

    const fileBytes = await readFile(srcPath);
    const fileHash = createHash('sha256').update(fileBytes).digest('hex');

    await prisma.$transaction(async (tx) => {
      await tx.document.create({
        data: {
          id: doc.id,
          type: doc.type,
          title: doc.title,
          currentVersionNumber: 1,
        },
      });

      const version = await tx.documentVersion.create({
        data: {
          documentId: doc.id,
          versionNumber: 1,
          fileName: doc.fileName,
          filePath: destPath,
          fileHash,
          parsedText: doc.parsedText,
          extractionStatus: 'extracted',
          promptLog: 'seeded-v1-fixture',
          rawResponse: 'seeded-v1-fixture',
        },
      });

      for (const val of doc.values) {
        const match = val.evidenceQuote
          ? validateEvidenceQuote(doc.parsedText, val.evidenceQuote)
          : { isValid: false, startOffset: null, endOffset: null };

        await tx.extractedValue.create({
          data: {
            versionId: version.id,
            fieldName: val.fieldName,
            fieldType: val.fieldType,
            value: val.value,
            evidenceQuote: val.evidenceQuote,
            startOffset: match.isValid ? match.startOffset : null,
            endOffset: match.isValid ? match.endOffset : null,
            isGap: val.isGap,
            gapReason: val.gapReason,
            status: 'pending',
          },
        });
      }
    });
  }

  console.log('Seeded Version 1 fixtures successfully.');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
