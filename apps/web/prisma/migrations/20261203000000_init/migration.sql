-- JobPilot Initial Schema Migration (PostgreSQL / Supabase compatible)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- CreateEnum
CREATE TYPE "resume_module_type" AS ENUM (
    'summary',
    'experience',
    'project',
    'education',
    'skill_group'
);

-- CreateEnum
CREATE TYPE "job_status" AS ENUM (
    'pending',
    'approved',
    'sent',
    'interview',
    'rejected',
    'discarded'
);

-- CreateTable
CREATE TABLE "resume_modules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" "resume_module_type" NOT NULL,
    "title" TEXT NOT NULL,
    "content_json" JSONB,
    "content_md" TEXT NOT NULL,
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resume_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "contact_email" TEXT,
    "match_score" DECIMAL(5,2),
    "status" "job_status" NOT NULL DEFAULT 'pending',
    "metadata" JSONB,
    "scraped_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_id" UUID NOT NULL,
    "selected_module_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    "email_subject" TEXT NOT NULL,
    "email_body" TEXT NOT NULL,
    "pdf_url" TEXT,
    "pdf_hash" TEXT,
    "sent_at" TIMESTAMPTZ(6),
    "follow_up_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ats_audits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "resume_filename" TEXT,
    "resume_text" TEXT NOT NULL,
    "job_description" TEXT NOT NULL,
    "ats_score" DECIMAL(5,2) NOT NULL,
    "missing_keywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "suggestions" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ats_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_resume_modules_type_active" ON "resume_modules"("type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_url_key" ON "jobs"("url");

-- CreateIndex
CREATE INDEX "idx_jobs_status_score" ON "jobs"("status", "match_score");

-- CreateIndex
CREATE INDEX "idx_jobs_created_at" ON "jobs"("created_at");

-- CreateIndex
CREATE INDEX "idx_applications_job_id" ON "applications"("job_id");

-- CreateIndex
CREATE INDEX "idx_applications_follow_up_at" ON "applications"("follow_up_at");

-- CreateIndex
CREATE INDEX "idx_ats_audits_created_at" ON "ats_audits"("created_at");

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_job_id_fkey"
    FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
