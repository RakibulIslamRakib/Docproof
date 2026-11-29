# Docproof — Evidence-Verified Document Extraction & Review

Docproof is a full-stack document extraction and human review workbench. PDFs are parsed, extracted by an LLM with **verbatim source quotes**, verified deterministically against the parsed text to eliminate hallucinations, and reviewed by humans—with automatic **review carry-over** when revised versions arrive.

---

## 1. Quickstart (`docker compose up`)

1. Copy `.env.example` to `.env` and set your `GEMINI_API_KEY` (or set `LLM_PROVIDER=openai` / `anthropic` with `LLM_API_KEY`).
2. Start the entire stack from the repo root:
   ```sh
   docker compose up --build
   ```
   This starts Postgres 16, Redis 7, runs Prisma migrations, seeds Version 1 of the three sample documents from `fixtures/`, and launches the Fastify API + BullMQ worker (`:4000`) and Next.js Review UI (`:3000`).
3. Open **http://localhost:3100** (or `http://localhost:3000` if mapped) and click around:
   - **Check Gaps**: Open `Market report excerpt — Eastport Rental Market, Q3` (`doc-report-001`) to see `median_household_income` surfaced as an explicit **Gap** (`Field not present in document`).
   - **Review & Carry-Over**: Open `Invoice — Meridian Office Supplies` (`doc-invoice-001`), approve or correct fields (e.g. `vendor_name`, `invoice_number`, `due_date`), then click **Upload New Version** and upload `fixtures/documents/invoice-001.v2.pdf`.
   - **Verify Diff**: Watch V2 extract and show **3 carried-over** fields (`invoice_number`, `issue_date`, `vendor_name`) and **2 pending** changed fields (`due_date`, `total_amount`) with V1's previous value and review shown alongside.

---

## 2. Monorepo Layout & Turborepo

```text
Docproof/
├── apps/
│   ├── api/          # Fastify REST API + BullMQ extraction worker + Startup Reconciler
│   └── web/          # Next.js 14 (App Router) + Tailwind CSS Review Workbench
├── packages/
│   ├── shared/       # Domain types, EXPECTED_FIELDS, Zod schemas, verbatim evidence matcher
│   └── database/     # Prisma schema, SQL migrations, V1 fixture seed
├── fixtures/         # Sample PDFs and field definitions
└── docker/           # API and Web Dockerfiles
```

**Why Turborepo**: `turbo.json` wires `build`, `test`, and `lint` across workspaces with topological caching (`^build`). `@docproof/shared` compiles once and is consumed by both `apps/api` (Zod extraction validation, evidence matching) and `apps/web` (API DTO types).

---

## 3. Data Model (`Document → DocumentVersion → ExtractedValue → ValueReview`)

- **`Document`**: Stable logical document (`id`, `type`, `title`, `currentVersionNumber`).
- **`DocumentVersion`**: Immutable snapshot per upload (`versionNumber`, `filePath`, `fileHash`, `parsedText`, `extractionStatus`, `promptLog`, `rawResponse`, `errorMessage`). Storing `parsedText` per version ensures V1's evidence and UI remain inspectable even after V2 exists.
- **`ExtractedValue`**: One row per `(versionId, fieldName)` with `value`, `evidenceQuote`, `startOffset`, `endOffset`, `isGap`, `gapReason`, `status` (`pending | approved | corrected | carried_over`), and `previousValueId` (linking `Vn → V(n-1)`).
- **`ValueReview`**: **Annotation model** (`action: approved | corrected`, `correctedValue`, `note`, `reviewedAt`). Keeping `ExtractedValue.value` immutable preserves the original LLM output so the UI can display `correctedValue` prominently with the LLM value struck through beside it.

---

## 4. Redis vs. Postgres Boundary & Crash Recovery

- **Postgres is the system of record** for all documents, versions, parsed text, extracted values, reviews, and visible statuses.
- **Redis (BullMQ) is strictly an ephemeral work queue** for triggering background extraction (`jobId: extract-{versionId}`).
- **Surviving restarts & `FLUSHALL`**:
  1. **Atomic claim**: Workers claim jobs with `UPDATE document_versions SET extraction_status = 'extracting' WHERE id = $1 AND extraction_status = 'queued'`. Duplicate runs or superseded versions exit cleanly.
  2. **Idempotent writes**: Value persistence checks `(versionId, fieldName)` inside a transaction so retries never duplicate rows.
  3. **Startup Reconciler**: On API/worker boot, `reconcileStuckAndQueuedVersions` queries Postgres for any version in `queued` or `extracting` without an active BullMQ job, resets stuck `extracting` rows back to `queued`, and re-enqueues them. Even after `redis-cli FLUSHALL` + restart, zero data is lost and incomplete jobs recover automatically.

---

## 5. Key Design Decisions & Tradeoffs

- **Fastify + TypeScript**: Matches the brief's Node.js + TypeScript API requirement while sharing Zod schemas and Prisma types directly across the monorepo.
- **Configurable LLM Provider**: Defaults to Gemini (`@google/generative-ai`, `temperature: 0`, JSON mode) with a Zod self-correction retry loop (max 2 retries), and supports OpenAI / Anthropic / custom endpoints via `LLM_PROVIDER` and `LLM_API_KEY`.
- **"Unchanged" Definition for Carry-Over**: A field is carried over from `V(n-1)` to `Vn` when `V(n-1)`'s `evidenceQuote` still appears verbatim (whitespace-normalized) in `Vn`'s `parsedText` **and** the normalized extracted value matches. We intentionally avoid character-offset matching because insertions (like V2's revision notice) shift downstream offsets.
- **In-flight Supersession**: When V2 arrives while V1 is `queued` or `extracting`, V1 is marked `superseded` in Postgres and V2 is queued immediately. If V1's worker finishes late, its transaction sees `superseded` and aborts without overwriting state.
- **No Vector DB**: These are single/few-page structured documents; sending full parsed text to the LLM with verbatim quote verification is simpler, cheaper, and avoids chunk-boundary bugs.

---

## 6. What Was Cut for Time & Next Steps

- **Cut for time**: Multi-user authentication/RBAC, object storage (S3/GCS) instead of local volume uploads, and SSE/WebSockets (replaced with 2s smart polling only while jobs are in-flight).
- **Next**: Add Playwright E2E tests against live Docker containers, per-page OCR fallback (`pdfjs` + Tesseract/Vision) for scanned PDFs, and an audit log export endpoint.

---

## 7. Scaling to 10,000 Documents/Day

- **Uploads**: Replace local disk with S3/GCS presigned URLs so the API never buffers PDF bytes.
- **Workers**: Run `apps/api/dist/worker.js` as an independently autoscaled deployment (scaling on BullMQ queue depth) with per-provider rate-limiters.
- **Database**: Partition `document_versions` / `extracted_values` or archive old `promptLog`/`rawResponse` payloads to cold object storage after 30 days.
