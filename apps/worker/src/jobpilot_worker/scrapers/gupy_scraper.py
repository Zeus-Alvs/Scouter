"""Gupy public portal API scraper driven by search_preferences."""

from __future__ import annotations

import logging
from typing import Any

import httpx

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email

logger = logging.getLogger(__name__)

GUPY_PORTAL_API_URL = "https://portal.api.gupy.io/api/v1/jobs"


class GupyScraper(BaseScraper):
    """Queries Gupy's public portal search API using search_preferences keywords & work models."""

    def __init__(
        self,
        *,
        keywords: list[str] | None = None,
        work_models: list[str] | None = None,
        max_items_per_keyword: int = 15,
        timeout_seconds: float = 15.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.name = "gupy"
        self.keywords = [k.strip() for k in (keywords or ["desenvolvedor"]) if k.strip()][:5]
        self.work_models = [m.strip().lower() for m in (work_models or []) if m.strip()]
        self.max_items_per_keyword = max_items_per_keyword
        self.timeout_seconds = timeout_seconds
        self._client = client

    def parse_response(self, payload: dict[str, Any]) -> list[RawJob]:
        """Normalize Gupy API JSON items into RawJob objects."""
        items = payload.get("data")
        if not isinstance(items, list):
            return []

        jobs: list[RawJob] = []
        for item in items:
            if not isinstance(item, dict):
                continue
            job_url = str(item.get("jobUrl") or "").strip()
            title = str(item.get("name") or "").strip()
            company = str(item.get("careerPageName") or "Gupy").strip()
            description = str(item.get("description") or title).strip()
            if not job_url or not title:
                continue

            workplace_type = str(item.get("workplaceType") or "").strip().lower()
            is_remote = bool(item.get("isRemoteWork"))
            city = str(item.get("city") or "").strip()
            state = str(item.get("state") or "").strip()
            location = ", ".join(p for p in (city, state) if p) or ("Remoto" if is_remote else "")

            mode_label = (
                "Remoto"
                if is_remote or workplace_type == "remote"
                else ("Híbrido" if workplace_type == "hybrid" else "Presencial")
            )

            jobs.append(
                RawJob(
                    source=self.name,
                    url=job_url,
                    company=company,
                    title=title,
                    description=f"[{mode_label}] {description}",
                    contact_email=extract_contact_email(description),
                    metadata={
                        "gupy_id": item.get("id"),
                        "location": location,
                        "workplace_type": workplace_type or mode_label.lower(),
                        "published_date": item.get("publishedDate"),
                    },
                )
            )
        return jobs

    def _build_params(self, keyword: str) -> dict[str, str | int]:
        params: dict[str, str | int] = {
            "jobName": keyword,
            "limit": min(max(self.max_items_per_keyword, 1), 50),
            "offset": 0,
        }
        if self.work_models == ["remote"]:
            params["isRemoteWork"] = "true"
        return params

    def fetch(self) -> list[RawJob]:
        headers = {
            "Accept": "application/json",
            "User-Agent": "Mozilla/5.0 (compatible; JobPilot/0.1; +https://github.com/Zeus-Alvs/Scouter)",
        }
        collected: list[RawJob] = []
        seen_urls: set[str] = set()

        def _query(client: httpx.Client) -> None:
            for keyword in self.keywords:
                response = client.get(
                    GUPY_PORTAL_API_URL,
                    params=self._build_params(keyword),
                    headers=headers,
                )
                response.raise_for_status()
                payload = response.json()
                if isinstance(payload, dict):
                    for job in self.parse_response(payload):
                        norm_url = job.url.lower()
                        if norm_url not in seen_urls:
                            seen_urls.add(norm_url)
                            collected.append(job)

        if self._client is not None:
            _query(self._client)
        else:
            with httpx.Client(timeout=self.timeout_seconds, follow_redirects=True) as client:
                _query(client)

        return collected
