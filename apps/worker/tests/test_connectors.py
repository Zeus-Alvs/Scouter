"""Unit tests for BR direct scrapers, Gmail alerts parsers, and error isolation."""

from __future__ import annotations

from datetime import UTC, datetime

from jobpilot_worker.pipeline import run_scrapers_isolated
from jobpilot_worker.prefilter import SearchPreferencesDTO
from jobpilot_worker.scrapers import (
    BaseScraper,
    GitHubIssuesScraper,
    GupyScraper,
    ProgramathorScraper,
    RawJob,
    RemotarScraper,
    RemoteOkScraper,
    VagasComScraper,
)
from jobpilot_worker.scrapers.gmail_alerts_scraper import parse_alert_email


def test_gupy_scraper_parses_portal_api_payload() -> None:
    scraper = GupyScraper(keywords=["python"], work_models=["remote"])
    payload = {
        "data": [
            {
                "id": 999,
                "name": "Desenvolvedor Python Pleno",
                "careerPageName": "Nubank",
                "jobUrl": "https://nubank.gupy.io/jobs/999",
                "description": "API Python + Postgres. Contato: jobs@nubank.com.br",
                "isRemoteWork": True,
                "workplaceType": "remote",
                "city": "",
                "state": "",
                "publishedDate": "2026-12-03T10:00:00Z",
            }
        ]
    }
    jobs = scraper.parse_response(payload)
    assert len(jobs) == 1
    assert jobs[0].company == "Nubank"
    assert jobs[0].contact_email == "jobs@nubank.com.br"
    assert jobs[0].metadata["location"] == "Remoto"


def test_vagascom_scraper_parses_html_cards() -> None:
    html = """
    <ul>
      <li class="vaga">
        <a class="link-detalhes-vaga" href="/vagas/v12345/dev-fullstack">Dev Full-Stack Jr</a>
        <span class="emprVaga">Totvs</span>
        <span class="vaga-local">São Paulo / SP</span>
        <div class="detalhes"><p>React, Node.js e SQL.</p></div>
      </li>
    </ul>
    """
    jobs = VagasComScraper().parse_html(html)
    assert len(jobs) == 1
    assert jobs[0].url == "https://www.vagas.com.br/vagas/v12345/dev-fullstack"
    assert jobs[0].company == "Totvs"
    assert jobs[0].metadata["location"] == "São Paulo / SP"


def test_github_scraper_filters_issues_older_than_7_days() -> None:
    scraper = GitHubIssuesScraper("backend-br/vagas", days_back=7)
    fixed_now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    items = [
        {
            "number": 1,
            "html_url": "https://github.com/backend-br/vagas/issues/1",
            "title": "[Remoto] Dev Python na Acme",
            "body": "Envie para rh@acme.io",
            "created_at": "2026-12-02T10:00:00Z",
        },
        {
            "number": 2,
            "html_url": "https://github.com/backend-br/vagas/issues/2",
            "title": "[Remoto] Vaga Antiga na OldCorp",
            "body": "Antiga",
            "created_at": "2026-11-10T10:00:00Z",
        },
    ]
    jobs = scraper.parse_issues(items, now=fixed_now)
    assert len(jobs) == 1
    assert jobs[0].metadata["issue_number"] == 1


def test_tech_boards_parsers() -> None:
    p_html = """
    <div class="cell-list">
      <a href="/jobs/42"><h3>Backend TypeScript Pleno</h3></a>
      <div class="cell-list-content-icon"><span>Stone</span><span>Remoto</span></div>
      <span class="tag-list">TypeScript</span>
    </div>
    """
    assert len(ProgramathorScraper().parse_html(p_html)) == 1

    remotar_payload = {
        "data": [
            {
                "id": "abc",
                "title": "Engenheiro Full-Stack",
                "company": {"name": "Conta Simples"},
                "description": "<p>Next.js + Postgres</p>",
            }
        ]
    }
    r_jobs = RemotarScraper().parse_json(remotar_payload)
    assert len(r_jobs) == 1 and r_jobs[0].company == "Conta Simples"

    remoteok_payload = [
        {"legal": "notice"},
        {
            "position": "Python Engineer",
            "company": "Linear",
            "url": "https://remoteok.com/remote-jobs/1",
            "description": "<p>Python 3.12</p>",
            "tags": ["python"],
        },
    ]
    rok_jobs = RemoteOkScraper().parse_json(remoteok_payload)
    assert len(rok_jobs) == 1 and rok_jobs[0].company == "Linear"


def test_gmail_alerts_parsers_extract_linkedin_indeed_infojobs() -> None:
    li_html = """
    <table><tr><td>
      <a href="https://www.linkedin.com/comm/jobs/view/4123456789/?trackingId=xyz">
        Backend Engineer Jr
      </a>
      <div>Mercado Livre</div><div>Remoto</div>
    </td></tr></table>
    """
    li_jobs = parse_alert_email("jobalerts-noreply@linkedin.com", "Novas vagas", li_html)
    assert len(li_jobs) == 1
    assert li_jobs[0].url == "https://www.linkedin.com/jobs/view/4123456789/"
    assert li_jobs[0].source == "gmail_alerts:linkedin"

    indeed_html = """
    <div>
      <a href="https://br.indeed.com/rc/clk?jk=abc123&from=ja">Desenvolvedor Node.js</a>
      <span>Inter</span><span>Belo Horizonte, MG</span>
    </div>
    """
    in_jobs = parse_alert_email("alert@indeed.com", "Alerta de vagas", indeed_html)
    assert len(in_jobs) == 1
    assert in_jobs[0].url == "https://br.indeed.com/viewjob?jk=abc123"

    ij_html = """
    <div>
      <a href="https://www.infojobs.com.br/vaga-de-dev-react__98765.aspx?utm=1">Dev React Pleno</a>
      <span>Locaweb</span><span>São Paulo</span>
    </div>
    """
    ij_jobs = parse_alert_email("alertas@infojobs.com.br", "Vagas para você", ij_html)
    assert len(ij_jobs) == 1
    assert ij_jobs[0].source == "gmail_alerts:infojobs"


def test_run_scrapers_isolated_continues_when_one_source_fails() -> None:
    class FailingScraper(BaseScraper):
        name = "broken_portal"

        def fetch(self) -> list[RawJob]:
            raise RuntimeError("HTTP 503 Service Unavailable")

    class HealthyScraper(BaseScraper):
        name = "healthy_portal"

        def fetch(self) -> list[RawJob]:
            return [
                RawJob(
                    source="healthy_portal",
                    url="https://healthy.dev/1",
                    company="Healthy",
                    title="Full-Stack Dev",
                    description="TypeScript + SQL",
                )
            ]

    succeeded, failed = run_scrapers_isolated(
        [FailingScraper(), HealthyScraper()],
        preferences=SearchPreferencesDTO(),
    )
    assert len(failed) == 1
    assert failed[0].source == "broken_portal"
    assert failed[0].status == "error"
    assert "503" in (failed[0].error_message or "")
    assert len(succeeded) == 1
    assert succeeded[0][0] == "healthy_portal"
