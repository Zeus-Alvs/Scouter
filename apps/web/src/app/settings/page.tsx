"use client";

import { useEffect, useState } from "react";
import { Activity, CheckCircle2, ExternalLink, Loader2, Save, XCircle } from "lucide-react";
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

interface ScraperStatus {
  configured: boolean;
  status: string | null;
  conclusion: string | null;
  updatedAt: string | null;
  htmlUrl: string | null;
  error?: string;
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
  const [scraperStatus, setScraperStatus] = useState<ScraperStatus | null>(null);

  useEffect(() => {
    fetch("/api/settings")
      .then((res) => res.json())
      .then((data: { settings?: SettingsData; scraperStatus?: ScraperStatus }) => {
        if (data.settings) setSettings(data.settings);
        if (data.scraperStatus) setScraperStatus(data.scraperStatus);
      })
      .catch(() => {
        toast.error("Erro ao carregar configurações.");
      })
      .finally(() => setLoading(false));
  }, []);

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

    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = (await res.json()) as { settings?: SettingsData; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Falha ao salvar configurações.");
      }
      if (data.settings) setSettings(data.settings);
      toast.success("Configurações salvas.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Configurações</h1>
        <p className="mt-1 text-sm text-slate-600">
          Travas de disparo, alertas no Telegram, perfil padrão do PDF e status do scraper.
        </p>
      </div>

      {/* GitHub Actions Scraper Status */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-sky-700" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Última Execução do Scraper (GitHub Actions — scraper-cron.yml)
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
          <div className="mt-3 h-12 animate-pulse rounded bg-slate-100" />
        ) : !scraperStatus?.configured ? (
          <p className="mt-3 text-sm text-slate-600">
            Defina a variável{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">GITHUB_REPOSITORY</code>{" "}
            (ex: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">owner/repo</code>) no
            ambiente para consultar o status ao vivo do workflow agendado.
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

      {/* Settings Form */}
      {loading ? (
        <div className="h-80 animate-pulse rounded-lg bg-slate-200" />
      ) : (
        <form
          onSubmit={handleSave}
          className="space-y-6 rounded-lg border border-slate-200 bg-white p-5"
        >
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
                <label htmlFor="prof-headline" className="block text-xs font-medium text-slate-700">
                  Headline / Cargo alvo
                </label>
                <input
                  id="prof-headline"
                  type="text"
                  value={settings.profileHeadline}
                  onChange={(e) => setSettings((s) => ({ ...s, profileHeadline: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div>
                <label htmlFor="prof-location" className="block text-xs font-medium text-slate-700">
                  Localização
                </label>
                <input
                  id="prof-location"
                  type="text"
                  value={settings.profileLocation}
                  onChange={(e) => setSettings((s) => ({ ...s, profileLocation: e.target.value }))}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div>
                <label htmlFor="prof-linkedin" className="block text-xs font-medium text-slate-700">
                  URL do LinkedIn
                </label>
                <input
                  id="prof-linkedin"
                  type="url"
                  value={settings.profileLinkedin}
                  onChange={(e) => setSettings((s) => ({ ...s, profileLinkedin: e.target.value }))}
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
        </form>
      )}
    </div>
  );
}
