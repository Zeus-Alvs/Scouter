"""CLI entrypoint for scheduled job scraping runs."""

from __future__ import annotations

import argparse
import logging
from dataclasses import dataclass

from jobpilot_worker.config import WorkerSettings, load_settings
from jobpilot_worker.pipeline import execute_pipeline

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ScrapeRunSummary:
    """Result returned by a scraper execution."""

    dry_run: bool
    fetched: int
    persisted: int
    notified: int = 0


def run_scraper(
    settings: WorkerSettings,
    *,
    dry_run: bool | None = None,
    skip_network_on_dry_run: bool = False,
) -> ScrapeRunSummary:
    """Run the scraping pipeline against configured sources."""
    effective_dry_run = settings.scraper_dry_run if dry_run is None else dry_run

    if not effective_dry_run and not settings.database_url:
        raise ValueError("DATABASE_URL must be configured when running without --dry-run.")

    if effective_dry_run and skip_network_on_dry_run:
        logger.info("JobPilot scraper dry-run completed (network skipped).")
        return ScrapeRunSummary(dry_run=True, fetched=0, persisted=0, notified=0)

    fetched, persisted, notified = execute_pipeline(settings, dry_run=effective_dry_run)
    logger.info(
        "JobPilot scraper run completed (dry_run=%s, fetched=%d, persisted=%d, notified=%d).",
        effective_dry_run,
        fetched,
        persisted,
        notified,
    )
    return ScrapeRunSummary(
        dry_run=effective_dry_run,
        fetched=fetched,
        persisted=persisted,
        notified=notified,
    )


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint invoked by GitHub Actions cron and local runs."""
    parser = argparse.ArgumentParser(description="Run JobPilot scheduled job scraper.")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Execute without writing to the database.",
    )
    parser.add_argument(
        "--skip-network",
        action="store_true",
        help="Skip outbound HTTP calls during dry-run smoke checks.",
    )
    args = parser.parse_args(argv)

    settings = load_settings()
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )

    summary = run_scraper(
        settings,
        dry_run=True if args.dry_run else None,
        skip_network_on_dry_run=args.skip_network,
    )
    logger.info(
        "Summary: dry_run=%s fetched=%d persisted=%d notified=%d",
        summary.dry_run,
        summary.fetched,
        summary.persisted,
        summary.notified,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
