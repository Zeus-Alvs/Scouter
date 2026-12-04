"use client";

import { useRef, useState } from "react";
import { AlertCircle, Check, CheckCircle2, Copy, FileText, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";

interface DeterministicIssue {
  code: string;
  severity: "critical" | "high" | "medium" | "low";
  message: string;
  recommendation: string;
}

interface WeakBullet {
  original: string;
  reason: string;
  rewritten: string;
}

interface AtsAuditResponse {
  finalScore: number;
  resumeFilename: string | null;
  deterministic: {
    isReadable: boolean;
    deterministicScore: number;
    issues: DeterministicIssue[];
    stats: {
      charCount: number;
      wordCount: number;
      pageCount: number;
      detectedSections: string[];
    };
  };
  semantic: {
    atsScore: number;
    missingKeywords: string[];
    weakBullets: WeakBullet[];
    summaryFeedback: string;
  } | null;
}

const SEVERITY_STYLES: Record<DeterministicIssue["severity"], string> = {
  critical: "border-red-200 bg-red-50 text-red-800",
  high: "border-red-200 bg-red-50 text-red-700",
  medium: "border-amber-200 bg-amber-50 text-amber-800",
  low: "border-slate-200 bg-slate-50 text-slate-700",
};

export default function AtsAuditorPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<AtsAuditResponse | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  function selectPdfFile(candidate: File | null) {
    if (!candidate) return;
    if (!candidate.name.toLowerCase().endsWith(".pdf") && candidate.type !== "application/pdf") {
      toast.error("Envie apenas arquivos PDF.");
      return;
    }
    if (candidate.size > 5 * 1024 * 1024) {
      toast.error("O arquivo PDF excede o limite de 5 MB.");
      return;
    }
    setFile(candidate);
  }

  async function handleAudit(event: React.FormEvent) {
    event.preventDefault();
    if (!file && rawText.trim().length < 20) {
      toast.error("Envie um PDF ou cole o texto do currículo para análise.");
      return;
    }

    setLoading(true);
    try {
      let res: Response;
      if (file) {
        const formData = new FormData();
        formData.append("file", file);
        if (jobDescription.trim()) {
          formData.append("jobDescription", jobDescription.trim());
        }
        res = await fetch("/api/ats/audit", { method: "POST", body: formData });
      } else {
        res = await fetch("/api/ats/audit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resumeText: rawText.trim(),
            jobDescription: jobDescription.trim() || undefined,
          }),
        });
      }

      const data = (await res.json()) as AtsAuditResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Falha ao auditar currículo.");
      }

      setReport(data);
      toast.success("Auditoria ATS concluída.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao auditar currículo.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyRewrite(text: string, index: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(index);
      toast.success("Sugestão copiada.");
      setTimeout(() => setCopiedIndex(null), 1800);
    } catch {
      toast.error("Não foi possível copiar para a área de transferência.");
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Corretor ATS</h1>
        <p className="mt-1 text-sm text-slate-600">
          Envie um currículo em PDF (ou cole o texto) para auditoria estrutural e semântica.
        </p>
      </div>

      {/* Upload & Input Form */}
      <form
        onSubmit={handleAudit}
        className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            selectPdfFile(e.dataTransfer.files?.[0] ?? null);
          }}
          className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
            dragActive
              ? "border-sky-700 bg-sky-50"
              : "border-slate-300 bg-slate-50 hover:border-slate-400"
          }`}
        >
          <Upload className="h-7 w-7 text-slate-500" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-slate-900">
            Arraste seu currículo em PDF aqui ou selecione um arquivo
          </p>
          <p className="mt-0.5 text-xs text-slate-500">Máximo 5 MB — formato PDF</p>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            aria-label="Selecionar arquivo PDF do currículo"
            onChange={(e) => selectPdfFile(e.target.files?.[0] ?? null)}
          />

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] cursor-pointer rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
            >
              Selecionar PDF
            </button>
            {file ? (
              <span className="inline-flex items-center gap-1.5 rounded bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                {file.name}
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  className="ml-1 cursor-pointer underline"
                >
                  remover
                </button>
              </span>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="ats-raw-text" className="block text-xs font-medium text-slate-700">
              Ou cole o texto do currículo (se não enviar PDF)
            </label>
            <textarea
              id="ats-raw-text"
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Cole aqui o texto bruto do currículo..."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
            />
          </div>

          <div>
            <label htmlFor="ats-job-desc" className="block text-xs font-medium text-slate-700">
              Descrição da vaga (opcional — para detectar keywords ausentes)
            </label>
            <textarea
              id="ats-job-desc"
              rows={5}
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Cole a descrição da vaga desejada..."
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-700/20"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-md bg-sky-700 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {loading ? "Analisando currículo..." : "Executar Auditoria ATS"}
          </button>
        </div>
      </form>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="space-y-4">
          <div className="h-28 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-44 animate-pulse rounded-lg bg-slate-200" />
        </div>
      ) : null}

      {/* Audit Results Panel */}
      {!loading && report ? (
        <div className="space-y-6">
          {/* Score Overview */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Resultado da Auditoria</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {report.semantic?.summaryFeedback ??
                    "Não foi possível extrair texto selecionável suficiente para análise semântica."}
                </p>
              </div>

              <div className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-5 py-3 text-center">
                <p className="text-xs font-medium uppercase text-slate-500">Score ATS</p>
                <p className="mt-0.5 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                  {report.finalScore}
                  <span className="text-base font-normal text-slate-500">/100</span>
                </p>
              </div>
            </div>

            <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all ${
                  report.finalScore >= 75
                    ? "bg-green-700"
                    : report.finalScore >= 50
                      ? "bg-amber-600"
                      : "bg-red-600"
                }`}
                style={{ width: `${Math.min(100, Math.max(0, report.finalScore))}%` }}
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
              <span>Páginas: {report.deterministic.stats.pageCount}</span>
              <span>Palavras: {report.deterministic.stats.wordCount}</span>
              <span>
                Seções detectadas:{" "}
                {report.deterministic.stats.detectedSections.join(", ") || "nenhuma"}
              </span>
            </div>
          </section>

          {/* Deterministic Checklist */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">
              Checklist Estrutural e Técnico (Camada Determinística)
            </h2>

            {report.deterministic.issues.length === 0 ? (
              <p className="mt-3 flex items-center gap-2 text-sm text-green-800">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Nenhum problema estrutural detectado. Texto selecionável, contato e seções padrão em
                conformidade.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {report.deterministic.issues.map((issue, idx) => (
                  <li
                    key={`${issue.code}-${idx}`}
                    className={`rounded-md border p-3.5 text-sm ${SEVERITY_STYLES[issue.severity]}`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          [{issue.severity.toUpperCase()}] {issue.message}
                        </p>
                        <p className="mt-1 text-xs opacity-90">{issue.recommendation}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Missing Keywords */}
          {report.semantic && report.semantic.missingKeywords.length > 0 ? (
            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">
                Palavras-Chave Ausentes em Relação à Vaga
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {report.semantic.missingKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono text-xs font-medium text-amber-900"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            </section>
          ) : null}

          {/* Side-by-side Before vs Rewrite Cards */}
          {report.semantic && report.semantic.weakBullets.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Antes vs. Sugestão de Reescrita
              </h2>

              <div className="space-y-3">
                {report.semantic.weakBullets.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-2"
                  >
                    <div className="rounded-md border border-red-200 bg-red-50/50 p-3.5">
                      <p className="text-xs font-semibold uppercase tracking-wide text-red-700">
                        Antes
                      </p>
                      <p className="mt-1.5 text-sm text-slate-800">{item.original}</p>
                      <p className="mt-2 text-xs text-slate-600">Diagnóstico: {item.reason}</p>
                    </div>

                    <div className="flex flex-col justify-between rounded-md border border-green-200 bg-green-50/50 p-3.5">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-green-800">
                          Sugestão de Reescrita
                        </p>
                        <p className="mt-1.5 text-sm font-medium text-slate-900">
                          {item.rewritten}
                        </p>
                      </div>

                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          onClick={() => void handleCopyRewrite(item.rewritten, idx)}
                          className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-md border border-green-300 bg-white px-3 py-1.5 text-xs font-medium text-green-900 hover:bg-green-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700"
                        >
                          {copiedIndex === idx ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {copiedIndex === idx ? "Copiado" : "Copiar reescrita"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
