"""Telegram Bot API notification helper for high-match jobs."""

from __future__ import annotations

import logging
from typing import Any

import httpx

logger = logging.getLogger(__name__)


def build_job_notification_payload(
    *,
    chat_id: str,
    job_id: str,
    company: str,
    title: str,
    match_score: int,
    contact_email: str | None,
    strengths: list[str],
    app_base_url: str,
) -> dict[str, Any]:
    """Build Telegram sendMessage payload with inline human-in-the-loop buttons."""
    top_strengths = "\n".join(f"- {item}" for item in strengths[:3]) if strengths else "- Match ATS"
    email_line = f"Contato: {contact_email}" if contact_email else "Candidatura: ATS externo"
    text = (
        f"Nova vaga qualificada ({match_score}/100)\n"
        f"{title} — {company}\n"
        f"{email_line}\n\n"
        f"Pontos fortes:\n{top_strengths}"
    )

    base = app_base_url.rstrip("/")
    buttons: list[list[dict[str, str]]] = []
    if contact_email:
        buttons.append(
            [
                {
                    "text": "Aprovar e Enviar E-mail",
                    "callback_data": f"approve:{job_id}",
                }
            ]
        )
    buttons.append(
        [
            {"text": "Ver/Editar no Site", "url": f"{base}/jobs/{job_id}"},
            {"text": "Descartar", "callback_data": f"discard:{job_id}"},
        ]
    )

    return {
        "chat_id": chat_id,
        "text": text,
        "reply_markup": {"inline_keyboard": buttons},
    }


def notify_telegram_high_match(
    *,
    bot_token: str,
    chat_id: str,
    job_id: str,
    company: str,
    title: str,
    match_score: int,
    contact_email: str | None,
    strengths: list[str],
    app_base_url: str,
    client: httpx.Client | None = None,
) -> bool:
    """Send a high-match job alert to the authorized owner chat_id."""
    if not bot_token or not chat_id:
        logger.warning("Telegram credentials missing; skipping notification for job %s.", job_id)
        return False

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
    payload = build_job_notification_payload(
        chat_id=chat_id,
        job_id=job_id,
        company=company,
        title=title,
        match_score=match_score,
        contact_email=contact_email,
        strengths=strengths,
        app_base_url=app_base_url,
    )

    if client is not None:
        response = client.post(url, json=payload)
        response.raise_for_status()
        return True

    with httpx.Client(timeout=15.0) as http_client:
        response = http_client.post(url, json=payload)
        response.raise_for_status()
        return True
