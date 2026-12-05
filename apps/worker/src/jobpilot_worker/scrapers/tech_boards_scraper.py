"""Lightweight connectors for Programathor, Remotar, and RemoteOK."""

from __future__ import annotations

import html
import re
from typing import Any
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email

_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"\s+")


def _clean_html_text(raw: str) -> str:
    return _WS_RE.sub(" ", _TAG_RE.sub(" ", html.unescape(raw))).strip()


class ProgramathorScraper(BaseScraper):
    """Lightweight HTML scraper for Programathor tech jobs."""

    BASE_URL = "https://programathor.com.br"

    def __init__(
        self,
        *,
        max_items: int = 20,
        timeout_seconds: float = 15.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.name = "programathor"
        self.max_items = max_items
        self.timeout_seconds = timeout_seconds
        self._client = client

    def parse_html(self, html_content: str) -> list[RawJob]:
        soup = BeautifulSoup(html_content, "html.parser")
        cards = soup.select(".cell-list, .cell-list-content")
        jobs: list[RawJob] = []

        for card in cards[: self.max_items]:
            link_el = card.select_one("a[href*='/jobs/']")
            title_el = card.select_one("h3, h2")
            if link_el is None or title_el is None:
                continue

            href = str(link_el.get("href") or "").strip()
            title = title_el.get_text(" ", strip=True)
            if not href or not title:
                continue

            full_url = urljoin(self.BASE_URL, href)
            meta_spans = [
                s.get_text(" ", strip=True) for s in card.select(".cell-list-content-icon span")
            ]
            company = meta_spans[0] if meta_spans else "Programathor"
            location = meta_spans[1] if len(meta_spans) > 1 else ""
            tags = [t.get_text(" ", strip=True) for t in card.select(".tag-list, .tag")]
            description = f"{title} | {' '.join(meta_spans)} | Stack: {', '.join(tags)}".strip(" |")

            jobs.append(
                RawJob(
                    source=self.name,
                    url=full_url,
                    company=company,
                    title=title,
                    description=description,
                    contact_email=extract_contact_email(description),
                    metadata={"location": location, "tags": tags},
                )
            )
        return jobs

    def fetch(self) -> list[RawJob]:
        headers = {
            "User-Agent": "Mozilla/5.0 (compatible; JobPilot/0.1)",
            "Accept-Language": "pt-BR,pt;q=0.9",
        }
        url = f"{self.BASE_URL}/jobs"
        if self._client is not None:
            response = self._client.get(url, headers=headers)
            response.raise_for_status()
            return self.parse_html(response.text)

        with httpx.Client(timeout=self.timeout_seconds, follow_redirects=True) as client:
            response = client.get(url, headers=headers)
            response.raise_for_status()
            return self.parse_html(response.text)


class RemotarScraper(BaseScraper):
    """Lightweight JSON API scraper for Remotar (BR remote tech jobs)."""

    API_URL = "https://api.remotar.com.br/jobs"

    def __init__(
        self,
        *,
        max_items: int = 20,
        timeout_seconds: float = 15.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.name = "remotar"
        self.max_items = max_items
        self.timeout_seconds = timeout_seconds
        self._client = client

    def parse_json(self, payload: Any) -> list[RawJob]:
        items = payload.get("data", []) if isinstance(payload, dict) else payload
        if not isinstance(items, list):
            return []

        jobs: list[RawJob] = []
        for item in items[: self.max_items]:
            if not isinstance(item, dict):
                continue
            title = str(item.get("title") or "").strip()
            url = str(item.get("externalLink") or item.get("url") or "").strip()
            if not url and item.get("id"):
                url = f"https://remotar.com.br/job/{item['id']}"
            if not title or not url:
                continue

            company_obj = item.get("company")
            company = (
                str(company_obj.get("name") or "Remotar").strip()
                if isinstance(company_obj, dict)
                else str(company_obj or "Remotar").strip()
            )
            raw_desc = str(item.get("description") or title)
            description = f"[Remoto] {_clean_html_text(raw_desc)}"

            jobs.append(
                RawJob(
                    source=self.name,
                    url=url,
                    company=company,
                    title=title,
                    description=description,
                    contact_email=extract_contact_email(description),
                    metadata={"location": "Remoto"},
                )
            )
        return jobs

    def fetch(self) -> list[RawJob]:
        headers = {"Accept": "application/json", "User-Agent": "JobPilot-Worker/0.1"}
        params = {"size": self.max_items}
        if self._client is not None:
            response = self._client.get(self.API_URL, params=params, headers=headers)
            response.raise_for_status()
            return self.parse_json(response.json())

        with httpx.Client(timeout=self.timeout_seconds, follow_redirects=True) as client:
            response = client.get(self.API_URL, params=params, headers=headers)
            response.raise_for_status()
            return self.parse_json(response.json())


class RemoteOkScraper(BaseScraper):
    """Official public JSON API scraper for RemoteOK."""

    API_URL = "https://remoteok.com/api"

    def __init__(
        self,
        *,
        max_items: int = 20,
        timeout_seconds: float = 15.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.name = "remoteok"
        self.max_items = max_items
        self.timeout_seconds = timeout_seconds
        self._client = client

    def parse_json(self, payload: Any) -> list[RawJob]:
        if not isinstance(payload, list):
            return []

        jobs: list[RawJob] = []
        for item in payload:
            if len(jobs) >= self.max_items:
                break
            if not isinstance(item, dict) or not item.get("position"):
                continue

            title = str(item.get("position") or "").strip()
            company = str(item.get("company") or "RemoteOK").strip()
            url = str(item.get("url") or item.get("apply_url") or "").strip()
            if not title or not url:
                continue

            raw_desc = str(item.get("description") or title)
            tags = [str(t) for t in item.get("tags", []) if t]
            description = f"[Remote] {_clean_html_text(raw_desc)}"

            jobs.append(
                RawJob(
                    source=self.name,
                    url=url,
                    company=company,
                    title=title,
                    description=description,
                    contact_email=extract_contact_email(description),
                    metadata={"location": str(item.get("location") or "Remote"), "tags": tags},
                )
            )
        return jobs

    def fetch(self) -> list[RawJob]:
        headers = {"Accept": "application/json", "User-Agent": "JobPilot-Worker/0.1"}
        if self._client is not None:
            response = self._client.get(self.API_URL, headers=headers)
            response.raise_for_status()
            return self.parse_json(response.json())

        with httpx.Client(timeout=self.timeout_seconds, follow_redirects=True) as client:
            response = client.get(self.API_URL, headers=headers)
            response.raise_for_status()
            return self.parse_json(response.json())
