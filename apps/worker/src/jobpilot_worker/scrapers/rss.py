"""RSS 2.0 and Atom feed job scraper using defusedxml."""

from __future__ import annotations

import html
import re
from xml.etree.ElementTree import Element  # nosec B405 - type annotation only, parsed via defusedxml

import httpx
from defusedxml import ElementTree as DefusedET

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_WHITESPACE_RE = re.compile(r"\s+")


def _strip_html(raw: str) -> str:
    unescaped = html.unescape(raw)
    without_tags = _HTML_TAG_RE.sub(" ", unescaped)
    return _WHITESPACE_RE.sub(" ", without_tags).strip()


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].lower()


def _child_text(element: Element, names: tuple[str, ...]) -> str:
    for child in element:
        if _local_name(child.tag) in names and child.text:
            return child.text.strip()
    return ""


def _atom_link(element: Element) -> str:
    for child in element:
        if _local_name(child.tag) == "link":
            href = child.attrib.get("href", "").strip()
            if href:
                return href
            if child.text and child.text.strip():
                return child.text.strip()
    return ""


def _split_company_and_title(raw_title: str, fallback_company: str) -> tuple[str, str]:
    """Handle common RSS titles such as 'Company: Senior Engineer' or 'Role at Company'."""
    if ":" in raw_title:
        left, right = raw_title.split(":", 1)
        if 1 < len(left.strip()) <= 50 and len(right.strip()) >= 3:
            return left.strip(), right.strip()
    return fallback_company, raw_title.strip()


class RssFeedScraper(BaseScraper):
    """Fetches and parses RSS 2.0 or Atom job feeds safely."""

    def __init__(
        self,
        feed_url: str,
        *,
        name: str,
        max_items: int = 20,
        timeout_seconds: float = 15.0,
        client: httpx.Client | None = None,
    ) -> None:
        self.feed_url = feed_url
        self.name = name
        self.max_items = max_items
        self.timeout_seconds = timeout_seconds
        self._client = client

    def parse_xml(self, xml_content: str) -> list[RawJob]:
        """Parse RSS 2.0 or Atom XML text into normalized RawJob items."""
        root = DefusedET.fromstring(xml_content)
        entries: list[Element] = []

        for elem in root.iter():
            tag = _local_name(elem.tag)
            if tag in ("item", "entry"):
                entries.append(elem)

        jobs: list[RawJob] = []
        for entry in entries[: self.max_items]:
            raw_title = _child_text(entry, ("title",))
            link = _atom_link(entry) or _child_text(entry, ("link", "guid"))
            raw_desc = _child_text(entry, ("description", "summary", "content"))
            author = _child_text(entry, ("author", "creator", "company"))

            if not raw_title or not link:
                continue

            description = _strip_html(raw_desc) or raw_title
            company, title = (
                (author, raw_title)
                if author
                else _split_company_and_title(raw_title, fallback_company=self.name)
            )

            jobs.append(
                RawJob(
                    source=f"rss:{self.name}",
                    url=link,
                    company=company,
                    title=title,
                    description=description,
                    contact_email=extract_contact_email(description),
                    metadata={"feed_url": self.feed_url},
                )
            )
        return jobs

    def fetch(self) -> list[RawJob]:
        headers = {"User-Agent": "JobPilot-Worker/0.1"}
        if self._client is not None:
            response = self._client.get(self.feed_url, headers=headers)
            response.raise_for_status()
            xml_text = response.text
        else:
            with httpx.Client(timeout=self.timeout_seconds, follow_redirects=True) as client:
                response = client.get(self.feed_url, headers=headers)
                response.raise_for_status()
                xml_text = response.text

        return self.parse_xml(xml_text)
