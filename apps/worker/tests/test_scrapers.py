"""Unit tests for worker scrapers, deduplication, sources.json, and Telegram payloads."""

from __future__ import annotations

from pathlib import Path

from jobpilot_worker.pipeline import deduplicate_raw_jobs, load_scrapers_from_config
from jobpilot_worker.scrapers import (
    GitHubIssuesScraper,
    RawJob,
    RssFeedScraper,
    extract_contact_email,
)
from jobpilot_worker.telegram import build_job_notification_payload


def test_extract_contact_email_ignores_noreply_and_example() -> None:
    text = "Do not reply to noreply@github.com or test@example.com. Send CV to vagas@acme.com.br."
    assert extract_contact_email(text) == "vagas@acme.com.br"


def test_github_issues_scraper_parses_jobs_and_skips_prs() -> None:
    scraper = GitHubIssuesScraper("backend-br/vagas")
    payload = [
        {
            "number": 101,
            "html_url": "https://github.com/backend-br/vagas/issues/101",
            "title": "[Remoto] Senior Python Engineer na Acme Tech",
            "body": "Stack: Python 3.12, PostgreSQL. Envie CV para rh@acmetech.io",
            "labels": [{"name": "Remoto"}, {"name": "Senior"}],
        },
        {
            "number": 102,
            "html_url": "https://github.com/backend-br/vagas/pull/102",
            "title": "Fix README",
            "body": "Docs",
            "pull_request": {"url": "https://api.github.com/..."},
        },
    ]

    jobs = scraper.parse_issues(payload)
    assert len(jobs) == 1
    assert jobs[0].company == "Acme Tech"
    assert jobs[0].contact_email == "rh@acmetech.io"
    assert jobs[0].metadata["issue_number"] == 101


def test_rss_scraper_parses_rss_and_strips_html() -> None:
    xml = """<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0">
      <channel>
        <title>Jobs</title>
        <item>
          <title>Orbital Labs: Full-Stack TypeScript Engineer</title>
          <link>https://jobs.orbital.dev/123</link>
          <description>&lt;p&gt;Next.js + Postgres. Apply: jobs@orbital.dev&lt;/p&gt;</description>
        </item>
      </channel>
    </rss>"""

    scraper = RssFeedScraper("https://jobs.orbital.dev/rss", name="orbital")
    jobs = scraper.parse_xml(xml)
    assert len(jobs) == 1
    assert jobs[0].company == "Orbital Labs"
    assert jobs[0].title == "Full-Stack TypeScript Engineer"
    assert jobs[0].contact_email == "jobs@orbital.dev"
    assert "<p>" not in jobs[0].description


def test_deduplicate_raw_jobs_filters_by_url_and_content_hash() -> None:
    job_a = RawJob(
        source="github:backend-br/vagas",
        url="https://example.org/jobs/1",
        company="Acme",
        title="Backend Engineer",
        description="Python + SQL",
    )
    job_a_dup_url = RawJob(
        source="rss:feed",
        url="HTTPS://EXAMPLE.ORG/JOBS/1",
        company="Acme Corp",
        title="Backend",
        description="Same URL",
    )
    job_b = RawJob(
        source="rss:feed",
        url="https://example.org/jobs/2",
        company="Beta",
        title="Frontend Engineer",
        description="Next.js",
    )

    unique = deduplicate_raw_jobs(
        [job_a, job_a_dup_url, job_b],
        existing_urls={"https://example.org/jobs/2"},
        existing_hashes=set(),
    )
    assert [j.url for j in unique] == ["https://example.org/jobs/1"]

    # Content hash dedup
    unique_after_hash = deduplicate_raw_jobs(
        [job_a],
        existing_urls=set(),
        existing_hashes={job_a.content_hash},
    )
    assert unique_after_hash == []


def test_load_scrapers_from_sources_json() -> None:
    sources_file = Path(__file__).resolve().parents[1] / "sources.json"
    scrapers = load_scrapers_from_config(sources_file)
    names = [s.name for s in scrapers]
    assert "gupy" in names
    assert "vagascom" in names
    assert "programathor" in names
    assert "remotar" in names
    assert "remoteok" in names
    assert "github:backend-br/vagas" in names
    assert "github:frontendbr/vagas" in names
    assert "github:react-brasil/vagas" in names
    assert "github:soujava/vagas-java" in names
    assert "github:androiddevbr/vagas" in names


def test_telegram_notification_payload_includes_inline_buttons() -> None:
    with_email = build_job_notification_payload(
        chat_id="12345",
        job_id="job-uuid-1",
        company="Acme",
        title="Senior Engineer",
        match_score=88,
        contact_email="jobs@acme.io",
        strengths=["TypeScript", "PostgreSQL"],
        app_base_url="https://jobpilot.app",
    )
    rows = with_email["reply_markup"]["inline_keyboard"]
    assert rows[0][0]["callback_data"] == "approve:job-uuid-1"
    assert rows[1][0]["url"] == "https://jobpilot.app/jobs/job-uuid-1"
    assert rows[1][1]["callback_data"] == "discard:job-uuid-1"

    without_email = build_job_notification_payload(
        chat_id="12345",
        job_id="job-uuid-2",
        company="Beta",
        title="Engineer",
        match_score=80,
        contact_email=None,
        strengths=[],
        app_base_url="https://jobpilot.app",
    )
    assert len(without_email["reply_markup"]["inline_keyboard"]) == 1
