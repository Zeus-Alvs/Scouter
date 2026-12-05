"""Deterministic pre-filter applied before AI curation to save tokens."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from jobpilot_worker.scrapers.base import RawJob


def _normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_like = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return ascii_like.lower().strip()


@dataclass(frozen=True)
class SearchPreferencesDTO:
    """In-memory snapshot of search_preferences used by scrapers and pre-filter."""

    target_roles: list[str] = field(default_factory=list)
    accepted_seniorities: list[str] = field(default_factory=lambda: ["intern", "junior", "mid"])
    work_models: list[str] = field(default_factory=lambda: ["remote", "hybrid"])
    accepted_cities: list[str] = field(default_factory=list)
    whitelist_stack: list[str] = field(default_factory=list)
    blacklist_terms: list[str] = field(default_factory=list)

    def to_api_dict(self) -> dict[str, list[str]]:
        return {
            "targetRoles": self.target_roles,
            "acceptedSeniorities": self.accepted_seniorities,
            "workModels": self.work_models,
            "acceptedCities": self.accepted_cities,
            "whitelistStack": self.whitelist_stack,
            "blacklistTerms": self.blacklist_terms,
        }


@dataclass(frozen=True)
class PreFilterDecision:
    """Result of deterministic pre-filtering for a single job posting."""

    allowed: bool
    reason: str | None = None


_SENIORITY_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("intern", re.compile(r"\b(estagi[oa]|estagio|intern|internship|trainee)\b")),
    ("junior", re.compile(r"\b(junior|jr\.?|entry[- ]level)\b")),
    ("mid", re.compile(r"\b(pleno|mid[- ]level|pl\.?)\b")),
    ("senior", re.compile(r"\b(senior|sr\.?|staff|principal|tech lead|specialist|especialista)\b")),
]

_WORK_MODEL_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("remote", re.compile(r"\b(remoto|remote|home office|100% remoto|anywhere)\b")),
    ("hybrid", re.compile(r"\b(hibrido|hybrid)\b")),
    ("onsite", re.compile(r"\b(presencial|on[- ]site|onsite)\b")),
]


def detect_seniorities(text: str) -> set[str]:
    norm = _normalize(text)
    return {key for key, pattern in _SENIORITY_PATTERNS if pattern.search(norm)}


def detect_work_models(text: str) -> set[str]:
    norm = _normalize(text)
    return {key for key, pattern in _WORK_MODEL_PATTERNS if pattern.search(norm)}


def evaluate_prefilter(job: RawJob, prefs: SearchPreferencesDTO) -> PreFilterDecision:
    """Apply deterministic blacklist, seniority, work model, and city checks before AI."""
    full_text = _normalize(f"{job.title}\n{job.company}\n{job.description}")
    title_norm = _normalize(job.title)

    # 1. Blacklist terms check
    for raw_term in prefs.blacklist_terms:
        term = _normalize(raw_term)
        if not term:
            continue
        if re.search(rf"(?<!\w){re.escape(term)}(?!\w)", full_text):
            return PreFilterDecision(allowed=False, reason=f"blacklist:{raw_term.strip()}")

    # 2. Seniority check (prioritize title signals; fallback to full text)
    if prefs.accepted_seniorities:
        accepted = {s.strip().lower() for s in prefs.accepted_seniorities if s.strip()}
        detected_in_title = detect_seniorities(title_norm)
        detected = detected_in_title or detect_seniorities(full_text)
        if detected and not (detected & accepted):
            return PreFilterDecision(
                allowed=False,
                reason=f"seniority:{','.join(sorted(detected))}",
            )

    # 3. Work model check
    if prefs.work_models:
        accepted_models = {m.strip().lower() for m in prefs.work_models if m.strip()}
        detected_models = detect_work_models(
            f"{job.title} {job.description} {job.metadata.get('location', '')}"
        )
        if detected_models and not (detected_models & accepted_models):
            return PreFilterDecision(
                allowed=False,
                reason=f"work_model:{','.join(sorted(detected_models))}",
            )

        # 4. City check when job is onsite/hybrid (not remote) and cities are restricted
        if (
            prefs.accepted_cities
            and detected_models
            and "remote" not in detected_models
            and job.metadata.get("location")
        ):
            loc_norm = _normalize(str(job.metadata["location"]))
            allowed_cities = [_normalize(c) for c in prefs.accepted_cities if c.strip()]
            if allowed_cities and not any(city in loc_norm for city in allowed_cities):
                return PreFilterDecision(allowed=False, reason=f"city:{job.metadata['location']}")

    return PreFilterDecision(allowed=True, reason=None)
