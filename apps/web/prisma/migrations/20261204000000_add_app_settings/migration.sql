-- Add app_settings table for runtime configuration (daily email cap, Telegram threshold, profile defaults)

CREATE TABLE "app_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "daily_email_limit" INTEGER NOT NULL DEFAULT 15,
    "match_notify_threshold" INTEGER NOT NULL DEFAULT 75,
    "profile_name" TEXT NOT NULL DEFAULT '',
    "profile_headline" TEXT NOT NULL DEFAULT '',
    "profile_email" TEXT NOT NULL DEFAULT '',
    "profile_location" TEXT NOT NULL DEFAULT '',
    "profile_linkedin" TEXT NOT NULL DEFAULT '',
    "profile_github" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("id")
);
