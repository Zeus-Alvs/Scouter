"""Job scrapers package."""

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email
from jobpilot_worker.scrapers.github_scraper import GitHubIssuesScraper
from jobpilot_worker.scrapers.gmail_alerts_scraper import GmailAlertsScraper
from jobpilot_worker.scrapers.gupy_scraper import GupyScraper
from jobpilot_worker.scrapers.rss import RssFeedScraper
from jobpilot_worker.scrapers.tech_boards_scraper import (
    ProgramathorScraper,
    RemotarScraper,
    RemoteOkScraper,
)
from jobpilot_worker.scrapers.vagascom_scraper import VagasComScraper

__all__ = [
    "BaseScraper",
    "GitHubIssuesScraper",
    "GmailAlertsScraper",
    "GupyScraper",
    "ProgramathorScraper",
    "RawJob",
    "RemotarScraper",
    "RemoteOkScraper",
    "RssFeedScraper",
    "VagasComScraper",
    "extract_contact_email",
]
