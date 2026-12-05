"""Unit tests for JobPilot worker schema mirror and scraper CLI."""

from __future__ import annotations

import pytest

from jobpilot_worker.config import WorkerSettings
from jobpilot_worker.models import Base, JobStatus, ResumeModuleType
from jobpilot_worker.scraper import main, run_scraper


def test_schema_tables_match_canonical_prisma_schema() -> None:
    assert set(Base.metadata.tables.keys()) == {
        "resume_modules",
        "jobs",
        "applications",
        "ats_audits",
        "search_preferences",
        "scraper_runs",
    }


def test_enums_match_kanban_and_module_contracts() -> None:
    assert [item.value for item in ResumeModuleType] == [
        "summary",
        "experience",
        "project",
        "education",
        "skill_group",
    ]
    assert [item.value for item in JobStatus] == [
        "pending",
        "approved",
        "sent",
        "interview",
        "rejected",
        "discarded",
    ]


def test_scraper_dry_run_succeeds_without_database_url() -> None:
    settings = WorkerSettings(DATABASE_URL="", SCRAPER_DRY_RUN=True)
    summary = run_scraper(settings, skip_network_on_dry_run=True)
    assert summary.dry_run is True
    assert summary.fetched == 0
    assert summary.persisted == 0


def test_scraper_requires_database_url_when_live() -> None:
    settings = WorkerSettings(DATABASE_URL="", SCRAPER_DRY_RUN=False)
    with pytest.raises(ValueError, match="DATABASE_URL"):
        run_scraper(settings)


def test_scraper_cli_dry_run_returns_zero() -> None:
    assert main(["--dry-run", "--skip-network"]) == 0
