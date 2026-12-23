import {
  PROJECT_META,
  isProjectType,
  type ApprovedScope,
  type BriefDraft,
  type Finding,
  type ReviewCounts,
  type RiskBand,
  type ScopeAnalysis,
  type TimelineRealism,
  type VagueDetail,
} from "./types";

export function formatInr(value: number): string {
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(Math.round(value));
  } catch {
    return `₹${Math.round(value)}`;
  }
}

export function formatInrRange(min: number, max: number): string {
  if (min === max) return formatInr(min);
  return `${formatInr(min)} – ${formatInr(max)}`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(
    value,
  );
}

export function formatHours(value: number): string {
  return `${formatNumber(value)} ${Math.abs(value) === 1 ? "hour" : "hours"}`;
}

export function formatDays(value: number): string {
  return `${formatNumber(value)} ${Math.abs(value) === 1 ? "day" : "days"}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function riskTone(band: RiskBand): "low" | "moderate" | "high" {
  if (band === "High") return "high";
  if (band === "Moderate") return "moderate";
  return "low";
}

export function timelineTone(
  status: TimelineRealism["status"],
): "low" | "moderate" | "high" | "neutral" {
  if (status === "comfortable") return "low";
  if (status === "tight") return "moderate";
  if (status === "unrealistic") return "high";
  return "neutral";
}

export function timelineLabel(status: TimelineRealism["status"]): string {
  if (status === "comfortable") return "Comfortable";
  if (status === "tight") return "Tight";
  if (status === "unrealistic") return "Unrealistic";
  return "No deadline found";
}

export function classificationTone(
  classification: "in_scope" | "out_of_scope" | "unclear",
): "low" | "high" | "moderate" {
  if (classification === "in_scope") return "low";
  if (classification === "out_of_scope") return "high";
  return "moderate";
}

export function effectiveTimeline(
  analysis: ScopeAnalysis,
  overrideDays: number | null,
): TimelineRealism {
  if (overrideDays === null || !Number.isFinite(overrideDays) || overrideDays < 1) {
    return analysis.timeline_realism;
  }
  const estimateDays = Math.round(analysis.estimate.totals.days);
  const requestedDays = Math.round(overrideDays);
  const label = `${requestedDays} days (manual target)`;
  if (estimateDays <= 0) {
    return {
      status: "comfortable",
      requested_days: requestedDays,
      requested_label: label,
      estimate_days: 0,
      shortfall_days: 0,
      message: "No delivery effort is estimated yet.",
    };
  }
  if (requestedDays >= estimateDays * 1.2) {
    return {
      status: "comfortable",
      requested_days: requestedDays,
      requested_label: label,
      estimate_days: estimateDays,
      shortfall_days: 0,
      message: `Manual target (${requestedDays} days) allows buffer over the ${estimateDays}-day effort estimate.`,
    };
  }
  if (requestedDays >= estimateDays) {
    return {
      status: "tight",
      requested_days: requestedDays,
      requested_label: label,
      estimate_days: estimateDays,
      shortfall_days: 0,
      message: `Manual target (${requestedDays} days) is tight against the ${estimateDays}-day effort estimate; no buffer for reviews or content delays.`,
    };
  }
  const shortfall = estimateDays - requestedDays;
  return {
    status: "unrealistic",
    requested_days: requestedDays,
    requested_label: label,
    estimate_days: estimateDays,
    shortfall_days: shortfall,
    message: `Manual target (${requestedDays} days) is shorter than the ${estimateDays}-day effort estimate by ${shortfall} day(s). Renegotiate the deadline or reduce scope.`,
  };
}

/* ------------------------------- questions ------------------------------- */

export type QuestionEntry = {
  id: string;
  text: string;
  source: string;
  kind: "missing" | "unclear" | "vague" | "custom";
};

function cleanQuestion(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.endsWith("?") ? trimmed : `${trimmed}?`;
}

export function buildQuestionEntries(
  analysis: ScopeAnalysis,
  customQuestions: string[],
): QuestionEntry[] {
  const seen = new Set<string>();
  const entries: QuestionEntry[] = [];
  const add = (
    id: string,
    raw: string | null | undefined,
    source: string,
    kind: QuestionEntry["kind"],
  ) => {
    if (!raw || !raw.trim()) return;
    const text = cleanQuestion(raw);
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({ id, text, source, kind });
  };
  for (const point of analysis.points) {
    if (point.status === "Missing") {
      add(`missing-${point.rule_id}`, point.question, point.label, "missing");
    }
  }
  for (const point of analysis.points) {
    if (point.status === "Unclear") {
      add(`unclear-${point.rule_id}`, point.question, point.label, "unclear");
    }
  }
  for (const detail of analysis.vague_details) {
    add(
      `vague-${detail.word.toLowerCase()}`,
      detail.question,
      `Vague wording: “${detail.word}”`,
      "vague",
    );
  }
  const generated = entries.slice(0, 12);
  customQuestions.forEach((question, index) => {
    if (!question.trim()) return;
    const text = cleanQuestion(question);
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    generated.push({
      id: `custom-${index}`,
      text,
      source: "Your note",
      kind: "custom",
    });
  });
  return generated;
}

/* -------------------------------- checklist ------------------------------- */

export type ChecklistItem = {
  id: string;
  group: "scope" | "delivery";
  label: string;
  hint: string;
  done: boolean;
};

const DELIVERY_GATES: Array<{ id: string; label: string; hint: string }> = [
  {
    id: "delivery:questions",
    label: "Send client questions and record written answers",
    hint: "Close vague wording and missing items before build starts.",
  },
  {
    id: "delivery:content",
    label: "Collect copy, images, logos and other content",
    hint: "Assign one owner and a date for each asset.",
  },
  {
    id: "delivery:timeline",
    label: "Agree the launch date against the effort estimate",
    hint: "Share the timeline realism check if the target is tight or unrealistic.",
  },
  {
    id: "delivery:approval",
    label: "Get written approval of Scope Agreement v1",
    hint: "Use Approve Scope (v1), then export the agreement as Markdown or PDF.",
  },
  {
    id: "delivery:acceptance",
    label: "Run acceptance checks and get client sign-off",
    hint: "Test the confirmed scope on the agreed devices and browsers.",
  },
  {
    id: "delivery:handover",
    label: "Prepare handover, invoices and GST details",
    hint: "Share credentials, invoice terms and post-launch support boundaries.",
  },
];

export function buildChecklist(
  analysis: ScopeAnalysis,
  checks: Record<string, boolean>,
  extraLabels?: Map<string, string>,
): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  for (const point of analysis.points) {
    const id = `scope:${point.rule_id}`;
    const label =
      point.status === "Confirmed"
        ? `Deliver and verify: ${point.label}`
        : point.status === "Unclear"
          ? `Clarify vague requirement: ${point.label}`
          : `Confirm exclusion or add to v1: ${point.label}`;
    const hint = extraLabels?.get(id) ?? point.quote ?? point.reason;
    items.push({
      id,
      group: "scope",
      label,
      hint,
      done: Boolean(checks[id]),
    });
  }
  for (const gate of DELIVERY_GATES) {
    items.push({
      id: gate.id,
      group: "delivery",
      label: gate.label,
      hint: gate.hint,
      done: Boolean(checks[gate.id]),
    });
  }
  return items;
}

/* --------------------------- approved snapshot --------------------------- */

export function buildApprovedScope(args: {
  analysis: ScopeAnalysis;
  sourceText: string;
  draft: BriefDraft;
  checklist: ChecklistItem[];
  timeline: TimelineRealism;
  overrideDays: number | null;
}): ApprovedScope {
  const { analysis, sourceText, draft, checklist, timeline } = args;
  const rulebookLabel = analysis.rulebook.label;
  const clientName = draft.clientName.trim() || "Client";
  const projectName = draft.projectName.trim() || rulebookLabel;
  const confirmed = analysis.points.filter((point) => point.status === "Confirmed");
  const open = analysis.points.filter((point) => point.status !== "Confirmed");

  const scopeLines = confirmed.map((point) =>
    point.quote ? `${point.label}: ${point.quote}` : point.label,
  );

  const briefSummary = [
    `${rulebookLabel} for ${clientName}.`,
    `${confirmed.length} confirmed scope line(s), ${analysis.counts.unclear} unclear and ${analysis.counts.missing} missing.`,
    `Indicative estimate ${formatInr(analysis.estimate.totals.inr_min)} – ${formatInr(analysis.estimate.totals.inr_max)} over ${formatDays(analysis.estimate.totals.days)} (${formatHours(analysis.estimate.totals.hours)}).`,
    `Timeline check: ${timelineLabel(timeline.status)}.`,
  ].join(" ");

  return {
    version: 1,
    approved_at: new Date().toISOString(),
    project_type: analysis.project_type,
    rulebook_label: rulebookLabel,
    client_name: clientName,
    project_name: projectName,
    brief_text: sourceText,
    brief_summary: briefSummary,
    notes: draft.notes.trim(),
    scope_lines: scopeLines,
    confirmed_items: confirmed.map((point) => ({
      id: point.rule_id,
      label: point.label,
      category: point.category,
      quote: point.quote,
      effort_item: point.effort_item,
    })),
    out_of_scope: open.map((point) => ({
      id: point.rule_id,
      label: point.label,
      category: point.category,
      question: point.question,
    })),
    vague: [...analysis.vague],
    counts: { ...analysis.counts },
    risk_score: analysis.risk_score,
    risk_band: analysis.risk_band,
    estimate: analysis.estimate,
    timeline_realism: timeline,
    requested_timeline:
      args.overrideDays !== null && args.overrideDays >= 1
        ? {
            label: `${Math.round(args.overrideDays)} days (manual target)`,
            days: Math.round(args.overrideDays),
            source: "manual",
          }
        : analysis.requested_timeline,
    client_questions: [...analysis.questions],
    checklist: checklist.map((item) => ({
      id: item.id,
      label: item.label,
      done: item.done,
    })),
  };
}

export function summarizePoints(
  points: Finding[],
): { confirmed: Finding[]; unclear: Finding[]; missing: Finding[] } {
  return {
    confirmed: points.filter((point) => point.status === "Confirmed"),
    unclear: points.filter((point) => point.status === "Unclear"),
    missing: points.filter((point) => point.status === "Missing"),
  };
}

export function groupByCategory<T extends { category: string }>(
  points: T[],
): Array<{ category: string; items: T[] }> {
  const order: string[] = [];
  const groups = new Map<string, T[]>();
  for (const point of points) {
    if (!groups.has(point.category)) {
      groups.set(point.category, []);
      order.push(point.category);
    }
    groups.get(point.category)!.push(point);
  }
  return order.map((category) => ({
    category,
    items: groups.get(category) ?? [],
  }));
}

export function vagueSource(entries: QuestionEntry[], detail: VagueDetail): string {
  return (
    entries.find((entry) => entry.source.includes(detail.word))?.source ??
    `Vague wording: “${detail.word}”`
  );
}

/* ------------------------- import normalization -------------------------- */

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function normalizeRiskBand(value: unknown, score: number): RiskBand {
  if (value === "Low" || value === "Moderate" || value === "High") return value;
  if (score >= 65) return "High";
  if (score >= 35) return "Moderate";
  return "Low";
}

function normalizeTimeline(value: unknown): TimelineRealism {
  const record =
    value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const status =
    record.status === "comfortable" ||
    record.status === "tight" ||
    record.status === "unrealistic" ||
    record.status === "unknown"
      ? record.status
      : "unknown";
  const estimateDays =
    typeof record.estimate_days === "number" ? record.estimate_days : 0;
  return {
    status,
    requested_days:
      typeof record.requested_days === "number" ? record.requested_days : null,
    requested_label:
      typeof record.requested_label === "string" ? record.requested_label : null,
    estimate_days: estimateDays,
    shortfall_days:
      typeof record.shortfall_days === "number" ? record.shortfall_days : 0,
    message: asString(
      record.message,
      "Timeline realism was not included in this imported snapshot.",
    ),
  };
}

export type ImportResult =
  | { ok: true; scope: ApprovedScope }
  | { ok: false; error: string };

export function normalizeImportedApprovedScope(value: unknown): ImportResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, error: "The file must contain a JSON object." };
  }
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1) {
    return {
      ok: false,
      error: "Only a version 1 approved scope snapshot can be imported.",
    };
  }
  if (!isProjectType(raw.project_type)) {
    return {
      ok: false,
      error: "The snapshot needs a valid project_type (ecommerce, landing_page or mobile_app).",
    };
  }
  const projectType = raw.project_type;
  const meta = PROJECT_META[projectType];
  const rawConfirmed = Array.isArray(raw.confirmed_items)
    ? raw.confirmed_items
    : [];
  const rawLines = asStringArray(raw.scope_lines);
  if (rawConfirmed.length === 0 && rawLines.length === 0) {
    return {
      ok: false,
      error:
        "The snapshot needs at least one confirmed item or scope line to compare against.",
    };
  }
  const confirmedItems: ApprovedScope["confirmed_items"] = [];
  for (const entry of rawConfirmed) {
    if (typeof entry === "string" && entry.trim()) {
      confirmedItems.push({
        id: entry.trim(),
        label: entry.trim(),
        category: "Deliverables",
        quote: null,
        effort_item: null,
      });
    } else if (entry && typeof entry === "object") {
      const item = entry as Record<string, unknown>;
      const label = asString(item.label) || asString(item.id);
      if (!label.trim()) continue;
      confirmedItems.push({
        id: asString(item.id, label),
        label,
        category: asString(item.category, "Deliverables"),
        quote: typeof item.quote === "string" ? item.quote : null,
        effort_item: typeof item.effort_item === "string" ? item.effort_item : null,
      });
    }
  }
  const rawOut = Array.isArray(raw.out_of_scope) ? raw.out_of_scope : [];
  const outOfScope: ApprovedScope["out_of_scope"] = [];
  for (const entry of rawOut) {
    if (entry && typeof entry === "object") {
      const item = entry as Record<string, unknown>;
      const label = asString(item.label) || asString(item.id);
      if (!label.trim()) continue;
      outOfScope.push({
        id: asString(item.id, label),
        label,
        category: asString(item.category, "Features"),
        question: typeof item.question === "string" ? item.question : null,
      });
    } else if (typeof entry === "string" && entry.trim()) {
      outOfScope.push({
        id: entry.trim(),
        label: entry.trim(),
        category: "Features",
        question: null,
      });
    }
  }
  const rawCounts =
    raw.counts && typeof raw.counts === "object"
      ? (raw.counts as Record<string, unknown>)
      : {};
  const counts: ReviewCounts = {
    confirmed:
      typeof rawCounts.confirmed === "number"
        ? rawCounts.confirmed
        : confirmedItems.length || rawLines.length,
    unclear: typeof rawCounts.unclear === "number" ? rawCounts.unclear : 0,
    missing: typeof rawCounts.missing === "number" ? rawCounts.missing : 0,
    total: typeof rawCounts.total === "number" ? rawCounts.total : 0,
  };
  if (counts.total === 0) counts.total = counts.confirmed + counts.unclear + counts.missing;

  const rawEstimate =
    raw.estimate && typeof raw.estimate === "object"
      ? (raw.estimate as Record<string, unknown>)
      : {};
  const rawTotals =
    rawEstimate.totals && typeof rawEstimate.totals === "object"
      ? (rawEstimate.totals as Record<string, unknown>)
      : {};
  const estimate: ApprovedScope["estimate"] = {
    currency: asString(rawEstimate.currency, "INR"),
    currency_symbol: asString(rawEstimate.currency_symbol, "₹"),
    rate_basis: asString(rawEstimate.rate_basis),
    lines: Array.isArray(rawEstimate.lines)
      ? (rawEstimate.lines.filter(
          (line) => line && typeof line === "object",
        ) as ApprovedScope["estimate"]["lines"])
      : [],
    totals: {
      hours: typeof rawTotals.hours === "number" ? rawTotals.hours : 0,
      days: typeof rawTotals.days === "number" ? rawTotals.days : 0,
      inr_min: typeof rawTotals.inr_min === "number" ? rawTotals.inr_min : 0,
      inr_max: typeof rawTotals.inr_max === "number" ? rawTotals.inr_max : 0,
    },
    disclaimer: asString(rawEstimate.disclaimer),
  };
  const riskScore =
    typeof raw.risk_score === "number"
      ? Math.max(0, Math.min(100, raw.risk_score))
      : 0;
  const clientQuestions = isStringArray(raw.client_questions)
    ? asStringArray(raw.client_questions)
    : [];
  const rawChecklist = Array.isArray(raw.checklist) ? raw.checklist : [];
  const checklist = rawChecklist
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object")
    .map((entry, index) => ({
      id: asString(entry.id, `item-${index}`),
      label: asString(entry.label),
      done: Boolean(entry.done),
    }))
    .filter((entry) => entry.label.trim().length > 0);
  const rawRequested =
    raw.requested_timeline && typeof raw.requested_timeline === "object"
      ? (raw.requested_timeline as Record<string, unknown>)
      : null;

  const scope: ApprovedScope = {
    version: 1,
    approved_at: asString(raw.approved_at, new Date().toISOString()),
    project_type: projectType,
    rulebook_label: asString(raw.rulebook_label, meta.label),
    client_name: asString(raw.client_name, "Client"),
    project_name: asString(raw.project_name, meta.shortLabel),
    brief_text: asString(raw.brief_text, asString(raw.text)),
    brief_summary: asString(raw.brief_summary),
    notes: asString(raw.notes),
    scope_lines: rawLines.length
      ? rawLines
      : confirmedItems.map((item) =>
          item.quote ? `${item.label}: ${item.quote}` : item.label,
        ),
    confirmed_items: confirmedItems,
    out_of_scope: outOfScope,
    vague: asStringArray(raw.vague),
    counts,
    risk_score: riskScore,
    risk_band: normalizeRiskBand(raw.risk_band, riskScore),
    estimate,
    timeline_realism: normalizeTimeline(raw.timeline_realism),
    requested_timeline:
      rawRequested &&
      typeof rawRequested.days === "number" &&
      typeof rawRequested.label === "string"
        ? {
            label: rawRequested.label,
            days: rawRequested.days,
            source: rawRequested.source === "manual" ? "manual" : "text",
          }
        : null,
    client_questions: clientQuestions,
    checklist,
  };
  return { ok: true, scope };
}

function isStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}
