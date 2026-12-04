"use client";

import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type { ResumeModuleRecord, ResumeModuleType } from "@/components/kanban/types";

const MODULE_TYPE_LABELS: Record<ResumeModuleType, string> = {
  summary: "Resumo",
  experience: "Experiência",
  project: "Projeto",
  education: "Formação",
  skill_group: "Grupo de Skills",
};

const MODULE_TYPES: ResumeModuleType[] = [
  "summary",
  "experience",
  "project",
  "education",
  "skill_group",
];

export default function ModulesPage() {
  const [modules, setModules] = useState<ResumeModuleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState<ResumeModuleType | "all">("all");

  // Editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<ResumeModuleType>("experience");
  const [title, setTitle] = useState("");
  const [contentMd, setContentMd] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [saving, setSaving] = useState(false);

  // Live ATS preview
  const [profile, setProfile] = useState({
    fullName: "Candidato",
    email: "candidate@example.com",
    headline: "",
    location: "",
    linkedinUrl: "",
    githubUrl: "",
  });
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewLoadedKey, setPreviewLoadedKey] = useState("");
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([fetch("/api/modules"), fetch("/api/settings")])
      .then(async ([modsRes, settingsRes]) => {
        if (!active) return;
        if (modsRes.ok) {
          const data = (await modsRes.json()) as { modules: ResumeModuleRecord[] };
          if (active) setModules(data.modules);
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
              fullName: sData.settings.profileName || "Candidato",
              email: sData.settings.profileEmail || "candidate@example.com",
              headline: sData.settings.profileHeadline || "",
              location: sData.settings.profileLocation || "",
              linkedinUrl: sData.settings.profileLinkedin || "",
              githubUrl: sData.settings.profileGithub || "",
            });
          }
        }
      })
      .catch(() => {
        if (active) toast.error("Erro ao carregar módulos do currículo.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeModules = modules.filter((m) => m.isActive);
  const previewKey = activeModules.map((m) => `${m.id}:${m.title}:${m.contentMd.length}`).join("|");

  // Real-time ATS HTML preview whenever active modules or profile change
  useEffect(() => {
    if (activeModules.length === 0) return;

    let cancelled = false;
    fetch("/api/resume/pdf?format=html", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        profile: {
          fullName: profile.fullName,
          email: profile.email,
          ...(profile.headline ? { headline: profile.headline } : {}),
          ...(profile.location ? { location: profile.location } : {}),
          ...(profile.linkedinUrl ? { linkedinUrl: profile.linkedinUrl } : {}),
          ...(profile.githubUrl ? { githubUrl: profile.githubUrl } : {}),
        },
        modules: activeModules.map((m) => ({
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
          setPreviewLoadedKey(previewKey);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewHtml("");
          setPreviewLoadedKey(previewKey);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, profile]);

  const loadingPreview = activeModules.length > 0 && previewLoadedKey !== previewKey;
  const effectivePreviewHtml = activeModules.length > 0 ? previewHtml : "";

  function resetForm() {
    setEditingId(null);
    setType("experience");
    setTitle("");
    setContentMd("");
    setTagsInput("");
  }

  function startEdit(mod: ResumeModuleRecord) {
    setEditingId(mod.id);
    setType(mod.type);
    setTitle(mod.title);
    setContentMd(mod.contentMd);
    setTagsInput(mod.tags.join(", "));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (title.trim().length < 2 || contentMd.trim().length < 5) {
      toast.error("Preencha título e conteúdo do módulo.");
      return;
    }

    const tags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const endpoint = editingId ? `/api/modules/${editingId}` : "/api/modules";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          title: title.trim(),
          contentMd: contentMd.trim(),
          tags,
          ...(editingId ? {} : { sortOrder: modules.length }),
        }),
      });
      const data = (await res.json()) as { module?: ResumeModuleRecord; error?: string };
      if (!res.ok || !data.module) {
        throw new Error(data.error || "Falha ao salvar módulo.");
      }

      if (editingId) {
        setModules((prev) => prev.map((m) => (m.id === editingId ? data.module! : m)));
        toast.success("Módulo atualizado.");
      } else {
        setModules((prev) => [...prev, data.module!]);
        toast.success("Módulo criado.");
      }
      resetForm();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar módulo.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(mod: ResumeModuleRecord) {
    try {
      const res = await fetch(`/api/modules/${mod.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !mod.isActive }),
      });
      const data = (await res.json()) as { module?: ResumeModuleRecord; error?: string };
      if (!res.ok || !data.module) throw new Error(data.error || "Falha ao alterar status.");
      setModules((prev) => prev.map((m) => (m.id === mod.id ? data.module! : m)));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao atualizar módulo.");
    }
  }

  async function moveOrder(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= modules.length) return;
    const current = modules[index];
    const neighbor = modules[targetIndex];
    if (!current || !neighbor) return;

    const reordered = [...modules];
    reordered[index] = { ...neighbor, sortOrder: index };
    reordered[targetIndex] = { ...current, sortOrder: targetIndex };
    setModules(reordered);

    await Promise.all([
      fetch(`/api/modules/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sortOrder: targetIndex }),
      }),
      fetch(`/api/modules/${neighbor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sortOrder: index }),
      }),
    ]);
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/modules/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Falha ao excluir módulo.");
      setModules((prev) => prev.filter((m) => m.id !== id));
      if (editingId === id) resetForm();
      toast.success("Módulo removido.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao remover módulo.");
    }
  }

  async function handleDownloadPdf() {
    const active = modules.filter((m) => m.isActive);
    if (active.length === 0) {
      toast.error("Ative ao menos um módulo para gerar o PDF.");
      return;
    }
    setDownloadingPdf(true);
    try {
      const res = await fetch("/api/resume/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profile: {
            fullName: profile.fullName,
            email: profile.email,
            ...(profile.headline ? { headline: profile.headline } : {}),
            ...(profile.location ? { location: profile.location } : {}),
            ...(profile.linkedinUrl ? { linkedinUrl: profile.linkedinUrl } : {}),
            ...(profile.githubUrl ? { githubUrl: profile.githubUrl } : {}),
          },
          modules: active.map((m) => ({
            id: m.id,
            type: m.type,
            title: m.title,
            contentMd: m.contentMd,
            tags: m.tags,
          })),
        }),
      });
      if (!res.ok) throw new Error("Falha ao gerar PDF.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "curriculo-modular-ats.pdf";
      a.click();
      URL.revokeObjectURL(url);
      toast.success("PDF ATS baixado.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao baixar PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  }

  const filteredModules =
    filterType === "all" ? modules : modules.filter((m) => m.type === filterType);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Módulos do Currículo
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Gerencie blocos modulares e acompanhe a montagem ATS em tempo real.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadPdf}
          disabled={downloadingPdf}
          className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2"
        >
          {downloadingPdf ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
          Baixar PDF ATS
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Form + Modules List */}
        <div className="space-y-6 xl:col-span-7">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingId ? "Editar Módulo" : "Novo Módulo"}
              </h2>
              {editingId ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="cursor-pointer text-xs font-medium text-sky-700 hover:underline"
                >
                  Cancelar edição
                </button>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="mod-type" className="block text-xs font-medium text-slate-700">
                  Categoria
                </label>
                <select
                  id="mod-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as ResumeModuleType)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                >
                  {MODULE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {MODULE_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="mod-title" className="block text-xs font-medium text-slate-700">
                  Título *
                </label>
                <input
                  id="mod-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: TechCorp — Engenheiro Sênior (2023–Atual)"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="mod-content" className="block text-xs font-medium text-slate-700">
                Conteúdo (Markdown / Bullets com métricas) *
              </label>
              <textarea
                id="mod-content"
                rows={4}
                required
                value={contentMd}
                onChange={(e) => setContentMd(e.target.value)}
                placeholder="- Reduzi latência p95 da API em 42% com índices compostos no PostgreSQL."
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div>
              <label htmlFor="mod-tags" className="block text-xs font-medium text-slate-700">
                Tags de tecnologias (separadas por vírgula)
              </label>
              <input
                id="mod-tags"
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="typescript, nextjs, postgresql, python"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
                {editingId ? "Salvar Alterações" : "Adicionar Módulo"}
              </button>
            </div>
          </form>

          {/* Filter & List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterType("all")}
                className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  filterType === "all"
                    ? "bg-slate-900 text-white"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                }`}
              >
                Todos ({modules.length})
              </button>
              {MODULE_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setFilterType(t)}
                  className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    filterType === t
                      ? "bg-slate-900 text-white"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {MODULE_TYPE_LABELS[t]}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-24 animate-pulse rounded-lg bg-slate-200" />
                ))}
              </div>
            ) : filteredModules.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
                Nenhum módulo cadastrado nesta categoria.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredModules.map((mod) => {
                  const realIndex = modules.findIndex((m) => m.id === mod.id);
                  return (
                    <article
                      key={mod.id}
                      className={`rounded-lg border bg-white p-4 transition-colors ${
                        mod.isActive ? "border-slate-200" : "border-slate-200 opacity-60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="text-xs font-semibold uppercase tracking-wide text-sky-800">
                            {MODULE_TYPE_LABELS[mod.type]}
                          </span>
                          <h3 className="mt-0.5 text-sm font-semibold text-slate-900">
                            {mod.title}
                          </h3>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void moveOrder(realIndex, -1)}
                            disabled={realIndex <= 0}
                            aria-label="Mover módulo para cima"
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                          >
                            <ArrowUp className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void moveOrder(realIndex, 1)}
                            disabled={realIndex === modules.length - 1}
                            aria-label="Mover módulo para baixo"
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                          >
                            <ArrowDown className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleActive(mod)}
                            aria-label={mod.isActive ? "Desativar módulo" : "Ativar módulo"}
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
                          >
                            {mod.isActive ? (
                              <Eye className="h-4 w-4 text-green-700" aria-hidden="true" />
                            ) : (
                              <EyeOff className="h-4 w-4 text-slate-400" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(mod)}
                            aria-label="Editar módulo"
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
                          >
                            <Edit3 className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(mod.id)}
                            aria-label="Excluir módulo"
                            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded border border-slate-200 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <p className="mt-2 whitespace-pre-line text-xs text-slate-700">
                        {mod.contentMd}
                      </p>

                      {mod.tags.length > 0 ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {mod.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Real-time ATS Preview */}
        <div className="xl:col-span-5">
          <div className="sticky top-6 space-y-2 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Preview ATS em Tempo Real</h2>
              <span className="text-xs text-slate-500">
                {modules.filter((m) => m.isActive).length} módulos ativos
              </span>
            </div>

            {loadingPreview ? (
              <div className="h-[620px] animate-pulse rounded-md bg-slate-100" />
            ) : effectivePreviewHtml ? (
              <iframe
                title="Preview em tempo real do currículo ATS"
                srcDoc={effectivePreviewHtml}
                sandbox=""
                className="h-[620px] w-full rounded-md border border-slate-200 bg-white"
              />
            ) : (
              <div className="flex h-[400px] items-center justify-center rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                Adicione e ative módulos ao lado para visualizar o PDF ATS em coluna única.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
