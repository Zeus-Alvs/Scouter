"""GitHub Issues tech job boards scraper (last 7 days, direct contact email focus)."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email

DEFAULT_BR_GITHUB_REPOS: tuple[str, ...] = (
    "backend-br/vagas",
    "frontendbr/vagas",
    "react-brasil/vagas",
    "soujava/vagas-java",
    "androiddevbr/vagas",
)

_COMPANY_PATTERNS = (
    re.compile(r"\b(?:na|no|at|@)\s+([A-Za-z0-9À-ÿ][A-Za-z0-9À-ÿ ._-]{1,50})$", re.IGNORECASE),
    re.compile(r"\[[^\]]+\]\s*.+?\s*[-|–]\s*([A-Za-z0-9À-ÿ][A-Za-z0-9À-ÿ ._-]{1,50})$"),
)


def parse_company_from_issue_title(title: str, fallback: str) -> str:
    """Best-effort company name extraction from standard BR/EN GitHub job issue titles."""
    cleaned = title.strip()
    for pattern in _COMPANY_PATTERNS:
        match = pattern.search(cleaned)
        if match:
            candidate = match.group(1).strip(" -|[]()")
            if candidate:
                return candidate
    return fallback


class GitHubIssuesScraper(BaseScraper):
    """Fetches open job issues created in the last N days from a public GitHub repository."""

    def __init__(
        self,
        repo: str,
        *,
        name: str | None = None,
        max_items: int = 30,
        days_back: int = 7,
        github_token: str = "",
        timeout_seconds: float = 15.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.repo = repo
        self.name = name or f"github:{repo}"
        self.max_items = max_items
        self.days_back = max(1, days_back)
        self.github_token = github_token
        self.timeout_seconds = timeout_seconds
        self._client = client

    def _build_headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "JobPilot-Worker/0.1",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if self.github_token:
            headers["Authorization"] = f"Bearer {self.github_token}"
        return headers

    def parse_issues(
        self,
        items: list[dict[str, Any]],
        *,
        now: datetime | None = None,
    ) -> list[RawJob]:
        """Parse GitHub Issues API JSON payloads into RawJob entries (skip PRs/stale issues)."""
        cutoff = (now or datetime.now(UTC)) - timedelta(days=self.days_back)
        jobs: list[RawJob] = []

        for item in items:
            if "pull_request" in item:
                continue

            created_raw = item.get("created_at")
            if isinstance(created_raw, str) and created_raw.strip():
                try:
                    created_dt = datetime.fromisoformat(created_raw.replace("Z", "+00:00"))
                    if created_dt < cutoff:
                        continue
                except ValueError:
                    pass

            html_url = str(item.get("html_url") or "").strip()
            title = str(item.get("title") or "").strip()
            body = str(item.get("body") or "").strip()
            if not html_url or not title:
                continue

            company = parse_company_from_issue_title(title, fallback=self.repo)
            labels = [
                str(label.get("name"))
                for label in item.get("labels", [])
                if isinstance(label, dict) and label.get("name")
            ]

            jobs.append(
                RawJob(
                    source=self.name,
                    url=html_url,
                    company=company,
                    title=title,
                    description=body or title,
                    contact_email=extract_contact_email(body),
                    metadata={
                        "github_repo": self.repo,
                        "issue_number": item.get("number"),
                        "labels": labels,
                        "created_at": created_raw,
                    },
                )
            )
        return jobs

    def fetch(self) -> list[RawJob]:
        url = f"https://api.github.com/repos/{self.repo}/issues"
        since_iso = (datetime.now(UTC) - timedelta(days=self.days_back)).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        params: dict[str, str | int] = {
            "state": "open",
            "sort": "created",
            "direction": "desc",
            "since": since_iso,
            "per_page": min(max(self.max_items, 1), 100),
        }

        if self._client is not None:
            response = self._client.get(url, params=params, headers=self._build_headers())
            response.raise_for_status()
            payload = response.json()
        else:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                response = client.get(url, params=params, headers=self._build_headers())
                response.raise_for_status()
                payload = response.json()

        if not isinstance(payload, list):
            return []
        return self.parse_issues(payload)
