"""Backwards-compatible re-export for github_scraper."""

from jobpilot_worker.scrapers.github_scraper import (
    DEFAULT_BR_GITHUB_REPOS,
    GitHubIssuesScraper,
    parse_company_from_issue_title,
)

__all__ = [
    "DEFAULT_BR_GITHUB_REPOS",
    "GitHubIssuesScraper",
    "parse_company_from_issue_title",
]
