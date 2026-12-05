"""Lightweight Vagas.com.br HTML scraper using httpx + BeautifulSoup."""

from __future__ import annotations

import re
import time
import unicodedata
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email

VAGAS_BASE_URL = "https://www.vagas.com.br"


def _slugify_query(keyword: str) -> str:
    decomposed = unicodedata.normalize("NFKD", keyword)
    ascii_only = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_only.lower()).strip("-")
    return slug or "desenvolvedor"


class VagasComScraper(BaseScraper):
    """Scrapes public Vagas.com.br search result pages with realistic headers and polite delay."""

    def __init__(
        self,
        *,
        keywords: list[str] | None = None,
        max_pages: int = 2,
        delay_seconds: float = 1.5,
        timeout_seconds: float = 15.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.name = "vagascom"
        self.keywords = [k.strip() for k in (keywords or ["desenvolvedor"]) if k.strip()][:3]
        self.max_pages = max(1, min(max_pages, 5))
        self.delay_seconds = max(0.0, delay_seconds)
        self.timeout_seconds = timeout_seconds
        self._client = client

    def parse_html(self, html_content: str) -> list[RawJob]:
        """Extract job cards from a Vagas.com.br listing HTML page."""
        soup = BeautifulSoup(html_content, "html.parser")
        cards = soup.select("li.vaga, article.vaga")
        jobs: list[RawJob] = []

        for card in cards:
            link_el = card.select_one("a.link-detalhes-vaga, h2 a[href]")
            if link_el is None:
                continue

            href = str(link_el.get("href") or "").strip()
            title = link_el.get_text(" ", strip=True)
            if not href or not title:
                continue

            full_url = urljoin(VAGAS_BASE_URL, href)
            company_el = card.select_one(".emprVaga, .empresa")
            company = company_el.get_text(" ", strip=True) if company_el else "Vagas.com.br"

            location_el = card.select_one(".vaga-local, .localidade")
            location = location_el.get_text(" ", strip=True) if location_el else ""

            desc_el = card.select_one(".detalhes p, .descricao")
            snippet = desc_el.get_text(" ", strip=True) if desc_el else title

            description = f"{snippet} | Local: {location}".strip(" |") if location else snippet
            jobs.append(
                RawJob(
                    source=self.name,
                    url=full_url,
                    company=company,
                    title=title,
                    description=description,
                    contact_email=extract_contact_email(description),
                    metadata={"location": location},
                )
            )

        return jobs

    def fetch(self) -> list[RawJob]:
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
        }
        collected: list[RawJob] = []
        seen_urls: set[str] = set()

        def _scrape(client: httpx.Client) -> None:
            request_count = 0
            for keyword in self.keywords:
                slug = _slugify_query(keyword)
                for page in range(1, self.max_pages + 1):
                    if request_count > 0 and self.delay_seconds > 0:
                        time.sleep(self.delay_seconds)
                    request_count += 1

                    url = f"{VAGAS_BASE_URL}/vagas-de-{slug}"
                    params = {"pagina": page} if page > 1 else None
                    response = client.get(url, params=params, headers=headers)
                    if response.status_code == 404:
                        break
                    response.raise_for_status()

                    page_jobs = self.parse_html(response.text)
                    if not page_jobs:
                        break

                    for job in page_jobs:
                        norm = job.url.lower()
                        if norm not in seen_urls:
                            seen_urls.add(norm)
                            collected.append(job)

        if self._client is not None:
            _scrape(self._client)
        else:
            with httpx.Client(timeout=self.timeout_seconds, follow_redirects=True) as client:
                _scrape(client)

        return collected
