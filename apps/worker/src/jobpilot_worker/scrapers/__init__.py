"""Job scrapers package."""

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email
from jobpilot_worker.scrapers.github_issues import GitHubIssuesScraper
from jobpilot_worker.scrapers.rss import RssFeedScraper

__all__ = [
    "BaseScraper",
    "GitHubIssuesScraper",
    "RawJob",
    "RssFeedScraper",
    "extract_contact_email",
]
