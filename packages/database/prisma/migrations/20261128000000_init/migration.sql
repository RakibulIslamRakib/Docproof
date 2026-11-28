-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('invoice', 'lease', 'market_report');

-- CreateEnum
CREATE TYPE "ExtractionStatus" AS ENUM ('queued', 'extracting', 'extracted', 'failed', 'superseded');

-- CreateEnum
CREATE TYPE "ValueStatus" AS ENUM ('pending', 'approved', 'corrected', 'carried_over');

-- CreateEnum
CREATE TYPE "ReviewAction" AS ENUM ('approved', 'corrected');

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "type" "DocumentType" NOT NULL,
    "title" TEXT NOT NULL,
    "current_version_number" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_versions" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "file_hash" TEXT NOT NULL,
    "parsed_text" TEXT,
    "extraction_status" "ExtractionStatus" NOT NULL DEFAULT 'queued',
    "error_message" TEXT,
    "prompt_log" TEXT,
    "raw_response" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "extracted_values" (
    "id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "field_name" TEXT NOT NULL,
    "field_type" TEXT NOT NULL,
    "value" TEXT,
    "evidence_quote" TEXT,
    "start_offset" INTEGER,
    "end_offset" INTEGER,
    "is_gap" BOOLEAN NOT NULL DEFAULT false,
    "gap_reason" TEXT,
    "status" "ValueStatus" NOT NULL DEFAULT 'pending',
    "previous_value_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "extracted_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "value_reviews" (
    "id" TEXT NOT NULL,
    "extracted_value_id" TEXT NOT NULL,
    "action" "ReviewAction" NOT NULL,
    "corrected_value" TEXT,
    "note" TEXT,
    "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "value_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "document_versions_extraction_status_idx" ON "document_versions"("extraction_status");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_document_id_version_number_key" ON "document_versions"("document_id", "version_number");

-- CreateIndex
CREATE INDEX "extracted_values_version_id_status_idx" ON "extracted_values"("version_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "extracted_values_version_id_field_name_key" ON "extracted_values"("version_id", "field_name");

-- CreateIndex
CREATE UNIQUE INDEX "value_reviews_extracted_value_id_key" ON "value_reviews"("extracted_value_id");

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracted_values" ADD CONSTRAINT "extracted_values_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "document_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "extracted_values" ADD CONSTRAINT "extracted_values_previous_value_id_fkey" FOREIGN KEY ("previous_value_id") REFERENCES "extracted_values"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "value_reviews" ADD CONSTRAINT "value_reviews_extracted_value_id_fkey" FOREIGN KEY ("extracted_value_id") REFERENCES "extracted_values"("id") ON DELETE CASCADE ON UPDATE CASCADE;
