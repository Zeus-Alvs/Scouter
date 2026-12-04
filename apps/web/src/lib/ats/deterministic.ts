export type DeterministicSeverity = "critical" | "high" | "medium" | "low";

export type DeterministicRuleCode =
  | "NON_SELECTABLE_TEXT"
  | "EXCESSIVE_PAGES"
  | "MISSING_EMAIL"
  | "MISSING_SECONDARY_CONTACT"
  | "MISSING_STANDARD_SECTIONS"
  | "BROKEN_COLUMN_FORMATTING"
  | "LOW_METRIC_DENSITY";

export interface DeterministicIssue {
  code: DeterministicRuleCode;
  severity: DeterministicSeverity;
  message: string;
  recommendation: string;
}

export interface DeterministicAuditInput {
  text: string;
  pageCount?: number;
}

export interface DeterministicAuditResult {
  isReadable: boolean;
  deterministicScore: number;
  issues: DeterministicIssue[];
  stats: {
    charCount: number;
    wordCount: number;
    pageCount: number;
    detectedSections: string[];
    bulletCount: number;
    bulletsWithMetrics: number;
  };
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_OR_LINK_REGEX =
  /(\+?\d[\d\s().-]{7,}\d|linkedin\.com\/in\/|github\.com\/|https?:\/\/[^\s]+)/i;

const STANDARD_SECTIONS: Array<{ key: string; label: string; pattern: RegExp }> = [
  {
    key: "experience",
    label: "Experience / Experiência",
    pattern:
      /\b(experience|work experience|professional experience|experi[eê]ncia|atua[cç][aã]o)\b/i,
  },
  {
    key: "education",
    label: "Education / Formação",
    pattern: /\b(education|academic|forma[cç][aã]o|educa[cç][aã]o|gradua[cç][aã]o)\b/i,
  },
  {
    key: "skills",
    label: "Skills / Habilidades",
    pattern:
      /\b(skills|technical skills|technologies|stack|habilidades|compet[eê]ncias|tecnologias)\b/i,
  },
];

const METRIC_REGEX =
  /(\d+%|\b\d+[kKmMbB+xX]\b|\bR?\$ ?\d+|\b\d+(?:\.\d+)?\s*(?:ms|s|min|h|hrs|hours|days|months|years|users|requests|rps)\b|\b\d{2,}\b)/;

const SEVERITY_PENALTY: Record<DeterministicSeverity, number> = {
  critical: 60,
  high: 18,
  medium: 10,
  low: 5,
};

function detectBrokenColumns(lines: string[]): boolean {
  const nonEmpty = lines.map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
  if (nonEmpty.length < 8) {
    return false;
  }

  // Multi-column PDF parsers often join side-by-side columns with wide internal whitespace gaps.
  const linesWithWideGaps = nonEmpty.filter((line) => /\S[ \t]{5,}\S/.test(line.trim())).length;
  if (linesWithWideGaps >= 4 && linesWithWideGaps / nonEmpty.length >= 0.2) {
    return true;
  }

  // Excessive consecutive tiny fragments (< 18 chars) outside headings/bullets often indicate broken columns.
  const shortFragmentLines = nonEmpty.filter((line) => {
    const t = line.trim();
    return t.length > 0 && t.length < 18 && !/^[-*•]/.test(t);
  }).length;

  return nonEmpty.length >= 16 && shortFragmentLines / nonEmpty.length >= 0.55;
}

export function runDeterministicAtsAudit(input: DeterministicAuditInput): DeterministicAuditResult {
  const rawText = input.text ?? "";
  const normalized = rawText.trim();
  const nonWhitespaceChars = normalized.replace(/\s+/g, "").length;
  const words = normalized ? normalized.split(/\s+/).filter(Boolean) : [];
  const lines = rawText.split(/\r?\n/);
  const pageCount = input.pageCount ?? Math.max(1, Math.ceil(words.length / 550));

  const issues: DeterministicIssue[] = [];

  // 1. Non-selectable / image-only PDF detection
  const isReadable = nonWhitespaceChars >= 120;
  if (!isReadable) {
    issues.push({
      code: "NON_SELECTABLE_TEXT",
      severity: "critical",
      message:
        "Texto insuficiente ou não selecionável extraído do currículo (possível PDF escaneado ou baseado em imagem).",
      recommendation:
        "Exporte o currículo diretamente com texto selecionável (sem rasterizar em imagem ou Canva achatado).",
    });
  }

  // 2. Page count check
  if (pageCount > 2) {
    issues.push({
      code: "EXCESSIVE_PAGES",
      severity: "high",
      message: `Currículo possui ${pageCount} páginas; ATS e recrutadores priorizam 1 página (máx. 2 para perfis seniores extensos).`,
      recommendation:
        "Condense experiências antigas e selecione apenas os módulos diretamente relevantes para a vaga.",
    });
  } else if (pageCount === 2) {
    issues.push({
      code: "EXCESSIVE_PAGES",
      severity: "medium",
      message: "Currículo possui 2 páginas; para máxima objetividade em triagem, prefira 1 página.",
      recommendation: "Reduza redundâncias para caber em 1 página limpa sempre que possível.",
    });
  }

  // 3. Contact information check
  if (isReadable) {
    if (!EMAIL_REGEX.test(normalized)) {
      issues.push({
        code: "MISSING_EMAIL",
        severity: "high",
        message: "Nenhum endereço de e-mail detectado no texto extraído.",
        recommendation:
          "Inclua um e-mail profissional em texto puro no cabeçalho (fora de caixas de texto ou imagens).",
      });
    }

    if (!PHONE_OR_LINK_REGEX.test(normalized)) {
      issues.push({
        code: "MISSING_SECONDARY_CONTACT",
        severity: "medium",
        message: "Nenhum telefone, LinkedIn ou GitHub detectado no cabeçalho.",
        recommendation:
          "Adicione ao menos LinkedIn/GitHub ou telefone em texto simples no topo do documento.",
      });
    }
  }

  // 4. Standard ATS sections check
  const detectedSections = STANDARD_SECTIONS.filter((section) =>
    section.pattern.test(normalized)
  ).map((section) => section.key);

  if (isReadable) {
    const missingSections = STANDARD_SECTIONS.filter(
      (section) => !detectedSections.includes(section.key)
    );
    if (missingSections.length > 0) {
      issues.push({
        code: "MISSING_STANDARD_SECTIONS",
        severity: missingSections.length >= 2 ? "high" : "medium",
        message: `Seções padrão ausentes ou com títulos não reconhecidos: ${missingSections
          .map((s) => s.label)
          .join(", ")}.`,
        recommendation:
          "Use cabeçalhos padrão em coluna única (Experience/Experiência, Education/Formação, Skills/Habilidades).",
      });
    }
  }

  // 5. Broken multi-column layout heuristic
  if (isReadable && detectBrokenColumns(lines)) {
    issues.push({
      code: "BROKEN_COLUMN_FORMATTING",
      severity: "medium",
      message:
        "Possível quebra de leitura causada por layout em múltiplas colunas ou tabelas de alinhamento.",
      recommendation:
        "Converta o currículo para layout estritamente de coluna única sem tabelas de layout.",
    });
  }

  // 6. Bullet metrics heuristic
  const bulletLines = lines.map((line) => line.trim()).filter((line) => /^[-*•]\s+\S+/.test(line));
  const bulletsWithMetrics = bulletLines.filter((line) => METRIC_REGEX.test(line)).length;

  if (isReadable && bulletLines.length >= 3 && bulletsWithMetrics / bulletLines.length < 0.3) {
    issues.push({
      code: "LOW_METRIC_DENSITY",
      severity: "low",
      message: `Apenas ${bulletsWithMetrics} de ${bulletLines.length} bullets contêm métricas quantificáveis.`,
      recommendation:
        "Adicione impacto mensurável (%, tempo reduzido, volume, receita ou escala) nos principais bullets.",
    });
  }

  const totalPenalty = issues.reduce((sum, issue) => sum + SEVERITY_PENALTY[issue.severity], 0);
  const deterministicScore = isReadable ? Math.max(0, 100 - totalPenalty) : 0;

  return {
    isReadable,
    deterministicScore,
    issues,
    stats: {
      charCount: nonWhitespaceChars,
      wordCount: words.length,
      pageCount,
      detectedSections,
      bulletCount: bulletLines.length,
      bulletsWithMetrics,
    },
  };
}
