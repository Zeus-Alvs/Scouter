"use client";

import { useEffect, useState } from "react";
import { Activity, CheckCircle2, ExternalLink, Filter, Loader2, Save, XCircle } from "lucide-react";
import { toast } from "sonner";

interface SettingsData {
  dailyEmailLimit: number;
  matchNotifyThreshold: number;
  profileName: string;
  profileHeadline: string;
  profileEmail: string;
  profileLocation: string;
  profileLinkedin: string;
  profileGithub: string;
}

type SeniorityKey = "intern" | "junior" | "mid" | "senior";
type WorkModelKey = "remote" | "hybrid" | "onsite";

interface SearchPreferencesData {
  targetRoles: string[];
  acceptedSeniorities: SeniorityKey[];
  workModels: WorkModelKey[];
  acceptedCities: string[];
  whitelistStack: string[];
  blacklistTerms: string[];
}

interface ScraperStatus {
  configured: boolean;
  status: string | null;
  conclusion: string | null;
  updatedAt: string | null;
  htmlUrl: string | null;
  error?: string;
}

interface ScraperRunRow {
  id: string;
  source: string;
  status: string;
  foundCount: number;
  filteredOutCount: number;
  sentToAiCount: number;
  persistedCount: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string;
}

const SENIORITY_OPTIONS: Array<{ key: SeniorityKey; label: string }> = [
  { key: "intern", label: "Estágio" },
  { key: "junior", label: "Júnior" },
  { key: "mid", label: "Pleno" },
  { key: "senior", label: "Sênior" },
];

const WORK_MODEL_OPTIONS: Array<{ key: WorkModelKey; label: string }> = [
  { key: "remote", label: "Remoto" },
  { key: "hybrid", label: "Híbrido" },
  { key: "onsite", label: "Presencial" },
];

function splitCommaList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState<SettingsData>({
    dailyEmailLimit: 15,
    matchNotifyThreshold: 75,
    profileName: "",
    profileHeadline: "",
    profileEmail: "",
    profileLocation: "",
    profileLinkedin: "",
    profileGithub: "",
  });

  const [targetRolesInput, setTargetRolesInput] = useState("");
  const [acceptedSeniorities, setAcceptedSeniorities] = useState<SeniorityKey[]>([
    "intern",
    "junior",
    "mid",
  ]);
  const [workModels, setWorkModels] = useState<WorkModelKey[]>(["remote", "hybrid"]);
  const [acceptedCitiesInput, setAcceptedCitiesInput] = useState("");
  const [whitelistInput, setWhitelistInput] = useState("");
  const [blacklistInput, setBlacklistInput] = useState("");

  const [scraperStatus, setScraperStatus] = useState<ScraperStatus | null>(null);
  const [recentRuns, setRecentRuns] = useState<ScraperRunRow[]>([]);

  useEffect(() => {
    fetch("/api/settings")
      .then((res) => res.json())
      .then(
        (data: {
          settings?: SettingsData;
          searchPreferences?: SearchPreferencesData;
          scraperStatus?: ScraperStatus;
          recentScraperRuns?: ScraperRunRow[];
        }) => {
          if (data.settings) setSettings(data.settings);
          if (data.searchPreferences) {
            setTargetRolesInput(data.searchPreferences.targetRoles.join(", "));
            setAcceptedSeniorities(data.searchPreferences.acceptedSeniorities);
            setWorkModels(data.searchPreferences.workModels);
            setAcceptedCitiesInput(data.searchPreferences.acceptedCities.join(", "));
            setWhitelistInput(data.searchPreferences.whitelistStack.join(", "));
            setBlacklistInput(data.searchPreferences.blacklistTerms.join(", "));
          }
          if (data.scraperStatus) setScraperStatus(data.scraperStatus);
          if (data.recentScraperRuns) setRecentRuns(data.recentScraperRuns);
        }
      )
      .catch(() => {
        toast.error("Erro ao carregar configurações.");
      })
      .finally(() => setLoading(false));
  }, []);

  function toggleSeniority(key: SeniorityKey) {
    setAcceptedSeniorities((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  }

  function toggleWorkModel(key: WorkModelKey) {
    setWorkModels((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    if (settings.dailyEmailLimit < 1 || settings.dailyEmailLimit > 100) {
      toast.error("Limite diário deve estar entre 1 e 100.");
      return;
    }
    if (settings.matchNotifyThreshold < 0 || settings.matchNotifyThreshold > 100) {
      toast.error("Nota mínima de alerta deve estar entre 0 e 100.");
      return;
    }

    const searchPreferences: SearchPreferencesData = {
      targetRoles: splitCommaList(targetRolesInput),
      acceptedSeniorities,
      workModels,
      acceptedCities: splitCommaList(acceptedCitiesInput),
      whitelistStack: splitCommaList(whitelistInput),
      blacklistTerms: splitCommaList(blacklistInput),
    };

    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings, searchPreferences }),
      });
      const data = (await res.json()) as { settings?: SettingsData; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Falha ao salvar configurações.");
      }
      if (data.settings) setSettings(data.settings);
      toast.success("Configurações e preferências de busca salvas.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Configurações</h1>
        <p className="mt-1 text-sm text-slate-600">
          Preferências de busca e pré-filtro determinístico, travas de disparo e observabilidade do
          scraper.
        </p>
      </div>

      {/* Settings & Search Preferences Form */}
      {loading ? (
        <div className="space-y-4">
          <div className="h-64 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-48 animate-pulse rounded-lg bg-slate-200" />
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {/* Section 1: Search Preferences & Pre-filter */}
          <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-sky-700" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Preferências de Busca e Pré-filtro (Economia de Tokens)
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="target-roles" className="block text-xs font-medium text-slate-700">
                  Cargos alvo (separados por vírgula)
                </label>
                <input
                  id="target-roles"
                  type="text"
                  value={targetRolesInput}
                  onChange={(e) => setTargetRolesInput(e.target.value)}
                  placeholder="Desenvolvedor Full-Stack, Backend Engineer, Frontend React"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div>
                <label
                  htmlFor="accepted-cities"
                  className="block text-xs font-medium text-slate-700"
                >
                  Cidades aceitas (para híbrido/presencial)
                </label>
                <input
                  id="accepted-cities"
                  type="text"
                  value={acceptedCitiesInput}
                  onChange={(e) => setAcceptedCitiesInput(e.target.value)}
                  placeholder="São Paulo, Campinas, Florianópolis"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <fieldset>
                <legend className="text-xs font-medium text-slate-700">Senioridade aceita</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SENIORITY_OPTIONS.map((opt) => {
                    const checked = acceptedSeniorities.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className={`inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                          checked
                            ? "border-sky-700 bg-sky-50 text-sky-900"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSeniority(opt.key)}
                          className="h-4 w-4 accent-sky-700"
                        />
                        {opt.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset>
                <legend className="text-xs font-medium text-slate-700">Modelo de trabalho</legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {WORK_MODEL_OPTIONS.map((opt) => {
                    const checked = workModels.includes(opt.key);
                    return (
                      <label
                        key={opt.key}
                        className={`inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                          checked
                            ? "border-sky-700 bg-sky-50 text-sky-900"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleWorkModel(opt.key)}
                          className="h-4 w-4 accent-sky-700"
                        />
                        {opt.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="whitelist-stack"
                  className="block text-xs font-medium text-slate-700"
                >
                  Stack prioritária — Whitelist (separada por vírgula)
                </label>
                <input
                  id="whitelist-stack"
                  type="text"
                  value={whitelistInput}
                  onChange={(e) => setWhitelistInput(e.target.value)}
                  placeholder="TypeScript, Next.js, Python, PostgreSQL, React"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div>
                <label
                  htmlFor="blacklist-terms"
                  className="block text-xs font-medium text-slate-700"
                >
                  Termos bloqueados — Blacklist (barra antes da IA)
                </label>
                <input
                  id="blacklist-terms"
                  type="text"
                  value={blacklistInput}
                  onChange={(e) => setBlacklistInput(e.target.value)}
                  placeholder="Cobol, Delphi, PHP legado, Banco de talentos"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Automation Guards & Profile */}
          <section className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Automação & Travas de Segurança
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="daily-limit" className="block text-xs font-medium text-slate-700">
                    Limite diário de envios de e-mail (1–100)
                  </label>
                  <input
                    id="daily-limit"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={settings.dailyEmailLimit}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, dailyEmailLimit: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="match-threshold"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Nota mínima de alerta no Telegram (0–100)
                  </label>
                  <input
                    id="match-threshold"
                    type="number"
                    min={0}
                    max={100}
                    required
                    value={settings.matchNotifyThreshold}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, matchNotifyThreshold: Number(e.target.value) }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Cabeçalho Padrão do Currículo PDF
              </h2>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700">
                    Nome completo
                  </label>
                  <input
                    id="prof-name"
                    type="text"
                    value={settings.profileName}
                    onChange={(e) => setSettings((s) => ({ ...s, profileName: e.target.value }))}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <label htmlFor="prof-email" className="block text-xs font-medium text-slate-700">
                    E-mail profissional
                  </label>
                  <input
                    id="prof-email"
                    type="email"
                    value={settings.profileEmail}
                    onChange={(e) => setSettings((s) => ({ ...s, profileEmail: e.target.value }))}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prof-headline"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Headline / Cargo alvo
                  </label>
                  <input
                    id="prof-headline"
                    type="text"
                    value={settings.profileHeadline}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, profileHeadline: e.target.value }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prof-location"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Localização
                  </label>
                  <input
                    id="prof-location"
                    type="text"
                    value={settings.profileLocation}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, profileLocation: e.target.value }))
                    }
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="prof-linkedin"
                    className="block text-xs font-medium text-slate-700"
                  >
                    URL do LinkedIn
                  </label>
                  <input
                    id="prof-linkedin"
                    type="url"
                    value={settings.profileLinkedin}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, profileLinkedin: e.target.value }))
                    }
                    placeholder="https://linkedin.com/in/seu-perfil"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>

                <div>
                  <label htmlFor="prof-github" className="block text-xs font-medium text-slate-700">
                    URL do GitHub
                  </label>
                  <input
                    id="prof-github"
                    type="url"
                    value={settings.profileGithub}
                    onChange={(e) => setSettings((s) => ({ ...s, profileGithub: e.target.value }))}
                    placeholder="https://github.com/seu-usuario"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md bg-sky-700 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                Salvar Configurações
              </button>
            </div>
          </section>
        </form>
      )}

      {/* GitHub Actions Workflow Status */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-sky-700" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Última Execução no GitHub Actions (scraper-cron.yml)
            </h2>
          </div>

          {scraperStatus?.htmlUrl ? (
            <a
              href={scraperStatus.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline"
            >
              Ver log no GitHub
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : null}
        </div>

        {loading ? (
          <div className="mt-3 h-10 animate-pulse rounded bg-slate-100" />
        ) : !scraperStatus?.configured ? (
          <p className="mt-3 text-sm text-slate-600">
            Defina{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">GITHUB_REPOSITORY</code>{" "}
            (ex: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">owner/repo</code>) no
            ambiente para acompanhar o workflow agendado.
          </p>
        ) : scraperStatus.error ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-red-700">
            <XCircle className="h-4 w-4" aria-hidden="true" />
            {scraperStatus.error}
          </p>
        ) : !scraperStatus.status ? (
          <p className="mt-3 text-sm text-slate-600">
            Nenhuma execução registrada ainda para <code className="text-xs">scraper-cron.yml</code>
            .
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-slate-700">
            <span className="inline-flex items-center gap-1.5 font-medium">
              {scraperStatus.conclusion === "success" ? (
                <CheckCircle2 className="h-4 w-4 text-green-700" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-amber-700" aria-hidden="true" />
              )}
              Status: {scraperStatus.status} ({scraperStatus.conclusion ?? "em andamento"})
            </span>
            {scraperStatus.updatedAt ? (
              <span className="text-xs text-slate-500">
                Atualizado em {new Date(scraperStatus.updatedAt).toLocaleString("pt-BR")}
              </span>
            ) : null}
          </div>
        )}
      </section>

      {/* Observability Table: scraper_runs */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Observabilidade de Captação (scraper_runs)
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          Registro por fonte: vagas encontradas, barradas no pré-filtro determinístico, enviadas à
          IA e erros isolados.
        </p>

        {loading ? (
          <div className="mt-4 h-32 animate-pulse rounded bg-slate-100" />
        ) : recentRuns.length === 0 ? (
          <div className="mt-4 rounded-md border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">
            Nenhuma execução registrada em <code className="text-xs">scraper_runs</code> ainda.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3 font-semibold">Fonte</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 text-right font-semibold">Encontradas</th>
                  <th className="py-2 pr-3 text-right font-semibold">Pré-filtro</th>
                  <th className="py-2 pr-3 text-right font-semibold">Enviadas à IA</th>
                  <th className="py-2 pr-3 font-semibold">Erro</th>
                  <th className="py-2 text-right font-semibold">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentRuns.map((run) => (
                  <tr key={run.id} className="text-slate-800">
                    <td className="py-2.5 pr-3 font-mono font-medium">{run.source}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 font-medium ${
                          run.status === "success"
                            ? "bg-green-50 text-green-800"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      {run.foundCount}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-amber-800">
                      {run.filteredOutCount}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-sky-800">
                      {run.sentToAiCount}
                    </td>
                    <td className="max-w-[200px] truncate py-2.5 pr-3 text-red-700">
                      {run.errorMessage ?? "—"}
                    </td>
                    <td className="py-2.5 text-right text-slate-500">
                      {new Date(run.finishedAt).toLocaleString("pt-BR")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
