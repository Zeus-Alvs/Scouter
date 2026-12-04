"""Base scraper interface, normalized job DTO, and deduplication hash."""

from __future__ import annotations

import hashlib
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

_EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
_IGNORED_EMAIL_DOMAINS = {"example.com", "example.org", "noreply.github.com"}


def extract_contact_email(text: str) -> str | None:
    """Extract the first plausible contact email from job text, ignoring noreply/example."""
    for match in _EMAIL_RE.finditer(text):
        candidate = match.group(0).strip().lower()
        local_part, _, domain = candidate.partition("@")
        if "noreply" in local_part or "no-reply" in local_part:
            continue
        if domain in _IGNORED_EMAIL_DOMAINS:
            continue
        return candidate
    return None


def compute_job_hash(url: str, company: str, title: str) -> str:
    """Compute a deterministic SHA-256 hash for URL + normalized identity deduplication."""
    normalized = f"{url.strip().lower()}|{company.strip().lower()}|{title.strip().lower()}"
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class RawJob:
    """Normalized job posting returned by any scraper connector."""

    source: str
    url: str
    company: str
    title: str
    description: str
    contact_email: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def content_hash(self) -> str:
        return compute_job_hash(self.url, self.company, self.title)


class BaseScraper(ABC):
    """Abstract base class for all JobPilot job source connectors."""

    name: str

    @abstractmethod
    def fetch(self) -> list[RawJob]:
        """Fetch and normalize job postings from this source."""
