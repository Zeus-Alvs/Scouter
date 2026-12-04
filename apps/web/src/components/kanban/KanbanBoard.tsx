"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Mail, Plus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { JobDetailDrawer } from "@/components/kanban/JobDetailDrawer";
import type { JobRecord, JobStatus, ResumeModuleRecord } from "@/components/kanban/types";

interface KanbanColumn {
  key: string;
  label: string;
  statuses: JobStatus[];
}

const COLUMNS: KanbanColumn[] = [
  { key: "pending", label: "Pendentes", statuses: ["pending"] },
  { key: "approved_sent", label: "Aprovadas / Enviadas", statuses: ["approved", "sent"] },
  { key: "interview", label: "Entrevista", statuses: ["interview"] },
  { key: "discarded", label: "Descartadas", statuses: ["rejected", "discarded"] },
];

function scoreBadgeClass(score: number | null): string {
  if (score === null) return "bg-slate-100 text-slate-600";
  if (score >= 75) return "bg-green-50 text-green-800 border border-green-200";
  if (score >= 50) return "bg-amber-50 text-amber-800 border border-amber-200";
  return "bg-red-50 text-red-700 border border-red-200";
}

export function KanbanBoard() {
  const searchParams = useSearchParams();
  const deepLinkedJobId = searchParams.get("job");

  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [modules, setModules] = useState<ResumeModuleRecord[]>([]);
  const [profile, setProfile] = useState({
    fullName: "",
    email: "",
    headline: "",
    location: "",
    linkedinUrl: "",
    githubUrl: "",
  });
  const [loading, setLoading] = useState(true);
  const [selectedJob, setSelectedJob] = useState<JobRecord | null>(null);

  // Manual Job Modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualInput, setManualInput] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualCompany, setManualCompany] = useState("");
  const [submittingManual, setSubmittingManual] = useState(false);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    try {
      const [jobsRes, modsRes, settingsRes] = await Promise.all([
        fetch("/api/jobs"),
        fetch("/api/modules"),
        fetch("/api/settings"),
      ]);
      if (jobsRes.ok) {
        const jData = (await jobsRes.json()) as { jobs: JobRecord[] };
        setJobs(jData.jobs);
      }
      if (modsRes.ok) {
        const mData = (await modsRes.json()) as { modules: ResumeModuleRecord[] };
        setModules(mData.modules);
      }
      if (settingsRes.ok) {
        const sData = (await settingsRes.json()) as {
          settings: {
            profileName: string;
            profileEmail: string;
            profileHeadline: string;
            profileLocation: string;
            profileLinkedin: string;
            profileGithub: string;
          };
        };
        setProfile({
          fullName: sData.settings.profileName,
          email: sData.settings.profileEmail,
          headline: sData.settings.profileHeadline,
          location: sData.settings.profileLocation,
          linkedinUrl: sData.settings.profileLinkedin,
          githubUrl: sData.settings.profileGithub,
        });
      }
    } catch {
      toast.error("Não foi possível carregar os dados do Kanban.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/jobs"), fetch("/api/modules"), fetch("/api/settings")])
      .then(async ([jobsRes, modsRes, settingsRes]) => {
        if (!active) return;
        if (jobsRes.ok) {
          const jData = (await jobsRes.json()) as { jobs: JobRecord[] };
          if (active) {
            setJobs(jData.jobs);
            if (deepLinkedJobId) {
              const found = jData.jobs.find((item) => item.id === deepLinkedJobId);
              if (found) setSelectedJob(found);
            }
          }
        }
        if (modsRes.ok) {
          const mData = (await modsRes.json()) as { modules: ResumeModuleRecord[] };
          if (active) setModules(mData.modules);
        }
        if (settingsRes.ok) {
          const sData = (await settingsRes.json()) as {
            settings: {
              profileName: string;
              profileEmail: string;
              profileHeadline: string;
              profileLocation: string;
              profileLinkedin: string;
              profileGithub: string;
            };
          };
          if (active) {
            setProfile({
              fullName: sData.settings.profileName,
              email: sData.settings.profileEmail,
              headline: sData.settings.profileHeadline,
              location: sData.settings.profileLocation,
              linkedinUrl: sData.settings.profileLinkedin,
              githubUrl: sData.settings.profileGithub,
            });
          }
        }
      })
      .catch(() => {
        if (active) toast.error("Não foi possível carregar os dados do Kanban.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [deepLinkedJobId]);

  async function handleManualSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (manualInput.trim().length < 10) {
      toast.error("Cole um link ou a descrição da vaga (mín. 10 caracteres).");
      return;
    }

    setSubmittingManual(true);
    try {
      const res = await fetch("/api/jobs/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: manualInput.trim(),
          title: manualTitle.trim() || undefined,
          company: manualCompany.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { job?: JobRecord; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error || "Falha ao processar vaga manual.");
      }

      setJobs((prev) => [data.job!, ...prev.filter((j) => j.id !== data.job!.id)]);
      setManualOpen(false);
      setManualInput("");
      setManualTitle("");
      setManualCompany("");
      setSelectedJob(data.job);
      toast.success("Vaga triada com IA e adicionada ao Kanban.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao processar vaga manual.");
    } finally {
      setSubmittingManual(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Kanban de Vagas</h1>
          <p className="mt-1 text-sm text-slate-600">
            Triagem automatizada, revisão humana de e-mail e geração de currículo modular ATS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            aria-label="Atualizar lista de vagas"
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Atualizar
          </button>

          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nova Vaga Manual
          </button>
        </div>
      </div>

      {/* Kanban Columns */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => {
          const columnJobs = jobs.filter((job) => col.statuses.includes(job.status));
          return (
            <section
              key={col.key}
              aria-label={col.label}
              className="flex min-h-[420px] flex-col rounded-lg border border-slate-200 bg-slate-100/70 p-3"
            >
              <div className="mb-3 flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold text-slate-800">{col.label}</h2>
                <span className="rounded bg-white px-2 py-0.5 font-mono text-xs font-medium text-slate-600 tabular-nums shadow-sm">
                  {columnJobs.length}
                </span>
              </div>

              {loading ? (
                <div className="space-y-3">
                  {[1, 2].map((skeleton) => (
                    <div
                      key={skeleton}
                      className="h-28 animate-pulse rounded-md border border-slate-200 bg-white p-3"
                    />
                  ))}
                </div>
              ) : columnJobs.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-slate-300 bg-white/60 p-4 text-center text-xs text-slate-500">
                  Nenhuma vaga nesta coluna.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {columnJobs.map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => setSelectedJob(job)}
                      className="w-full cursor-pointer rounded-md border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-sky-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-2 text-sm font-semibold text-slate-900">
                          {job.title}
                        </p>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${scoreBadgeClass(job.matchScore)}`}
                        >
                          {job.matchScore !== null ? `${Math.round(job.matchScore)}` : "—"}
                        </span>
                      </div>

                      <p className="mt-1 truncate text-xs text-slate-600">{job.company}</p>

                      <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                        <span className="truncate">{job.source}</span>
                        {job.contactEmail ? (
                          <span className="inline-flex items-center gap-1 text-sky-700">
                            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                            E-mail
                          </span>
                        ) : (
                          <span>ATS externo</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Job Detail Drawer */}
      <JobDetailDrawer
        key={selectedJob?.id ?? "closed"}
        job={selectedJob}
        modules={modules}
        profile={profile}
        onClose={() => setSelectedJob(null)}
        onUpdated={(updated) => {
          setJobs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
          setSelectedJob(updated);
        }}
      />

      {/* Manual Job Modal */}
      {manualOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manual-job-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setManualOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 id="manual-job-modal-title" className="text-base font-semibold text-slate-900">
                Nova Vaga Manual
              </h2>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                aria-label="Fechar modal"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-4 px-5 py-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="manual-title"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Cargo (opcional)
                  </label>
                  <input
                    id="manual-title"
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="Senior Backend Engineer"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>
                <div>
                  <label
                    htmlFor="manual-company"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Empresa (opcional)
                  </label>
                  <input
                    id="manual-company"
                    type="text"
                    value={manualCompany}
                    onChange={(e) => setManualCompany(e.target.value)}
                    placeholder="Acme Corp"
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="manual-input" className="block text-xs font-medium text-slate-700">
                  Link da vaga ou descrição completa *
                </label>
                <textarea
                  id="manual-input"
                  rows={6}
                  required
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Cole a URL (ex: LinkedIn) ou o texto completo da vaga para triagem imediata com IA..."
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="min-h-[40px] cursor-pointer rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingManual}
                  className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submittingManual ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  {submittingManual ? "Triando com IA..." : "Triar Vaga"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
