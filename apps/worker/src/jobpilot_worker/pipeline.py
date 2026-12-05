"""Scraping, pre-filtering, deduplication, AI triage, observability, and Telegram alerts."""

from __future__ import annotations

import json
import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from jobpilot_worker.config import WorkerSettings
from jobpilot_worker.models import Application, Job, JobStatus, ScraperRun, SearchPreference
from jobpilot_worker.prefilter import SearchPreferencesDTO, evaluate_prefilter
from jobpilot_worker.scrapers import (
    BaseScraper,
    GitHubIssuesScraper,
    GmailAlertsScraper,
    GupyScraper,
    ProgramathorScraper,
    RawJob,
    RemotarScraper,
    RemoteOkScraper,
    RssFeedScraper,
    VagasComScraper,
)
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


@dataclass(frozen=True)
class SourceRunMetrics:
    """Per-source observability counters saved to scraper_runs."""

    source: str
    status: str
    found_count: int
    filtered_out_count: int
    sent_to_ai_count: int
    persisted_count: int
    notified_count: int
    error_message: str | None
    started_at: datetime
    finished_at: datetime


def load_preferences_from_db(session: Session) -> SearchPreferencesDTO:
    """Load singleton search_preferences row from PostgreSQL, or return safe defaults."""
    row = session.get(SearchPreference, "default")
    if row is None:
        return SearchPreferencesDTO()
    return SearchPreferencesDTO(
        target_roles=list(row.target_roles or []),
        accepted_seniorities=list(row.accepted_seniorities or []),
        work_models=list(row.work_models or []),
        accepted_cities=list(row.accepted_cities or []),
        whitelist_stack=list(row.whitelist_stack or []),
        blacklist_terms=list(row.blacklist_terms or []),
    )


def load_scrapers_from_config(
    sources_path: str | Path,
    *,
    github_token: str = "",
    preferences: SearchPreferencesDTO | None = None,
    settings: WorkerSettings | None = None,
    dry_run: bool = False,
) -> list[BaseScraper]:
    """Build all enabled direct scrapers, GitHub repos, RSS feeds, and Gmail Alerts connector."""
    path = Path(sources_path)
    if not path.exists():
        logger.warning("Sources file not found at %s; returning empty scraper list.", path)
        return []

    raw = json.loads(path.read_text(encoding="utf-8"))
    prefs = preferences or SearchPreferencesDTO()
    keywords = prefs.target_roles or prefs.whitelist_stack or ["desenvolvedor"]
    scrapers: list[BaseScraper] = []

    direct_cfg = raw.get("direct_boards", {})

    if direct_cfg.get("gupy", {}).get("enabled", True):
        scrapers.append(
            GupyScraper(
                keywords=keywords,
                work_models=prefs.work_models,
                max_items_per_keyword=int(
                    direct_cfg.get("gupy", {}).get("max_items_per_keyword", 15)
                ),
            )
        )

    if direct_cfg.get("vagascom", {}).get("enabled", True):
        scrapers.append(
            VagasComScraper(
                keywords=keywords,
                max_pages=int(direct_cfg.get("vagascom", {}).get("max_pages", 2)),
                delay_seconds=float(direct_cfg.get("vagascom", {}).get("delay_seconds", 1.5)),
            )
        )

    if direct_cfg.get("programathor", {}).get("enabled", True):
        scrapers.append(
            ProgramathorScraper(
                max_items=int(direct_cfg.get("programathor", {}).get("max_items", 20))
            )
        )

    if direct_cfg.get("remotar", {}).get("enabled", True):
        scrapers.append(
            RemotarScraper(max_items=int(direct_cfg.get("remotar", {}).get("max_items", 20)))
        )

    if direct_cfg.get("remoteok", {}).get("enabled", True):
        scrapers.append(
            RemoteOkScraper(max_items=int(direct_cfg.get("remoteok", {}).get("max_items", 20)))
        )

    if (
        direct_cfg.get("gmail_alerts", {}).get("enabled", True)
        and settings is not None
        and settings.gmail_imap_user
        and settings.gmail_imap_app_password
    ):
        scrapers.append(
            GmailAlertsScraper(
                imap_user=settings.gmail_imap_user,
                imap_password=settings.gmail_imap_app_password,
                label=settings.gmail_alerts_label,
                mark_as_read=not dry_run,
                max_emails=int(direct_cfg.get("gmail_alerts", {}).get("max_emails", 30)),
            )
        )

    for repo_cfg in raw.get("github_repos", []):
        if not repo_cfg.get("enabled", True):
            continue
        scrapers.append(
            GitHubIssuesScraper(
                repo=str(repo_cfg["repo"]),
                name=str(repo_cfg.get("name") or f"github:{repo_cfg['repo']}"),
                max_items=int(repo_cfg.get("max_items", 30)),
                days_back=int(repo_cfg.get("days_back", 7)),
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
    preferences: SearchPreferencesDTO | None = None,
    client: httpx.Client | None = None,
) -> CurationApiResult | None:
    """Call Stage 2 POST /api/curation with search_preferences to score and curate modules."""
    url = f"{app_base_url.rstrip('/')}/api/curation"
    headers: dict[str, str] = {"Content-Type": "application/json"}
    if worker_api_secret:
        headers["X-Worker-Secret"] = worker_api_secret

    body: dict[str, Any] = {
        "jobTitle": job.title,
        "company": job.company,
        "jobDescription": job.description
        if len(job.description) >= 20
        else f"{job.title} - {job.description}",
    }
    if preferences is not None:
        body["searchPreferences"] = preferences.to_api_dict()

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


_PRISMA_ONLY_QUERY_PARAMS = frozenset({"schema", "pgbouncer", "connection_limit"})


def _normalize_sqlalchemy_url(database_url: str) -> str:
    url = database_url
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)

    parsed = urlsplit(url)
    if not parsed.query:
        return url

    filtered_params = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k.lower() not in _PRISMA_ONLY_QUERY_PARAMS
    ]
    return urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urlencode(filtered_params), parsed.fragment)
    )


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


def _process_source_jobs(
    source_name: str,
    raw_jobs: list[RawJob],
    *,
    settings: WorkerSettings,
    preferences: SearchPreferencesDTO,
    session: Session,
    existing_urls: set[str],
    existing_hashes: set[str],
    started_at: datetime,
    http_client: httpx.Client | None = None,
) -> SourceRunMetrics:
    """Deduplicate, pre-filter, curate with AI, persist, and notify for one source."""
    unique_jobs = deduplicate_raw_jobs(
        raw_jobs, existing_urls=existing_urls, existing_hashes=existing_hashes
    )

    filtered_out = 0
    sent_to_ai = 0
    persisted = 0
    notified = 0

    for raw in unique_jobs:
        existing_urls.add(raw.url.strip().lower())
        existing_hashes.add(raw.content_hash)

        decision = evaluate_prefilter(raw, preferences)
        if not decision.allowed:
            filtered_out += 1
            logger.debug("Pre-filtered %s (%s): %s", raw.title, raw.source, decision.reason)
            continue

        sent_to_ai += 1
        curation = request_curation(
            raw,
            app_base_url=settings.app_base_url,
            worker_api_secret=settings.worker_api_secret,
            preferences=preferences,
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

    return SourceRunMetrics(
        source=source_name,
        status="success",
        found_count=len(raw_jobs),
        filtered_out_count=filtered_out,
        sent_to_ai_count=sent_to_ai,
        persisted_count=persisted,
        notified_count=notified,
        error_message=None,
        started_at=started_at,
        finished_at=datetime.now(UTC),
    )


def _record_scraper_run(session: Session, metrics: SourceRunMetrics) -> None:
    session.add(
        ScraperRun(
            source=metrics.source,
            status=metrics.status,
            found_count=metrics.found_count,
            filtered_out_count=metrics.filtered_out_count,
            sent_to_ai_count=metrics.sent_to_ai_count,
            persisted_count=metrics.persisted_count,
            error_message=metrics.error_message,
            started_at=metrics.started_at,
            finished_at=metrics.finished_at,
        )
    )
    session.commit()


def run_scrapers_isolated(
    scrapers: list[BaseScraper],
    *,
    preferences: SearchPreferencesDTO,
) -> tuple[list[tuple[str, list[RawJob], datetime]], list[SourceRunMetrics]]:
    """Run every scraper in isolation; failures in one source never abort others."""
    succeeded: list[tuple[str, list[RawJob], datetime]] = []
    failed_metrics: list[SourceRunMetrics] = []

    for scraper in scrapers:
        started_at = datetime.now(UTC)
        try:
            items = scraper.fetch()
            logger.info("Scraper %s fetched %d items.", scraper.name, len(items))
            succeeded.append((scraper.name, items, started_at))
        except Exception as exc:
            logger.error("Scraper %s failed: %s", scraper.name, exc)
            failed_metrics.append(
                SourceRunMetrics(
                    source=scraper.name,
                    status="error",
                    found_count=0,
                    filtered_out_count=0,
                    sent_to_ai_count=0,
                    persisted_count=0,
                    notified_count=0,
                    error_message=str(exc)[:500],
                    started_at=started_at,
                    finished_at=datetime.now(UTC),
                )
            )

    _ = preferences
    return succeeded, failed_metrics


def execute_pipeline(
    settings: WorkerSettings,
    *,
    scrapers: list[BaseScraper] | None = None,
    dry_run: bool = False,
) -> tuple[int, int, int]:
    """Run all configured scrapers with error isolation, pre-filtering, and scraper_runs logs."""
    if dry_run:
        prefs = SearchPreferencesDTO()
        active_scrapers = (
            scrapers
            if scrapers is not None
            else load_scrapers_from_config(
                settings.sources_path,
                github_token=settings.github_token,
                preferences=prefs,
                settings=settings,
                dry_run=True,
            )
        )
        succeeded, _ = run_scrapers_isolated(active_scrapers, preferences=prefs)
        all_jobs = [job for _, items, _ in succeeded for job in items]
        deduped = deduplicate_raw_jobs(all_jobs, existing_urls=set(), existing_hashes=set())
        return len(deduped), 0, 0

    engine = create_engine(_normalize_sqlalchemy_url(settings.database_url))
    total_fetched = 0
    total_persisted = 0
    total_notified = 0

    with Session(engine) as session:
        prefs = load_preferences_from_db(session)
        existing_urls, existing_hashes = _load_existing_dedup_sets(session)

        active_scrapers = (
            scrapers
            if scrapers is not None
            else load_scrapers_from_config(
                settings.sources_path,
                github_token=settings.github_token,
                preferences=prefs,
                settings=settings,
                dry_run=False,
            )
        )

        succeeded, failed_metrics = run_scrapers_isolated(active_scrapers, preferences=prefs)

        for failed in failed_metrics:
            _record_scraper_run(session, failed)

        for source_name, items, started_at in succeeded:
            total_fetched += len(items)
            metrics = _process_source_jobs(
                source_name,
                items,
                settings=settings,
                preferences=prefs,
                session=session,
                existing_urls=existing_urls,
                existing_hashes=existing_hashes,
                started_at=started_at,
            )
            _record_scraper_run(session, metrics)
            total_persisted += metrics.persisted_count
            total_notified += metrics.notified_count

    return total_fetched, total_persisted, total_notified
