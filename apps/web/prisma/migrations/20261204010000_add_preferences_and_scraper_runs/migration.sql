-- Add search_preferences and scraper_runs tables for pre-filtering and scraper observability

CREATE TABLE "search_preferences" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "target_roles" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "accepted_seniorities" TEXT[] NOT NULL DEFAULT ARRAY['intern', 'junior', 'mid']::TEXT[],
    "work_models" TEXT[] NOT NULL DEFAULT ARRAY['remote', 'hybrid']::TEXT[],
    "accepted_cities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "whitelist_stack" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "blacklist_terms" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_preferences_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "scraper_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'success',
    "found_count" INTEGER NOT NULL DEFAULT 0,
    "filtered_out_count" INTEGER NOT NULL DEFAULT 0,
    "sent_to_ai_count" INTEGER NOT NULL DEFAULT 0,
    "persisted_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scraper_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_scraper_runs_started_at" ON "scraper_runs"("started_at");
CREATE INDEX "idx_scraper_runs_source_started" ON "scraper_runs"("source", "started_at");
