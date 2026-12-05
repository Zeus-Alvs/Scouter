"""Anti-block job ingestion via Gmail IMAP alerts (LinkedIn, Indeed, InfoJobs, Glassdoor)."""

from __future__ import annotations

import email
import imaplib
import logging
import re
from email.header import decode_header
from email.message import Message
from urllib.parse import parse_qs, urlparse

from bs4 import BeautifulSoup

from jobpilot_worker.scrapers.base import BaseScraper, RawJob, extract_contact_email

logger = logging.getLogger(__name__)


def _decode_mime_header(raw_value: str | None) -> str:
    if not raw_value:
        return ""
    parts: list[str] = []
    for chunk, charset in decode_header(raw_value):
        if isinstance(chunk, bytes):
            parts.append(chunk.decode(charset or "utf-8", errors="replace"))
        else:
            parts.append(chunk)
    return "".join(parts).strip()


def _extract_email_bodies(msg: Message) -> tuple[str, str]:
    html_parts: list[str] = []
    text_parts: list[str] = []

    if msg.is_multipart():
        for part in msg.walk():
            disposition = str(part.get("Content-Disposition") or "").lower()
            if "attachment" in disposition:
                continue
            ctype = part.get_content_type().lower()
            payload = part.get_payload(decode=True)
            if not isinstance(payload, bytes):
                continue
            charset = part.get_content_charset() or "utf-8"
            decoded = payload.decode(charset, errors="replace")
            if ctype == "text/html":
                html_parts.append(decoded)
            elif ctype == "text/plain":
                text_parts.append(decoded)
    else:
        payload = msg.get_payload(decode=True)
        if isinstance(payload, bytes):
            charset = msg.get_content_charset() or "utf-8"
            decoded = payload.decode(charset, errors="replace")
            if msg.get_content_type().lower() == "text/html":
                html_parts.append(decoded)
            else:
                text_parts.append(decoded)

    return "\n".join(html_parts), "\n".join(text_parts)


def _canonicalize_alert_url(url: str) -> str:
    """Strip volatile tracking query params from alert links for stable deduplication."""
    parsed = urlparse(url.strip())
    if "linkedin.com" in parsed.netloc.lower():
        match = re.search(r"/jobs/view/(\d+)", parsed.path)
        if match:
            return f"https://www.linkedin.com/jobs/view/{match.group(1)}/"
    if "indeed.com" in parsed.netloc.lower():
        qs = parse_qs(parsed.query)
        jk = qs.get("jk", [None])[0]
        if jk:
            return f"https://{parsed.netloc}/viewjob?jk={jk}"
    return (
        f"{parsed.scheme}://{parsed.netloc}{parsed.path}"
        if parsed.scheme and parsed.netloc
        else url
    )


def _detect_portal(sender: str, subject: str, html_body: str) -> str:
    combined = f"{sender} {subject} {html_body[:500]}".lower()
    if "linkedin" in combined:
        return "linkedin"
    if "indeed" in combined:
        return "indeed"
    if "infojobs" in combined:
        return "infojobs"
    if "glassdoor" in combined:
        return "glassdoor"
    return "email_alert"


def parse_linkedin_alert(html_body: str) -> list[RawJob]:
    """Extract job listings from LinkedIn job alert HTML emails."""
    soup = BeautifulSoup(html_body, "html.parser")
    jobs: list[RawJob] = []
    seen: set[str] = set()

    for anchor in soup.select(
        "a[href*='linkedin.com/comm/jobs/view'], a[href*='linkedin.com/jobs/view']"
    ):
        href = str(anchor.get("href") or "").strip()
        title = anchor.get_text(" ", strip=True)
        if not href or len(title) < 3:
            continue
        url = _canonicalize_alert_url(href)
        if url in seen:
            continue
        seen.add(url)

        container = anchor.find_parent(["td", "div", "tr"])
        context = container.get_text(" | ", strip=True) if container else title
        segments = [
            seg.strip() for seg in context.split("|") if seg.strip() and seg.strip() != title
        ]
        company = segments[0] if segments else "LinkedIn"
        location = segments[1] if len(segments) > 1 else ""

        jobs.append(
            RawJob(
                source="gmail_alerts:linkedin",
                url=url,
                company=company,
                title=title,
                description=context,
                contact_email=extract_contact_email(context),
                metadata={"portal": "linkedin", "location": location},
            )
        )
    return jobs


def parse_indeed_alert(html_body: str) -> list[RawJob]:
    """Extract job listings from Indeed job alert HTML emails."""
    soup = BeautifulSoup(html_body, "html.parser")
    jobs: list[RawJob] = []
    seen: set[str] = set()

    for anchor in soup.select(
        "a[href*='indeed.com/rc/clk'], a[href*='indeed.com/viewjob'], a[href*='indeed.com/pagead']"
    ):
        href = str(anchor.get("href") or "").strip()
        title = anchor.get_text(" ", strip=True)
        if not href or len(title) < 3:
            continue
        url = _canonicalize_alert_url(href)
        if url in seen:
            continue
        seen.add(url)

        container = anchor.find_parent(["td", "div", "tr"])
        context = container.get_text(" | ", strip=True) if container else title
        segments = [
            seg.strip() for seg in context.split("|") if seg.strip() and seg.strip() != title
        ]
        company = segments[0] if segments else "Indeed"
        location = segments[1] if len(segments) > 1 else ""

        jobs.append(
            RawJob(
                source="gmail_alerts:indeed",
                url=url,
                company=company,
                title=title,
                description=context,
                contact_email=extract_contact_email(context),
                metadata={"portal": "indeed", "location": location},
            )
        )
    return jobs


def parse_infojobs_alert(html_body: str) -> list[RawJob]:
    """Extract job listings from InfoJobs alert HTML emails."""
    soup = BeautifulSoup(html_body, "html.parser")
    jobs: list[RawJob] = []
    seen: set[str] = set()

    for anchor in soup.select(
        "a[href*='infojobs.com.br/vaga'], a[href*='infojobs.com.br/emprego']"
    ):
        href = str(anchor.get("href") or "").strip()
        title = anchor.get_text(" ", strip=True)
        if not href or len(title) < 3:
            continue
        url = _canonicalize_alert_url(href)
        if url in seen:
            continue
        seen.add(url)

        container = anchor.find_parent(["td", "div", "tr"])
        context = container.get_text(" | ", strip=True) if container else title
        segments = [
            seg.strip() for seg in context.split("|") if seg.strip() and seg.strip() != title
        ]
        company = segments[0] if segments else "InfoJobs"
        location = segments[1] if len(segments) > 1 else ""

        jobs.append(
            RawJob(
                source="gmail_alerts:infojobs",
                url=url,
                company=company,
                title=title,
                description=context,
                contact_email=extract_contact_email(context),
                metadata={"portal": "infojobs", "location": location},
            )
        )
    return jobs


def parse_glassdoor_alert(html_body: str) -> list[RawJob]:
    """Extract job listings from Glassdoor job alert HTML emails."""
    soup = BeautifulSoup(html_body, "html.parser")
    jobs: list[RawJob] = []
    seen: set[str] = set()

    for anchor in soup.select(
        "a[href*='glassdoor.com/partner/jobListing'], a[href*='glassdoor.com.br/Vaga']"
    ):
        href = str(anchor.get("href") or "").strip()
        title = anchor.get_text(" ", strip=True)
        if not href or len(title) < 3:
            continue
        url = _canonicalize_alert_url(href)
        if url in seen:
            continue
        seen.add(url)

        container = anchor.find_parent(["td", "div", "tr"])
        context = container.get_text(" | ", strip=True) if container else title
        segments = [
            seg.strip() for seg in context.split("|") if seg.strip() and seg.strip() != title
        ]
        company = segments[0] if segments else "Glassdoor"
        location = segments[1] if len(segments) > 1 else ""

        jobs.append(
            RawJob(
                source="gmail_alerts:glassdoor",
                url=url,
                company=company,
                title=title,
                description=context,
                contact_email=extract_contact_email(context),
                metadata={"portal": "glassdoor", "location": location},
            )
        )
    return jobs


def parse_alert_email(
    sender: str, subject: str, html_body: str, text_body: str = ""
) -> list[RawJob]:
    """Dispatch an alert email to its portal-specific parser."""
    portal = _detect_portal(sender, subject, html_body or text_body)
    if portal == "linkedin":
        return parse_linkedin_alert(html_body)
    if portal == "indeed":
        return parse_indeed_alert(html_body)
    if portal == "infojobs":
        return parse_infojobs_alert(html_body)
    if portal == "glassdoor":
        return parse_glassdoor_alert(html_body)
    return []


class GmailAlertsScraper(BaseScraper):
    """Reads unread job alert emails from a configured Gmail IMAP label and marks them as read."""

    def __init__(
        self,
        *,
        imap_user: str,
        imap_password: str,
        label: str = "JobPilot/Alertas",
        imap_host: str = "imap.gmail.com",
        mark_as_read: bool = True,
        max_emails: int = 30,
    ) -> None:
        self.name = "gmail_alerts"
        self.imap_user = imap_user.strip()
        self.imap_password = imap_password
        self.label = label.strip() or "JobPilot/Alertas"
        self.imap_host = imap_host
        self.mark_as_read = mark_as_read
        self.max_emails = max_emails

    def fetch(self) -> list[RawJob]:
        if not self.imap_user or not self.imap_password:
            logger.info("Gmail IMAP credentials not configured; skipping gmail_alerts.")
            return []

        collected: list[RawJob] = []
        with imaplib.IMAP4_SSL(self.imap_host) as mailbox:
            mailbox.login(self.imap_user, self.imap_password)
            status, _ = mailbox.select(f'"{self.label}"', readonly=not self.mark_as_read)
            if status != "OK":
                raise RuntimeError(f'Gmail label "{self.label}" not found or inaccessible.')

            search_status, data = mailbox.search(None, "UNSEEN")
            if search_status != "OK" or not data or not data[0]:
                return []

            msg_ids = data[0].split()[: self.max_emails]
            for msg_id in msg_ids:
                fetch_status, msg_data = mailbox.fetch(msg_id, "(RFC822)")
                if fetch_status != "OK" or not msg_data:
                    continue

                raw_bytes = None
                for part in msg_data:
                    if isinstance(part, tuple) and isinstance(part[1], bytes):
                        raw_bytes = part[1]
                        break
                if raw_bytes is None:
                    continue

                parsed_msg = email.message_from_bytes(raw_bytes)
                sender = _decode_mime_header(parsed_msg.get("From"))
                subject = _decode_mime_header(parsed_msg.get("Subject"))
                html_body, text_body = _extract_email_bodies(parsed_msg)

                extracted = parse_alert_email(sender, subject, html_body, text_body)
                collected.extend(extracted)

                if self.mark_as_read:
                    mailbox.store(msg_id, "+FLAGS", r"(\Seen)")

        return collected
