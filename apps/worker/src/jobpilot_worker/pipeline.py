"""End-to-end scraping, deduplication, AI triage, persistence, and Telegram alert pipeline."""

from __future__ import annotations

import json
import logging
import uuid
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from jobpilot_worker.config import WorkerSettings
from jobpilot_worker.models import Application, Job, JobStatus
from jobpilot_worker.scrapers import BaseScraper, GitHubIssuesScraper, RawJob, RssFeedScraper
from jobpilot_worker.telegram import notify_telegram_high_match

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class CurationApiResult:
    """Subset of Stage 2 /api/curation response consumed by the worker."""

    match_score: int
    strengths: list[str]
    gaps: list[str]
    contact_email: str | None
    application_type: str
    selected_module_ids: list[str]
    email_subject: str
    email_body: str


def load_scrapers_from_config(
    sources_path: str | Path, *, github_token: str = ""
) -> list[BaseScraper]:
    """Build enabled scrapers from sources.json."""
    path = Path(sources_path)
    if not path.exists():
        logger.warning("Sources file not found at %s; returning empty scraper list.", path)
        return []

    raw = json.loads(path.read_text(encoding="utf-8"))
    scrapers: list[BaseScraper] = []

    for repo_cfg in raw.get("github_repos", []):
        if not repo_cfg.get("enabled", True):
            continue
        scrapers.append(
            GitHubIssuesScraper(
                repo=str(repo_cfg["repo"]),
                name=str(repo_cfg.get("name") or f"github:{repo_cfg['repo']}"),
                max_items=int(repo_cfg.get("max_items", 20)),
                github_token=github_token,
            )
        )

    for feed_cfg in raw.get("rss_feeds", []):
        if not feed_cfg.get("enabled", True):
            continue
        scrapers.append(
            RssFeedScraper(
                feed_url=str(feed_cfg["url"]),
                name=str(feed_cfg["name"]),
                max_items=int(feed_cfg.get("max_items", 20)),
            )
        )

    return scrapers


def deduplicate_raw_jobs(
    jobs: list[RawJob],
    *,
    existing_urls: set[str],
    existing_hashes: set[str],
) -> list[RawJob]:
    """Filter out jobs already seen by URL or content_hash (both DB and in-batch)."""
    seen_urls = {u.strip().lower() for u in existing_urls}
    seen_hashes = set(existing_hashes)
    unique: list[RawJob] = []

    for job in jobs:
        norm_url = job.url.strip().lower()
        content_hash = job.content_hash
        if norm_url in seen_urls or content_hash in seen_hashes:
            continue
        seen_urls.add(norm_url)
        seen_hashes.add(content_hash)
        unique.append(job)

    return unique


def request_curation(
    job: RawJob,
    *,
    app_base_url: str,
    worker_api_secret: str = "",
    client: httpx.Client | None = None,
) -> CurationApiResult | None:
    """Call Stage 2 POST /api/curation to score and curate resume modules for a job."""
    url = f"{app_base_url.rstrip('/')}/api/curation"
    headers: dict[str, str] = {"Content-Type": "application/json"}
    if worker_api_secret:
        headers["X-Worker-Secret"] = worker_api_secret

    body = {
        "jobTitle": job.title,
        "company": job.company,
        "jobDescription": job.description
        if len(job.description) >= 20
        else f"{job.title} - {job.description}",
    }

    try:
        if client is not None:
            response = client.post(url, json=body, headers=headers)
            response.raise_for_status()
            data: dict[str, Any] = response.json()
        else:
            with httpx.Client(timeout=30.0) as http_client:
                response = http_client.post(url, json=body, headers=headers)
                response.raise_for_status()
                data = response.json()
    except Exception as exc:
        logger.warning("Curation API call failed for %s: %s", job.url, exc)
        return None

    email_draft = data.get("emailDraft") or {}
    return CurationApiResult(
        match_score=int(data["matchScore"]),
        strengths=[str(s) for s in data.get("strengths", [])],
        gaps=[str(g) for g in data.get("gaps", [])],
        contact_email=data.get("contactEmail"),
        application_type=str(data.get("applicationType", "external_ats")),
        selected_module_ids=[str(m) for m in data.get("selectedModuleIds", [])],
        email_subject=str(email_draft.get("subject", f"Application: {job.title}")),
        email_body=str(email_draft.get("body", "")),
    )


def _normalize_sqlalchemy_url(database_url: str) -> str:
    if database_url.startswith("postgresql://"):
        return database_url.replace("postgresql://", "postgresql+psycopg://", 1)
    return database_url


def _load_existing_dedup_sets(session: Session) -> tuple[set[str], set[str]]:
    rows = session.execute(select(Job.url, Job.metadata_json)).all()
    urls: set[str] = set()
    hashes: set[str] = set()
    for url, metadata in rows:
        if url:
            urls.add(url.strip().lower())
        if isinstance(metadata, dict) and metadata.get("content_hash"):
            hashes.add(str(metadata["content_hash"]))
    return urls, hashes


def persist_and_notify_jobs(
    jobs: list[RawJob],
    *,
    settings: WorkerSettings,
    session: Session,
    http_client: httpx.Client | None = None,
) -> tuple[int, int]:
    """Deduplicate, curate, save to DB, and notify Telegram for high-match jobs."""
    existing_urls, existing_hashes = _load_existing_dedup_sets(session)
    new_jobs = deduplicate_raw_jobs(
        jobs, existing_urls=existing_urls, existing_hashes=existing_hashes
    )

    persisted = 0
    notified = 0

    for raw in new_jobs:
        curation = request_curation(
            raw,
            app_base_url=settings.app_base_url,
            worker_api_secret=settings.worker_api_secret,
            client=http_client,
        )

        contact_email = (
            curation.contact_email if curation and curation.contact_email else raw.contact_email
        )
        match_score = Decimal(curation.match_score) if curation is not None else None

        metadata: dict[str, Any] = {
            **raw.metadata,
            "content_hash": raw.content_hash,
        }
        if curation is not None:
            metadata["strengths"] = curation.strengths
            metadata["gaps"] = curation.gaps
            metadata["application_type"] = curation.application_type

        job_row = Job(
            source=raw.source,
            url=raw.url,
            company=raw.company,
            title=raw.title,
            description=raw.description,
            contact_email=contact_email,
            match_score=match_score,
            status=JobStatus.PENDING,
            metadata_json=metadata,
        )
        session.add(job_row)
        session.flush()

        if curation is not None:
            valid_uuids: list[uuid.UUID] = []
            for mod_id in curation.selected_module_ids:
                try:
                    valid_uuids.append(uuid.UUID(mod_id))
                except ValueError:
                    continue

            session.add(
                Application(
                    job_id=job_row.id,
                    selected_module_ids=valid_uuids,
                    email_subject=curation.email_subject,
                    email_body=curation.email_body,
                )
            )

        session.commit()
        persisted += 1

        if curation is not None and curation.match_score >= settings.match_notify_threshold:
            sent = notify_telegram_high_match(
                bot_token=settings.telegram_bot_token,
                chat_id=settings.telegram_allowed_chat_id,
                job_id=str(job_row.id),
                company=job_row.company,
                title=job_row.title,
                match_score=curation.match_score,
                contact_email=contact_email,
                strengths=curation.strengths,
                app_base_url=settings.app_base_url,
                client=http_client,
            )
            if sent:
                notified += 1

    return persisted, notified


def execute_pipeline(
    settings: WorkerSettings,
    *,
    scrapers: list[BaseScraper] | None = None,
    dry_run: bool = False,
) -> tuple[int, int, int]:
    """Run all configured scrapers and optionally persist/notify."""
    active_scrapers = (
        scrapers
        if scrapers is not None
        else load_scrapers_from_config(settings.sources_path, github_token=settings.github_token)
    )

    collected: list[RawJob] = []
    for scraper in active_scrapers:
        try:
            items = scraper.fetch()
            logger.info("Scraper %s fetched %d items.", scraper.name, len(items))
            collected.extend(items)
        except Exception as exc:
            logger.error("Scraper %s failed: %s", scraper.name, exc)

    if dry_run:
        deduped = deduplicate_raw_jobs(collected, existing_urls=set(), existing_hashes=set())
        return len(deduped), 0, 0

    engine = create_engine(_normalize_sqlalchemy_url(settings.database_url))
    with Session(engine) as session:
        persisted, notified = persist_and_notify_jobs(collected, settings=settings, session=session)

    return len(collected), persisted, notified
