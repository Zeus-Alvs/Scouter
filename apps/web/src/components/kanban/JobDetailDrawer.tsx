"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  Save,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { JobRecord, JobStatus, ResumeModuleRecord } from "@/components/kanban/types";

interface JobDetailDrawerProps {
  job: JobRecord | null;
  modules: ResumeModuleRecord[];
  profile: {
    fullName: string;
    email: string;
    headline?: string;
    location?: string;
    linkedinUrl?: string;
    githubUrl?: string;
  };
  onClose: () => void;
  onUpdated: (updated: JobRecord) => void;
}

const STATUS_OPTIONS: Array<{ value: JobStatus; label: string }> = [
  { value: "pending", label: "Pendente" },
  { value: "approved", label: "Aprovada" },
  { value: "sent", label: "Enviada" },
  { value: "interview", label: "Entrevista" },
  { value: "rejected", label: "Rejeitada" },
  { value: "discarded", label: "Descartada" },
];

export function JobDetailDrawer({
  job,
  modules,
  profile,
  onClose,
  onUpdated,
}: JobDetailDrawerProps) {
  const [status, setStatus] = useState<JobStatus>(job?.status ?? "pending");
  const [contactEmail, setContactEmail] = useState(job?.contactEmail ?? "");
  const [emailSubject, setEmailSubject] = useState(
    job?.application?.emailSubject ?? (job ? `Candidatura — ${job.title}` : "")
  );
  const [emailBody, setEmailBody] = useState(job?.application?.emailBody ?? "");
  const [previewHtml, setPreviewHtml] = useState<string>("");
  const [previewLoadedFor, setPreviewLoadedFor] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!job) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [job, onClose]);

  const orderedModulesForPreview = (() => {
    if (!job) return [];
    const selectedIds = job.application?.selectedModuleIds ?? [];
    const byId = new Map(modules.map((m) => [m.id, m]));
    return selectedIds.length > 0
      ? selectedIds.map((id) => byId.get(id)).filter((m): m is ResumeModuleRecord => Boolean(m))
      : modules.filter((m) => m.isActive);
  })();

  const previewKey = job ? `${job.id}:${orderedModulesForPreview.map((m) => m.id).join(",")}` : "";

  useEffect(() => {
    if (!job || orderedModulesForPreview.length === 0) return;

    let cancelled = false;
    fetch("/api/resume/pdf?format=html", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profile: {
          fullName: profile.fullName || "Candidato",
          email: profile.email || "candidate@example.com",
          ...(profile.headline ? { headline: profile.headline } : {}),
          ...(profile.location ? { location: profile.location } : {}),
          ...(profile.linkedinUrl ? { linkedinUrl: profile.linkedinUrl } : {}),
          ...(profile.githubUrl ? { githubUrl: profile.githubUrl } : {}),
        },
        modules: orderedModulesForPreview.map((m) => ({
          id: m.id,
          type: m.type,
          title: m.title,
          contentMd: m.contentMd,
          tags: m.tags,
        })),
      }),
    })
      .then((res) => (res.ok ? res.text() : ""))
      .then((html) => {
        if (!cancelled) {
          setPreviewHtml(html);
          setPreviewLoadedFor(previewKey);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewHtml("");
          setPreviewLoadedFor(previewKey);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, profile]);

  const loadingPreview = orderedModulesForPreview.length > 0 && previewLoadedFor !== previewKey;
  const effectivePreviewHtml = orderedModulesForPreview.length > 0 ? previewHtml : "";

  if (!job) return null;

  const strengths = job.metadata?.strengths ?? [];
  const gaps = job.metadata?.gaps ?? [];

  const getOrderedModulesForPdf = () => {
    const selectedIds = job.application?.selectedModuleIds ?? [];
    const byId = new Map(modules.map((m) => [m.id, m]));
    const ordered =
      selectedIds.length > 0
        ? selectedIds.map((id) => byId.get(id)).filter((m): m is ResumeModuleRecord => Boolean(m))
        : modules.filter((m) => m.isActive);
    return ordered;
  };

  async function handleSave() {
    if (!job) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          contactEmail: contactEmail.trim() || null,
          emailSubject: emailSubject.trim(),
          emailBody: emailBody.trim(),
        }),
      });
      const data = (await res.json()) as { job?: JobRecord; error?: string };
      if (!res.ok || !data.job) {
        throw new Error(data.error || "Falha ao salvar alterações.");
      }
      onUpdated(data.job);
      toast.success("Alterações salvas.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadPdf() {
    if (!job) return;
    const ordered = getOrderedModulesForPdf();
    if (ordered.length === 0) {
      toast.error("Cadastre módulos ativos de currículo antes de gerar o PDF.");
      return;
    }
    setDownloading(true);
    try {
      const res = await fetch("/api/resume/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: {
            fullName: profile.fullName || "Candidato",
            email: profile.email || "candidate@example.com",
            ...(profile.headline ? { headline: profile.headline } : {}),
            ...(profile.location ? { location: profile.location } : {}),
            ...(profile.linkedinUrl ? { linkedinUrl: profile.linkedinUrl } : {}),
            ...(profile.githubUrl ? { githubUrl: profile.githubUrl } : {}),
          },
          modules: ordered.map((m) => ({
            id: m.id,
            type: m.type,
            title: m.title,
            contentMd: m.contentMd,
            tags: m.tags,
          })),
        }),
      });
      if (!res.ok) {
        throw new Error("Falha ao gerar PDF modular.");
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = `curriculo-ats-${job.company.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`;
      anchor.click();
      URL.revokeObjectURL(blobUrl);
      toast.success("PDF ATS baixado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao baixar PDF.");
    } finally {
      setDownloading(false);
    }
  }

  async function handleApproveAndSend() {
    if (!job) return;
    if (!contactEmail.trim()) {
      toast.error("Informe um e-mail de destino antes de enviar.");
      return;
    }
    setSending(true);
    try {
      // Persist latest edits first
      const patchRes = await fetch(`/api/jobs/${job.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactEmail: contactEmail.trim(),
          emailSubject: emailSubject.trim(),
          emailBody: emailBody.trim(),
        }),
      });
      if (!patchRes.ok) {
        const err = (await patchRes.json()) as { error?: string };
        throw new Error(err.error || "Falha ao salvar rascunho antes do envio.");
      }

      const sendRes = await fetch(`/api/applications/${job.id}/send`, { method: "POST" });
      const sendData = (await sendRes.json()) as {
        error?: string;
        followUpAt?: string;
        sentAt?: string;
        pdfHash?: string;
      };
      if (!sendRes.ok) {
        throw new Error(sendData.error || "Falha ao enviar e-mail.");
      }

      const refreshed: JobRecord = {
        ...job,
        status: "sent",
        contactEmail: contactEmail.trim(),
        application: job.application
          ? {
              ...job.application,
              emailSubject: emailSubject.trim(),
              emailBody: emailBody.trim(),
              sentAt: sendData.sentAt ?? new Date().toISOString(),
              followUpAt: sendData.followUpAt ?? null,
              pdfHash: sendData.pdfHash ?? job.application.pdfHash,
            }
          : null,
      };
      onUpdated(refreshed);
      setStatus("sent");
      toast.success("E-mail enviado com PDF anexo e follow-up agendado para +7 dias.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao enviar e-mail.");
    } finally {
      setSending(false);
    }
  }

  const isExternalUrl = /^https?:\/\//i.test(job.url);

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-job-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2 id="drawer-job-title" className="truncate text-lg font-semibold text-slate-900">
              {job.title}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
              <span>{job.company}</span>
              {job.matchScore !== null ? (
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  Match {Math.round(job.matchScore)}/100
                </span>
              ) : null}
              {isExternalUrl ? (
                <a
                  href={job.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline"
                >
                  Abrir vaga
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes da vaga"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Status & Destination Email */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="job-status"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Status Kanban
              </label>
              <select
                id="job-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as JobStatus)}
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="job-email"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                E-mail de Destino
              </label>
              <div className="relative mt-1.5">
                <Mail
                  className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="job-email"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="recrutamento@empresa.com"
                  className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>
            </div>
          </div>

          {/* Strengths & Gaps */}
          {strengths.length > 0 || gaps.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-green-800">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Pontos Fortes
                </p>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {strengths.length > 0 ? (
                    strengths.map((item, idx) => <li key={idx}>• {item}</li>)
                  ) : (
                    <li className="text-slate-500">Nenhum ponto listado.</li>
                  )}
                </ul>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber-800">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  Gaps Identificados
                </p>
                <ul className="mt-2 space-y-1 text-sm text-slate-700">
                  {gaps.length > 0 ? (
                    gaps.map((item, idx) => <li key={idx}>• {item}</li>)
                  ) : (
                    <li className="text-slate-500">Nenhum gap crítico detectado.</li>
                  )}
                </ul>
              </div>
            </div>
          ) : null}

          {/* Email Draft Editor */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Rascunho de E-mail</h3>
            <div>
              <label htmlFor="email-subject" className="block text-xs font-medium text-slate-600">
                Assunto
              </label>
              <input
                id="email-subject"
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label htmlFor="email-body" className="block text-xs font-medium text-slate-600">
                Corpo (3–4 linhas diretas)
              </label>
              <textarea
                id="email-body"
                rows={5}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>
          </div>

          {/* Live ATS Resume Preview */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Preview do Currículo Modular (ATS)
            </h3>
            {loadingPreview ? (
              <div className="h-64 animate-pulse rounded-md border border-slate-200 bg-slate-100" />
            ) : effectivePreviewHtml ? (
              <iframe
                title="Preview do currículo modular ATS"
                srcDoc={effectivePreviewHtml}
                sandbox=""
                className="h-80 w-full rounded-md border border-slate-200 bg-white"
              />
            ) : (
              <div className="rounded-md border border-dashed border-slate-300 p-4 text-sm text-slate-600">
                Cadastre módulos ativos na aba Módulos do Currículo para visualizar o preview ATS.
              </div>
            )}
          </div>
        </div>

        {/* Drawer Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            Salvar
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
            >
              {downloading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              Baixar PDF
            </button>

            <button
              type="button"
              onClick={handleApproveAndSend}
              disabled={sending || status === "sent"}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              {status === "sent" ? "Já Enviado" : "Aprovar e Enviar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
