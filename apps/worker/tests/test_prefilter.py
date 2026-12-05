"""Unit tests for deterministic pre-filtering before AI curation."""

from __future__ import annotations

from jobpilot_worker.prefilter import SearchPreferencesDTO, evaluate_prefilter
from jobpilot_worker.scrapers.base import RawJob


def _make_job(
    *,
    title: str = "Desenvolvedor Full-Stack Júnior",
    description: str = "Vaga 100% remoto com TypeScript, Next.js e PostgreSQL.",
    location: str = "Remoto",
) -> RawJob:
    return RawJob(
        source="gupy",
        url="https://acme.gupy.io/jobs/1",
        company="Acme",
        title=title,
        description=description,
        metadata={"location": location},
    )


def test_prefilter_allows_matching_job() -> None:
    prefs = SearchPreferencesDTO(
        accepted_seniorities=["intern", "junior", "mid"],
        work_models=["remote", "hybrid"],
        blacklist_terms=["Cobol", "PHP"],
    )
    decision = evaluate_prefilter(_make_job(), prefs)
    assert decision.allowed is True
    assert decision.reason is None


def test_prefilter_blocks_blacklist_term() -> None:
    prefs = SearchPreferencesDTO(blacklist_terms=["PHP", "Banco de talentos"])
    job = _make_job(description="Desenvolvimento em PHP legado e MySQL.")
    decision = evaluate_prefilter(job, prefs)
    assert decision.allowed is False
    assert decision.reason == "blacklist:PHP"


def test_prefilter_blocks_disallowed_seniority() -> None:
    prefs = SearchPreferencesDTO(accepted_seniorities=["intern", "junior", "mid"])
    job = _make_job(title="Senior Staff Backend Engineer")
    decision = evaluate_prefilter(job, prefs)
    assert decision.allowed is False
    assert decision.reason is not None and decision.reason.startswith("seniority:")


def test_prefilter_blocks_disallowed_work_model() -> None:
    prefs = SearchPreferencesDTO(work_models=["remote"])
    job = _make_job(description="Atuação 100% presencial em escritório.", location="Curitiba, PR")
    decision = evaluate_prefilter(job, prefs)
    assert decision.allowed is False
    assert decision.reason == "work_model:onsite"


def test_prefilter_blocks_non_accepted_city_for_hybrid_or_onsite() -> None:
    prefs = SearchPreferencesDTO(
        work_models=["remote", "hybrid"],
        accepted_cities=["São Paulo", "Campinas"],
    )
    job = _make_job(description="Modelo híbrido 3x na semana.", location="Curitiba, PR")
    decision = evaluate_prefilter(job, prefs)
    assert decision.allowed is False
    assert decision.reason == "city:Curitiba, PR"
