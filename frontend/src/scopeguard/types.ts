export const PROJECT_TYPES = [
  "ecommerce",
  "landing_page",
  "mobile_app",
] as const;

export type ProjectType = (typeof PROJECT_TYPES)[number];

export const PROJECT_META: Record<
  ProjectType,
  { label: string; shortLabel: string; description: string }
> = {
  ecommerce: {
    label: "Ecommerce / Goods Marketplace",
    shortLabel: "Ecommerce",
    description:
      "Selling products online with catalog, UPI/card checkout, GST invoices, refunds, order emails and stock ownership.",
  },
  landing_page: {
    label: "Landing Page",
    shortLabel: "Landing Page",
    description:
      "One focused campaign or offer page with a clear conversion goal, lead form, content and analytics.",
  },
  mobile_app: {
    label: "Mobile App",
    shortLabel: "Mobile App",
    description:
      "Android/iOS app with core screens, accounts, backend/API, push notifications and store release.",
  },
};

export const FINDING_STATUSES = ["Confirmed", "Unclear", "Missing"] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export type EffortEntry = {
  label: string;
  hours: number;
  days: number;
  inr_min: number;
  inr_max: number;
};

export type EffortTable = {
  currency: string;
  currency_symbol: string;
  rate_basis: string;
  blended_rate_inr_per_hour?: number;
  baselines: Record<ProjectType, EffortEntry>;
  items: Record<string, EffortEntry>;
};

export type RuleItem = {
  id: string;
  label: string;
  category: string;
  question: string;
  keywords: string[];
  patterns?: string[];
  effort_item?: string;
  risk_weight: number;
};

export type Rulebook = {
  id: string;
  label: string;
  description: string;
  baseline_key: string;
  items: RuleItem[];
};

export type VagueTrigger = {
  word: string;
  why: string;
  question: string;
  risk_points: number;
};

export type ChangeItemDef = {
  id: string;
  label: string;
  category: string;
  keywords: string[];
  effort_item: string;
};

export type ScopeCheckConfig = {
  in_scope_markers: string[];
  out_of_scope_markers: string[];
  ambiguous_markers: string[];
  removal_markers: string[];
  change_items: ChangeItemDef[];
};

export type ScopePack = {
  version: string;
  product: string;
  currency: string;
  rulebooks: Record<ProjectType, Rulebook>;
  vague_triggers: VagueTrigger[];
  scope_check: ScopeCheckConfig;
  effort_table: EffortTable;
};

export type PackSectionKey =
  | "ecommerce"
  | "landing_page"
  | "mobile_app"
  | "vague_triggers"
  | "scope_check"
  | "effort_table";

export type Finding = {
  rule_id: string;
  label: string;
  category: string;
  status: FindingStatus;
  quote: string | null;
  reason: string;
  question: string | null;
  effort_item: string | null;
  risk_weight: number;
};

export type VagueDetail = {
  word: string;
  quote: string | null;
  why: string;
  question: string;
  risk_points: number;
};

export type EffortLine = {
  key: string;
  kind: "baseline" | "rule";
  label: string;
  hours: number;
  days: number;
  inr_min: number;
  inr_max: number;
  source_item?: string;
};

export type Estimate = {
  currency: string;
  currency_symbol: string;
  rate_basis: string;
  blended_rate_inr_per_hour?: number;
  lines: EffortLine[];
  totals: { hours: number; days: number; inr_min: number; inr_max: number };
  disclaimer: string;
};

export type TimelineStatus =
  | "comfortable"
  | "tight"
  | "unrealistic"
  | "unknown";

export type TimelineRealism = {
  status: TimelineStatus;
  requested_days: number | null;
  requested_label: string | null;
  estimate_days: number;
  shortfall_days: number;
  message: string;
};

export type RequestedTimeline = {
  label: string;
  days: number;
  source: "text" | "manual";
};

export type ReviewCounts = {
  confirmed: number;
  unclear: number;
  missing: number;
  total: number;
};

export type RiskBand = "Low" | "Moderate" | "High";

export type ScopeAnalysis = {
  engine: string;
  project_type: ProjectType;
  rulebook: { id: string; label: string; description: string };
  points: Finding[];
  vague: string[];
  vague_details: VagueDetail[];
  questions: string[];
  counts: ReviewCounts;
  risk_score: number;
  risk_band: RiskBand;
  risk_breakdown: {
    rulebase_component: number;
    vague_component: number;
    timeline_component: number;
  };
  estimate: Estimate;
  timeline_realism: TimelineRealism;
  requested_timeline: RequestedTimeline | null;
  budget_inr: number | null;
  pack_version: string;
};

export type BriefDraft = {
  clientName: string;
  projectName: string;
  notes: string;
};

export type ApprovedScope = {
  version: 1;
  approved_at: string;
  project_type: ProjectType;
  rulebook_label: string;
  client_name: string;
  project_name: string;
  brief_text: string;
  brief_summary: string;
  notes: string;
  scope_lines: string[];
  confirmed_items: Array<{
    id: string;
    label: string;
    category: string;
    quote: string | null;
    effort_item: string | null;
  }>;
  out_of_scope: Array<{
    id: string;
    label: string;
    category: string;
    question: string | null;
  }>;
  vague: string[];
  counts: ReviewCounts;
  risk_score: number;
  risk_band: RiskBand;
  estimate: Estimate;
  timeline_realism: TimelineRealism;
  requested_timeline: RequestedTimeline | null;
  client_questions: string[];
  checklist: Array<{ id: string; label: string; done: boolean }>;
};

export type ScopeChangeClassification = "in_scope" | "out_of_scope" | "unclear";

export type MatchedChangeItem = {
  id: string;
  label: string;
  category: string;
  effort_item: string;
  approved: boolean;
  quote: string | null;
};

export type ScopeChangeResult = {
  classification: ScopeChangeClassification;
  label: string;
  reason: string;
  matching_brief_line: string;
  quote: string | null;
  approved_scope_version: number | string;
  project_type: ProjectType;
  matched_items: MatchedChangeItem[];
  extra_hours: number;
  extra_days: number;
  extra_inr_min: number;
  extra_inr_max: number;
  estimate_delta: {
    hours: number;
    days: number;
    inr_min: number;
    inr_max: number;
    direction: "add" | "remove" | "none";
    currency: string;
    lines: EffortLine[];
  };
  reply: { whatsapp: string; email_subject: string; email: string };
  reply_whatsapp: string;
  reply_email: string;
};

export type ChangeCheckRecord = {
  id: string;
  checked_at: string;
  change_request: string;
  project_type: ProjectType;
  result: ScopeChangeResult;
};

export type PageKey = "intake" | "workspace" | "changes" | "rules";

export const PAGE_PATHS: Record<PageKey, string> = {
  intake: "/",
  workspace: "/workspace",
  changes: "/changes",
  rules: "/rules",
};

export function pageFromPath(pathname: string): PageKey {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/workspace") return "workspace";
  if (clean === "/changes") return "changes";
  if (clean === "/rules") return "rules";
  return "intake";
}

/* ----------------------------- runtime guards ---------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function isEffortEntry(value: unknown): value is EffortEntry {
  return (
    isRecord(value) &&
    typeof value.label === "string" &&
    isNumber(value.hours) &&
    isNumber(value.days) &&
    isNumber(value.inr_min) &&
    isNumber(value.inr_max)
  );
}

export function isProjectType(value: unknown): value is ProjectType {
  return (
    typeof value === "string" &&
    (PROJECT_TYPES as readonly string[]).includes(value)
  );
}

export function isScopePack(value: unknown): value is ScopePack {
  if (!isRecord(value)) return false;
  if (!isRecord(value.rulebooks) || !isRecord(value.effort_table)) return false;
  const rulebooks = value.rulebooks;
  const effort = value.effort_table;
  for (const type of PROJECT_TYPES) {
    const book = rulebooks[type];
    if (
      !isRecord(book) ||
      !Array.isArray(book.items) ||
      book.items.length === 0
    ) {
      return false;
    }
    if (
      book.items.some(
        (item) =>
          !isRecord(item) ||
          typeof item.id !== "string" ||
          typeof item.label !== "string" ||
          typeof item.category !== "string" ||
          typeof item.question !== "string" ||
          !isStringArray(item.keywords),
      )
    ) {
      return false;
    }
  }
  if (!isRecord(effort.baselines) || !isRecord(effort.items)) return false;
  for (const type of PROJECT_TYPES) {
    if (!isEffortEntry(effort.baselines[type])) return false;
  }
  if (Object.values(effort.items).some((entry) => !isEffortEntry(entry))) {
    return false;
  }
  if (
    !Array.isArray(value.vague_triggers) ||
    value.vague_triggers.some(
      (trigger) =>
        !isRecord(trigger) ||
        typeof trigger.word !== "string" ||
        typeof trigger.question !== "string",
    )
  ) {
    return false;
  }
  if (!isRecord(value.scope_check)) return false;
  const check = value.scope_check;
  if (
    !Array.isArray(check.change_items) ||
    check.change_items.some(
      (item) =>
        !isRecord(item) ||
        typeof item.id !== "string" ||
        typeof item.label !== "string" ||
        !isStringArray(item.keywords) ||
        typeof item.effort_item !== "string",
    )
  ) {
    return false;
  }
  for (const key of [
    "in_scope_markers",
    "out_of_scope_markers",
    "ambiguous_markers",
    "removal_markers",
  ]) {
    if (!isStringArray(check[key])) return false;
  }
  return true;
}

export function isScopeAnalysis(value: unknown): value is ScopeAnalysis {
  if (!isRecord(value)) return false;
  if (!isProjectType(value.project_type)) return false;
  if (!Array.isArray(value.points) || value.points.length === 0) return false;
  const pointsOk = value.points.every((point) => {
    if (!isRecord(point)) return false;
    return (
      typeof point.rule_id === "string" &&
      typeof point.label === "string" &&
      typeof point.category === "string" &&
      (point.status === "Confirmed" ||
        point.status === "Unclear" ||
        point.status === "Missing") &&
      (point.quote === null || typeof point.quote === "string") &&
      typeof point.reason === "string"
    );
  });
  if (!pointsOk) return false;
  if (!isRecord(value.counts) || !isRecord(value.estimate)) return false;
  if (!Array.isArray(value.estimate.lines) || !isRecord(value.estimate.totals)) {
    return false;
  }
  if (!isRecord(value.timeline_realism)) return false;
  if (
    value.timeline_realism.status !== "comfortable" &&
    value.timeline_realism.status !== "tight" &&
    value.timeline_realism.status !== "unrealistic" &&
    value.timeline_realism.status !== "unknown"
  ) {
    return false;
  }
  if (typeof value.risk_score !== "number" || !isRecord(value.rulebook)) {
    return false;
  }
  if (!Array.isArray(value.vague) || !Array.isArray(value.vague_details)) {
    return false;
  }
  return isStringArray(value.questions);
}

export function isApprovedScope(value: unknown): value is ApprovedScope {
  if (!isRecord(value)) return false;
  if (value.version !== 1) return false;
  if (!isProjectType(value.project_type)) return false;
  if (!Array.isArray(value.confirmed_items) && !Array.isArray(value.scope_lines)) {
    return false;
  }
  return true;
}

export function isScopeChangeResult(value: unknown): value is ScopeChangeResult {
  if (!isRecord(value)) return false;
  if (
    value.classification !== "in_scope" &&
    value.classification !== "out_of_scope" &&
    value.classification !== "unclear"
  ) {
    return false;
  }
  if (typeof value.reason !== "string" || !isRecord(value.reply)) {
    return false;
  }
  return (
    typeof value.reply.whatsapp === "string" &&
    typeof value.reply.email === "string" &&
    typeof value.matching_brief_line === "string" &&
    isNumber(value.extra_hours) &&
    isNumber(value.extra_days) &&
    isNumber(value.extra_inr_min) &&
    isNumber(value.extra_inr_max)
  );
}

export function isBriefDraft(value: unknown): value is BriefDraft {
  return (
    isRecord(value) &&
    typeof value.clientName === "string" &&
    typeof value.projectName === "string" &&
    typeof value.notes === "string"
  );
}
