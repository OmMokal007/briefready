import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  BookOpen,
  Calculator,
  Check,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Download,
  FileText,
  GitPullRequest,
  Info,
  ListChecks,
  MessagesSquare,
  Plus,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  ChangeCheckPanel,
} from "../ChangeCheckPanel";
import {
  ChecklistView,
  ClassificationBadge,
  CopyButton,
  DownloadButton,
  Panel,
  PrintButton,
  RiskRing,
  StatusPill,
  TimelineBadge,
} from "../components";
import {
  buildApprovedScope,
  buildChecklist,
  buildQuestionEntries,
  effectiveTimeline,
  formatDateTime,
  formatDays,
  formatHours,
  formatInrRange,
  formatNumber,
  groupByCategory,
  riskTone,
  timelineLabel,
  type ChecklistItem,
  type QuestionEntry,
} from "../model";
import {
  agreementMarkdown,
  briefMarkdown,
  changeReportMarkdown,
  checklistMarkdown,
  downloadJson,
  estimateMarkdown,
  printDocument,
  questionsMarkdown,
  reviewMarkdown,
  safeFilename,
} from "../markdown";
import {
  PROJECT_META,
  type ApprovedScope,
  type BriefDraft,
  type ChangeCheckRecord,
  type PageKey,
  type ScopeAnalysis,
  type ScopePack,
  type TimelineRealism,
} from "../types";

type TabKey =
  | "review"
  | "brief"
  | "checklist"
  | "questions"
  | "estimate"
  | "changes";

const TABS: Array<{
  key: TabKey;
  label: string;
  icon: typeof ScanText;
}> = [
  { key: "review", label: "Review", icon: ScanText },
  { key: "brief", label: "Brief", icon: FileText },
  { key: "checklist", label: "Checklist", icon: ListChecks },
  { key: "questions", label: "Client Questions", icon: MessagesSquare },
  { key: "estimate", label: "Estimate", icon: Calculator },
  { key: "changes", label: "Changes", icon: GitPullRequest },
];

function PrintSheet({
  analysis,
  draft,
  checklist,
  questions,
  timeline,
  approved,
}: {
  analysis: ScopeAnalysis;
  draft: BriefDraft;
  checklist: ChecklistItem[];
  questions: QuestionEntry[];
  timeline: TimelineRealism;
  approved: ApprovedScope | null;
}) {
  const project = draft.projectName.trim() || analysis.rulebook.label;
  const client = draft.clientName.trim() || "Client";
  const confirmed = analysis.points.filter((point) => point.status === "Confirmed");
  const unclear = analysis.points.filter((point) => point.status === "Unclear");
  const missing = analysis.points.filter((point) => point.status === "Missing");
  return (
    <div className="print-sheet">
      <header className="print-cover">
        <p className="print-brand">BriefReady</p>
        <h1>{project}</h1>
        <p className="print-subtitle">
          Scope pack · {PROJECT_META[analysis.project_type].label}
        </p>
        <dl className="print-meta">
          <div>
            <dt>Client</dt>
            <dd>{client}</dd>
          </div>
          <div>
            <dt>Generated</dt>
            <dd>{formatDateTime(new Date().toISOString())}</dd>
          </div>
          <div>
            <dt>Risk</dt>
            <dd>
              {analysis.risk_score}/100 ({analysis.risk_band})
            </dd>
          </div>
          <div>
            <dt>Counts</dt>
            <dd>
              {analysis.counts.confirmed} confirmed · {analysis.counts.unclear}{" "}
              unclear · {analysis.counts.missing} missing
            </dd>
          </div>
          <div>
            <dt>Indicative estimate</dt>
            <dd>
              {formatInrRange(
                analysis.estimate.totals.inr_min,
                analysis.estimate.totals.inr_max,
              )}{" "}
              · {formatHours(analysis.estimate.totals.hours)} · ~
              {formatDays(analysis.estimate.totals.days)}
            </dd>
          </div>
          <div>
            <dt>Timeline check</dt>
            <dd>
              {timelineLabel(timeline.status)} — {timeline.message}
            </dd>
          </div>
        </dl>
      </header>

      <section className="print-section">
        <h2>Project Brief</h2>
        <h3>Confirmed scope</h3>
        {confirmed.length === 0 ? (
          <p>No confirmed scope lines yet.</p>
        ) : (
          groupByCategory(confirmed).map((group) => (
            <div key={group.category} className="print-group">
              <h4>{group.category}</h4>
              <ul>
                {group.items.map((point) => (
                  <li key={point.rule_id}>
                    <strong>{point.label}</strong>
                    {point.quote ? ` — “${point.quote}”` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
        <h3>Unclear items — clarify before building</h3>
        {unclear.length === 0 ? (
          <p>None flagged.</p>
        ) : (
          <ul>
            {unclear.map((point) => (
              <li key={point.rule_id}>
                <strong>{point.label}</strong> — {point.reason}
                {point.quote ? ` “${point.quote}”` : ""}
                {point.question ? ` Ask: ${point.question}` : ""}
              </li>
            ))}
          </ul>
        )}
        <h3>Missing or out of scope for v1</h3>
        {missing.length === 0 ? (
          <p>None missing.</p>
        ) : (
          <ul>
            {missing.map((point) => (
              <li key={point.rule_id}>
                <strong>{point.label}</strong> ({point.category})
                {point.question ? ` — ${point.question}` : ""}
              </li>
            ))}
          </ul>
        )}
        {draft.notes.trim() && (
          <>
            <h3>Notes and assumptions</h3>
            <p className="print-pre">{draft.notes.trim()}</p>
          </>
        )}
      </section>

      <section className="print-section">
        <h2>Delivery Checklist</h2>
        <p>
          Progress: {checklist.filter((item) => item.done).length}/
          {checklist.length} complete
        </p>
        <h3>Scope coverage</h3>
        <ul className="print-checklist">
          {checklist
            .filter((item) => item.group === "scope")
            .map((item) => (
              <li key={item.id}>
                <span className="print-check">{item.done ? "✓" : ""}</span>
                {item.label}
              </li>
            ))}
        </ul>
        <h3>Delivery gates</h3>
        <ul className="print-checklist">
          {checklist
            .filter((item) => item.group === "delivery")
            .map((item) => (
              <li key={item.id}>
                <span className="print-check">{item.done ? "✓" : ""}</span>
                {item.label}
              </li>
            ))}
        </ul>
      </section>

      <section className="print-section">
        <h2>Client Questions</h2>
        {questions.length === 0 ? (
          <p>No open questions.</p>
        ) : (
          <ol>
            {questions.map((entry) => (
              <li key={entry.id}>
                <strong>{entry.text}</strong>
                <div className="print-source">Source: {entry.source}</div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="print-section">
        <h2>Effort &amp; Cost Estimate</h2>
        <p>{analysis.estimate.disclaimer}</p>
        <table className="print-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Basis</th>
              <th>Hours</th>
              <th>Days</th>
              <th>INR range</th>
            </tr>
          </thead>
          <tbody>
            {analysis.estimate.lines.map((line) => (
              <tr key={line.key}>
                <td>{line.label}</td>
                <td>{line.kind === "baseline" ? "Baseline" : "Confirmed rule"}</td>
                <td>{formatNumber(line.hours)}</td>
                <td>{formatNumber(line.days)}</td>
                <td>{formatInrRange(line.inr_min, line.inr_max)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>Total</td>
              <td>{formatNumber(analysis.estimate.totals.hours)}</td>
              <td>{formatNumber(analysis.estimate.totals.days)}</td>
              <td>
                {formatInrRange(
                  analysis.estimate.totals.inr_min,
                  analysis.estimate.totals.inr_max,
                )}
              </td>
            </tr>
          </tfoot>
        </table>
        <p>
          <strong>Timeline realism:</strong> {timelineLabel(timeline.status)} —{" "}
          {timeline.message}
        </p>
        <p className="print-source">
          Rate basis: {analysis.estimate.rate_basis}. Currency:{" "}
          {analysis.estimate.currency}.
        </p>
      </section>

      {approved && (
        <section className="print-section">
          <h2>Scope Agreement (v1)</h2>
          <p>
            <strong>Status:</strong> Approved v1 · {formatDateTime(approved.approved_at)}
          </p>
          <p>
            <strong>Client:</strong> {approved.client_name} ·{" "}
            <strong>Project:</strong> {approved.project_name} ·{" "}
            <strong>Type:</strong> {approved.rulebook_label}
          </p>
          <h3>1. Approved scope (v1)</h3>
          <ul>
            {approved.scope_lines.map((line, index) => (
              <li key={`${index}-${line}`}>{line}</li>
            ))}
          </ul>
          <h3>2. Out of scope / open items</h3>
          {approved.out_of_scope.length === 0 ? (
            <p>None recorded.</p>
          ) : (
            <ul>
              {approved.out_of_scope.map((item) => (
                <li key={item.id}>
                  {item.label} ({item.category})
                </li>
              ))}
            </ul>
          )}
          <h3>3. Effort, timeline and indicative fees</h3>
          <ul>
            <li>
              Effort: {formatHours(approved.estimate.totals.hours)} over
              approximately {formatDays(approved.estimate.totals.days)}.
            </li>
            <li>
              Indicative fee range:{" "}
              {formatInrRange(
                approved.estimate.totals.inr_min,
                approved.estimate.totals.inr_max,
              )}{" "}
              plus applicable GST.
            </li>
            <li>
              Timeline basis:{" "}
              {approved.timeline_realism.requested_label ?? "No deadline recorded"}{" "}
              against a {approved.timeline_realism.estimate_days}-day estimate.
            </li>
          </ul>
          <p>{approved.estimate.disclaimer}</p>
          <h3>4. Change control</h3>
          <p>
            Any follow-up request that is not listed in Section 1 is out of scope
            until both parties agree a written change request covering extra
            effort, fees and timeline impact. Clarifications that only restate
            Section 1 do not change the fee.
          </p>
          {approved.notes && (
            <>
              <h3>5. Notes and assumptions</h3>
              <p className="print-pre">{approved.notes}</p>
            </>
          )}
          <h3>Approval</h3>
          <table className="print-sign">
            <tbody>
              <tr>
                <th>Client</th>
                <th>Service provider</th>
              </tr>
              <tr>
                <td>Signature: ____________________</td>
                <td>Signature: ____________________</td>
              </tr>
              <tr>
                <td>Name: _______________________</td>
                <td>Name: _______________________</td>
              </tr>
              <tr>
                <td>Date: _______________________</td>
                <td>Date: _______________________</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

export function WorkspacePage({
  analysis,
  draft,
  checklistState,
  customQuestions,
  timelineOverrideDays,
  approvedScope,
  changeChecks,
  pack,
  packIsCustom,
  sourceText,
  onChangeDraft,
  onToggleCheck,
  onAddQuestion,
  onRemoveQuestion,
  onTimelineOverride,
  onApprove,
  onAddChangeCheck,
  onNavigate,
  onNotify,
}: {
  analysis: ScopeAnalysis | null;
  draft: BriefDraft;
  checklistState: Record<string, boolean>;
  customQuestions: string[];
  timelineOverrideDays: number | null;
  approvedScope: ApprovedScope | null;
  changeChecks: ChangeCheckRecord[];
  pack: ScopePack | null;
  packIsCustom: boolean;
  sourceText: string;
  onChangeDraft: (patch: Partial<BriefDraft>) => void;
  onToggleCheck: (id: string) => void;
  onAddQuestion: (raw: string) => void;
  onRemoveQuestion: (index: number) => void;
  onTimelineOverride: (days: number | null) => void;
  onApprove: (scope: ApprovedScope) => void;
  onAddChangeCheck: (record: ChangeCheckRecord) => void;
  onNavigate: (page: PageKey) => void;
  onNotify: (message: string, tone?: "good" | "neutral" | "bad") => void;
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("review");
  const [newQuestion, setNewQuestion] = useState("");
  const [overrideInput, setOverrideInput] = useState(
    timelineOverrideDays ? String(timelineOverrideDays) : "",
  );
  const [overrideError, setOverrideError] = useState("");
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    setOverrideInput(
      timelineOverrideDays !== null ? String(timelineOverrideDays) : "",
    );
    setOverrideError("");
  }, [timelineOverrideDays]);

  const timeline = useMemo(
    () =>
      analysis
        ? effectiveTimeline(analysis, timelineOverrideDays)
        : null,
    [analysis, timelineOverrideDays],
  );
  const checklistItems = useMemo(
    () => (analysis ? buildChecklist(analysis, checklistState) : []),
    [analysis, checklistState],
  );
  const questionEntries = useMemo(
    () => (analysis ? buildQuestionEntries(analysis, customQuestions) : []),
    [analysis, customQuestions],
  );

  if (!analysis || !timeline) {
    return (
      <div className="br-page">
        <section className="br-empty-state">
          <span className="br-empty-icon" aria-hidden="true">
            <ScanText />
          </span>
          <h2>No scope analysis in this session yet</h2>
          <p>
            Paste a client message on the intake page and pick a project type.
            BriefReady will build the review, brief, checklist, client questions
            and effort estimate here.
          </p>
          <div className="br-actions">
            <button
              type="button"
              className="br-button br-button-primary"
              onClick={() => onNavigate("intake")}
            >
              Go to intake
              <ArrowRight aria-hidden="true" />
            </button>
            <button
              type="button"
              className="br-button br-button-quiet"
              onClick={() => onNavigate("rules")}
            >
              <BookOpen aria-hidden="true" /> Inspect rulebooks
            </button>
          </div>
        </section>
      </div>
    );
  }

  const projectName = draft.projectName.trim() || analysis.rulebook.label;
  const clientName = draft.clientName.trim() || "Client";
  const fileBase = safeFilename(projectName, "scope");
  const tone = riskTone(analysis.risk_band);

  const briefMd = briefMarkdown(analysis, draft, timeline);
  const checklistMd = checklistMarkdown(analysis, draft, checklistItems);
  const questionsMd = questionsMarkdown(analysis, draft, questionEntries);
  const estimateMd = estimateMarkdown(analysis, draft, timeline);
  const agreementMd = approvedScope ? agreementMarkdown(approvedScope) : "";
  const reviewMd = reviewMarkdown(analysis, sourceText);

  const doneCount = checklistItems.filter((item) => item.done).length;
  const confirmed = analysis.points.filter((point) => point.status === "Confirmed");
  const unclear = analysis.points.filter((point) => point.status === "Unclear");
  const missing = analysis.points.filter((point) => point.status === "Missing");

  function openApproveDialog() {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }

  function confirmApprove() {
    if (!analysis || !timeline) return;
    const scope = buildApprovedScope({
      analysis,
      sourceText,
      draft,
      checklist: checklistItems,
      timeline,
      overrideDays: timelineOverrideDays,
    });
    onApprove(scope);
    dialogRef.current?.close();
  }

  function submitQuestion(event: FormEvent) {
    event.preventDefault();
    if (!newQuestion.trim()) return;
    onAddQuestion(newQuestion);
    setNewQuestion("");
  }

  function applyOverride() {
    const parsed = Number(overrideInput);
    if (
      !overrideInput.trim() ||
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < 1 ||
      parsed > 3650
    ) {
      setOverrideError("Enter a whole number of days between 1 and 3,650.");
      return;
    }
    setOverrideError("");
    onTimelineOverride(parsed);
  }

  function clearOverride() {
    setOverrideError("");
    onTimelineOverride(null);
  }

  return (
    <>
      <div className="br-page">
        <div className="ws-hero">
          <div className="ws-hero-main">
            <div className="ws-title-block">
              <div>
                <p className="br-step-label">
                  {PROJECT_META[analysis.project_type].shortLabel} · Scope review
                </p>
                <h2>{projectName}</h2>
                <p className="br-helper-text">
                  {clientName} · {analysis.rulebook.label} ·{" "}
                  {Array.from(sourceText).length.toLocaleString("en-IN")} characters
                </p>
              </div>
              <div className="br-actions ws-hero-actions">
                <PrintButton label="Print / Save PDF" />
                <button
                  type="button"
                  className="br-button br-button-primary"
                  onClick={openApproveDialog}
                >
                  <ShieldCheck aria-hidden="true" />
                  {approvedScope ? "Re-approve Scope (v1)" : "Approve Scope (v1)"}
                </button>
              </div>
            </div>
            <div className="ws-stat-row">
              <button
                type="button"
                className="ws-stat-card ws-stat-confirmed"
                onClick={() => setActiveTab("review")}
              >
                <span className="ws-stat-icon" aria-hidden="true">
                  <CircleCheck />
                </span>
                <span>
                  <strong>{analysis.counts.confirmed}</strong>
                  <small>Confirmed</small>
                </span>
              </button>
              <button
                type="button"
                className="ws-stat-card ws-stat-unclear"
                onClick={() => setActiveTab("review")}
              >
                <span className="ws-stat-icon" aria-hidden="true">
                  <CircleHelp />
                </span>
                <span>
                  <strong>{analysis.counts.unclear}</strong>
                  <small>Unclear</small>
                </span>
              </button>
              <button
                type="button"
                className="ws-stat-card ws-stat-missing"
                onClick={() => setActiveTab("review")}
              >
                <span className="ws-stat-icon" aria-hidden="true">
                  <CircleDashed />
                </span>
                <span>
                  <strong>{analysis.counts.missing}</strong>
                  <small>Missing</small>
                </span>
              </button>
              <div className="ws-stat-card ws-stat-estimate">
                <span className="ws-stat-icon" aria-hidden="true">
                  <Calculator />
                </span>
                <span>
                  <strong>
                    {formatInrRange(
                      analysis.estimate.totals.inr_min,
                      analysis.estimate.totals.inr_max,
                    )}
                  </strong>
                  <small>
                    Indicative · {formatHours(analysis.estimate.totals.hours)} ·{" "}
                    {formatDays(analysis.estimate.totals.days)}
                  </small>
                </span>
              </div>
            </div>
          </div>

          <div className={`ws-risk-card ws-tone-${tone}`}>
            <div className="ws-risk-head">
              <div>
                <p className="br-step-label">Risk meter</p>
                <h3>{analysis.risk_band} risk</h3>
              </div>
              <RiskRing score={analysis.risk_score} band={analysis.risk_band} compact />
            </div>
            <ul className="ws-breakdown">
              <li>
                <span>Rulebook gaps</span>
                <strong>{analysis.risk_breakdown.rulebase_component}</strong>
              </li>
              <li>
                <span>Vague wording</span>
                <strong>{analysis.risk_breakdown.vague_component}</strong>
              </li>
              <li>
                <span>Timeline pressure</span>
                <strong>{analysis.risk_breakdown.timeline_component}</strong>
              </li>
            </ul>
            <p className="br-helper-text">
              Weighted from missing/unclear rules, vague triggers and timeline
              overrun. Capped at 0–100.
            </p>
          </div>

          <div className="ws-timeline-card">
            <div className="ws-timeline-head">
              <p className="br-step-label">Timeline realism</p>
              <TimelineBadge timeline={timeline} />
            </div>
            <p className="ws-timeline-message">{timeline.message}</p>
            <div className="ws-timeline-stats">
              <div>
                <span>Client target</span>
                <strong>
                  {timeline.requested_days !== null
                    ? `${timeline.requested_days} days`
                    : "Not found"}
                </strong>
              </div>
              <div>
                <span>Effort table</span>
                <strong>{timeline.estimate_days} days</strong>
              </div>
              <div>
                <span>Shortfall</span>
                <strong>
                  {timeline.shortfall_days > 0
                    ? `${timeline.shortfall_days} days`
                    : "None"}
                </strong>
              </div>
            </div>
            <button
              type="button"
              className="br-text-button"
              onClick={() => setActiveTab("estimate")}
            >
              Adjust target timeline
              <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </div>

        {approvedScope && (
          <div className="br-banner br-banner-good">
            <div className="br-banner-icon" aria-hidden="true">
              <ShieldCheck />
            </div>
            <div className="br-banner-copy">
              <strong>Scope Agreement v1 is approved</strong>
              <p>
                Approved {formatDateTime(approvedScope.approved_at)} ·{" "}
                {approvedScope.confirmed_items.length} confirmed items · stored
                only in this browser session.
              </p>
            </div>
            <div className="br-actions">
              <DownloadButton
                filename={`${fileBase}-scope-agreement-v1.md`}
                content={agreementMd}
                label="Agreement .md"
                compact
              />
              <button
                type="button"
                className="br-button br-button-primary br-button-compact"
                onClick={() => setActiveTab("changes")}
              >
                Guard changes
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div className="ws-tabs" role="tablist" aria-label="Workspace sections">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const count =
              tab.key === "questions"
                ? questionEntries.length
                : tab.key === "changes"
                  ? changeChecks.length
                  : null;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                className={`ws-tab ${activeTab === tab.key ? "is-active" : ""}`}
                onClick={() => setActiveTab(tab.key)}
              >
                <Icon aria-hidden="true" />
                <span>{tab.label}</span>
                {count !== null && count > 0 && (
                  <span className="ws-tab-count">{count}</span>
                )}
              </button>
            );
          })}
        </div>

        {activeTab === "review" && (
          <div className="ws-tab-panel" role="tabpanel" aria-label="Review">
            <div className="ws-tab-toolbar">
              <div>
                <h2 className="br-panel-title">Rulebook findings</h2>
                <p className="br-helper-text">
                  Every Confirmed or Unclear finding quotes your original client
                  message verbatim. Missing items have no quote.
                </p>
              </div>
              <div className="br-actions">
                <CopyButton text={reviewMd} label="Copy findings" />
                <DownloadButton
                  filename={`${fileBase}-scope-review.md`}
                  content={reviewMd}
                  label="Download findings"
                />
                <PrintButton />
              </div>
            </div>

            <div className="ws-review-grid">
              <div className="br-stack">
                {groupByCategory(analysis.points).map((group) => (
                  <Panel
                    key={group.category}
                    className="br-finding-group"
                    title={group.category}
                    subtitle={`${group.items.filter((item) => item.status === "Confirmed").length}/${group.items.length} confirmed`}
                  >
                    <ul className="br-finding-list">
                      {group.items.map((point) => (
                        <li
                          key={point.rule_id}
                          className={`br-finding br-finding-${point.status.toLowerCase()}`}
                        >
                          <div className="br-finding-head">
                            <div className="br-finding-title">
                              <StatusPill status={point.status} />
                              <h3>{point.label}</h3>
                            </div>
                            <span className="br-risk-weight">
                              weight {point.risk_weight}
                            </span>
                          </div>
                          <p className="br-finding-reason">{point.reason}</p>
                          {point.quote && (
                            <blockquote className="br-quote">
                              <span>Verbatim quote</span>“{point.quote}”
                            </blockquote>
                          )}
                          {point.status !== "Confirmed" && point.question && (
                            <p className="br-finding-question">
                              <CircleHelp aria-hidden="true" />
                              {point.question}
                            </p>
                          )}
                          {point.effort_item && point.status === "Confirmed" && (
                            <p className="br-finding-meta">
                              Effort line: {point.effort_item}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Panel>
                ))}
              </div>

              <aside className="br-stack ws-review-side">
                <Panel
                  title="Vague wording"
                  subtitle={`${analysis.vague_details.length} trigger${analysis.vague_details.length === 1 ? "" : "s"} found`}
                >
                  {analysis.vague_details.length === 0 ? (
                    <p className="br-helper-text">
                      No vague trigger words from the rulebook appeared in this
                      brief.
                    </p>
                  ) : (
                    <ul className="br-vague-list">
                      {analysis.vague_details.map((detail) => (
                        <li key={detail.word} className="br-vague-item">
                          <div className="br-vague-head">
                            <span className="br-word-chip br-word-chip-strong">
                              {detail.word}
                            </span>
                            <span className="br-risk-weight">
                              +{detail.risk_points} risk
                            </span>
                          </div>
                          <p>{detail.why}</p>
                          {detail.quote && (
                            <blockquote className="br-quote">
                              “{detail.quote}”
                            </blockquote>
                          )}
                          <p className="br-vague-question">
                            Ask: {detail.question}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Panel>
                <Panel title="Next steps">
                  <ol className="br-next-list">
                    <li>
                      <button
                        type="button"
                        className="br-link-button"
                        onClick={() => setActiveTab("questions")}
                      >
                        Send client questions
                      </button>{" "}
                      to close {analysis.counts.unclear + analysis.counts.missing}{" "}
                      open items.
                    </li>
                    <li>
                      <button
                        type="button"
                        className="br-link-button"
                        onClick={() => setActiveTab("estimate")}
                      >
                        Check the estimate and timeline
                      </button>{" "}
                      against the effort table.
                    </li>
                    <li>
                      <button
                        type="button"
                        className="br-link-button"
                        onClick={() => setActiveTab("changes")}
                      >
                        Approve Scope (v1)
                      </button>{" "}
                      so follow-ups can be guarded.
                    </li>
                  </ol>
                </Panel>
              </aside>
            </div>
          </div>
        )}

        {activeTab === "brief" && (
          <div className="ws-tab-panel" role="tabpanel" aria-label="Project brief">
            <div className="ws-tab-toolbar">
              <div>
                <h2 className="br-panel-title">Project brief</h2>
                <p className="br-helper-text">
                  Editable client and project labels plus notes; the scope text
                  itself is generated from confirmed quotes.
                </p>
              </div>
              <div className="br-actions">
                <CopyButton text={briefMd} label="Copy brief" />
                <DownloadButton
                  filename={`${fileBase}-project-brief.md`}
                  content={briefMd}
                  label="Download brief"
                />
                <PrintButton />
              </div>
            </div>

            <div className="br-brief-layout">
              <Panel title="Brief details" className="br-brief-form">
                <div className="br-form-grid">
                  <label className="br-field">
                    <span className="br-field-label">Client name</span>
                    <input
                      type="text"
                      className="br-input"
                      value={draft.clientName}
                      onChange={(event) =>
                        onChangeDraft({ clientName: event.target.value })
                      }
                      placeholder="e.g. Priya Sharma"
                      maxLength={120}
                    />
                  </label>
                  <label className="br-field">
                    <span className="br-field-label">Project name</span>
                    <input
                      type="text"
                      className="br-input"
                      value={draft.projectName}
                      onChange={(event) =>
                        onChangeDraft({ projectName: event.target.value })
                      }
                      placeholder={analysis.rulebook.label}
                      maxLength={160}
                    />
                  </label>
                </div>
                <label className="br-field">
                  <span className="br-field-label">Notes and assumptions</span>
                  <textarea
                    className="br-textarea"
                    rows={6}
                    value={draft.notes}
                    onChange={(event) =>
                      onChangeDraft({ notes: event.target.value })
                    }
                    placeholder="Assumptions, exclusions, payment terms or anything agreed outside the rulebook..."
                  />
                  <span className="br-field-hint">
                    These notes flow into the Brief, the Scope Agreement and all
                    Markdown/PDF exports.
                  </span>
                </label>
              </Panel>

              <article className="br-paper br-brief-doc">
                <header className="br-paper-head">
                  <p className="br-step-label">BriefReady brief</p>
                  <h2>Project Brief — {projectName}</h2>
                  <p>
                    {clientName} · {PROJECT_META[analysis.project_type].label}
                  </p>
                </header>
                <div className="br-paper-meta">
                  <span>
                    Risk <strong>{analysis.risk_score}/100</strong> (
                    {analysis.risk_band})
                  </span>
                  <span>
                    Timeline <strong>{timelineLabel(timeline.status)}</strong>
                  </span>
                  <span>
                    Indicative{" "}
                    <strong>
                      {formatInrRange(
                        analysis.estimate.totals.inr_min,
                        analysis.estimate.totals.inr_max,
                      )}
                    </strong>
                  </span>
                </div>

                <section className="br-paper-section">
                  <h3>Confirmed scope</h3>
                  {confirmed.length === 0 ? (
                    <p className="br-helper-text">No confirmed scope lines yet.</p>
                  ) : (
                    groupByCategory(confirmed).map((group) => (
                      <div key={group.category} className="br-brief-group">
                        <h4>{group.category}</h4>
                        <ul>
                          {group.items.map((point) => (
                            <li key={point.rule_id}>
                              <strong>{point.label}</strong>
                              {point.quote ? ` — “${point.quote}”` : ""}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))
                  )}
                </section>

                <section className="br-paper-section">
                  <h3>Unclear items — clarify before building</h3>
                  {unclear.length === 0 ? (
                    <p className="br-helper-text">None flagged.</p>
                  ) : (
                    <ul>
                      {unclear.map((point) => (
                        <li key={point.rule_id}>
                          <strong>{point.label}</strong>: {point.reason}
                          {point.quote ? ` “${point.quote}”` : ""}
                          {point.question && (
                            <div className="br-brief-question">
                              Ask: {point.question}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="br-paper-section">
                  <h3>Missing or out of scope for v1</h3>
                  {missing.length === 0 ? (
                    <p className="br-helper-text">None missing.</p>
                  ) : (
                    <ul>
                      {missing.map((point) => (
                        <li key={point.rule_id}>
                          <strong>{point.label}</strong> ({point.category})
                          {point.question && (
                            <div className="br-brief-question">
                              Ask: {point.question}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {analysis.vague_details.length > 0 && (
                  <section className="br-paper-section">
                    <h3>Vague wording still to define</h3>
                    <ul>
                      {analysis.vague_details.map((detail) => (
                        <li key={detail.word}>
                          <strong>“{detail.word}”</strong>: {detail.why}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {draft.notes.trim() && (
                  <section className="br-paper-section">
                    <h3>Notes and assumptions</h3>
                    <p className="br-pre-wrap">{draft.notes.trim()}</p>
                  </section>
                )}
              </article>
            </div>
          </div>
        )}

        {activeTab === "checklist" && (
          <div className="ws-tab-panel" role="tabpanel" aria-label="Checklist">
            <div className="ws-tab-toolbar">
              <div>
                <h2 className="br-panel-title">Delivery checklist</h2>
                <p className="br-helper-text">
                  {doneCount} of {checklistItems.length} complete ·{" "}
                  {checklistItems.filter((item) => item.group === "scope").length}{" "}
                  scope checks and{" "}
                  {checklistItems.filter((item) => item.group === "delivery").length}{" "}
                  delivery gates. Progress is kept in this browser session.
                </p>
              </div>
              <div className="br-actions">
                <CopyButton text={checklistMd} label="Copy checklist" />
                <DownloadButton
                  filename={`${fileBase}-delivery-checklist.md`}
                  content={checklistMd}
                  label="Download checklist"
                />
                <PrintButton />
              </div>
            </div>

            <Panel className="br-checklist-panel">
              <div className="br-progress-row">
                <progress
                  className="br-progress"
                  value={doneCount}
                  max={Math.max(1, checklistItems.length)}
                  aria-label="Checklist progress"
                />
                <span>
                  {Math.round((doneCount / Math.max(1, checklistItems.length)) * 100)}%
                </span>
              </div>
              <ChecklistView items={checklistItems} onToggle={onToggleCheck} />
            </Panel>
          </div>
        )}

        {activeTab === "questions" && (
          <div className="ws-tab-panel" role="tabpanel" aria-label="Client questions">
            <div className="ws-tab-toolbar">
              <div>
                <h2 className="br-panel-title">Client questions</h2>
                <p className="br-helper-text">
                  Generated from missing rules, unclear wording and vague
                  triggers — capped at 12 generated questions, plus your own.
                </p>
              </div>
              <div className="br-actions">
                <CopyButton
                  text={questionEntries
                    .map((entry, index) => `${index + 1}. ${entry.text}`)
                    .join("\n")}
                  label="Copy all questions"
                />
                <DownloadButton
                  filename={`${fileBase}-client-questions.md`}
                  content={questionsMd}
                  label="Download questions"
                />
                <PrintButton />
              </div>
            </div>

            <Panel className="br-questions-panel">
              {questionEntries.length === 0 ? (
                <p className="br-helper-text">
                  No open questions right now. You can still add your own below.
                </p>
              ) : (
                <ol className="br-question-list">
                  {questionEntries.map((entry) => (
                    <li key={entry.id} className="br-question-item">
                      <div className="br-question-main">
                        <span className={`br-question-kind br-kind-${entry.kind}`}>
                          {entry.kind === "missing"
                            ? "Missing"
                            : entry.kind === "unclear"
                              ? "Unclear"
                              : entry.kind === "vague"
                                ? "Vague word"
                                : "Custom"}
                        </span>
                        <p className="br-question-text">{entry.text}</p>
                        <span className="br-question-source">
                          Source: {entry.source}
                        </span>
                      </div>
                      <div className="br-actions">
                        <CopyButton text={entry.text} label="Copy" compact />
                        {entry.kind === "custom" && (
                          <button
                            type="button"
                            className="br-icon-button br-icon-button-small"
                            aria-label="Remove custom question"
                            onClick={() =>
                              onRemoveQuestion(Number(entry.id.split("-")[1]))
                            }
                          >
                            <X aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}

              <form className="br-add-question" onSubmit={submitQuestion}>
                <label className="br-field-label" htmlFor="br-new-question">
                  Add your own question
                </label>
                <div className="br-input-row">
                  <input
                    id="br-new-question"
                    type="text"
                    className="br-input"
                    value={newQuestion}
                    onChange={(event) => setNewQuestion(event.target.value)}
                    placeholder="e.g. Which payment gateway account should we use?"
                    maxLength={240}
                  />
                  <button
                    type="submit"
                    className="br-button br-button-primary"
                    disabled={!newQuestion.trim()}
                  >
                    <Plus aria-hidden="true" /> Add question
                  </button>
                </div>
              </form>
            </Panel>
          </div>
        )}

        {activeTab === "estimate" && (
          <div className="ws-tab-panel" role="tabpanel" aria-label="Estimate">
            <div className="ws-tab-toolbar">
              <div>
                <h2 className="br-panel-title">Effort &amp; cost estimate</h2>
                <p className="br-helper-text">
                  Built from the baseline plus confirmed effort lines in the
                  India-first effort table. Unclear and missing items are
                  excluded until confirmed.
                </p>
              </div>
              <div className="br-actions">
                <CopyButton text={estimateMd} label="Copy estimate" />
                <DownloadButton
                  filename={`${fileBase}-effort-estimate.md`}
                  content={estimateMd}
                  label="Download estimate"
                />
                <PrintButton />
              </div>
            </div>

            <div className="br-estimate-layout">
              <div className="br-stack">
                <Panel
                  title="Effort lines"
                  subtitle={`${analysis.estimate.rate_basis} · ${analysis.estimate.currency}`}
                >
                  <div className="br-table-wrap">
                    <table className="br-table">
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th>Basis</th>
                          <th className="br-num">Hours</th>
                          <th className="br-num">Days</th>
                          <th className="br-num">INR range</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analysis.estimate.lines.map((line) => (
                          <tr key={line.key}>
                            <td>
                              <strong>{line.label}</strong>
                              <small>{line.key}</small>
                            </td>
                            <td>
                              {line.kind === "baseline" ? (
                                <span className="br-chip">Baseline</span>
                              ) : (
                                <span className="br-chip br-chip-good">
                                  Confirmed rule
                                </span>
                              )}
                            </td>
                            <td className="br-num">{formatNumber(line.hours)}</td>
                            <td className="br-num">{formatNumber(line.days)}</td>
                            <td className="br-num">
                              {formatInrRange(line.inr_min, line.inr_max)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={2}>Total</td>
                          <td className="br-num">
                            {formatNumber(analysis.estimate.totals.hours)}
                          </td>
                          <td className="br-num">
                            {formatNumber(analysis.estimate.totals.days)}
                          </td>
                          <td className="br-num">
                            {formatInrRange(
                              analysis.estimate.totals.inr_min,
                              analysis.estimate.totals.inr_max,
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <p className="br-disclaimer">
                    <Info aria-hidden="true" />
                    {analysis.estimate.disclaimer}
                  </p>
                </Panel>
              </div>

              <aside className="br-stack">
                <Panel title="Timeline realism">
                  <div className="br-timeline-panel">
                    <div className="br-timeline-panel-head">
                      <TimelineBadge timeline={timeline} />
                      {typeof analysis.estimate.blended_rate_inr_per_hour ===
                        "number" && (
                        <span className="br-helper-text">
                          ₹
                          {formatNumber(
                            analysis.estimate.blended_rate_inr_per_hour,
                          )}
                          /hour reference
                        </span>
                      )}
                    </div>
                    <p className="ws-timeline-message">{timeline.message}</p>
                    <dl className="br-facts">
                      <div>
                        <dt>Requested target</dt>
                        <dd>
                          {timeline.requested_label ?? "Not found in brief"}
                          {timeline.requested_days !== null
                            ? ` (${timeline.requested_days} days)`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt>Parsed from brief</dt>
                        <dd>
                          {analysis.requested_timeline
                            ? `${analysis.requested_timeline.label} (${analysis.requested_timeline.days} days)`
                            : "No deadline phrase found"}
                        </dd>
                      </div>
                      <div>
                        <dt>Effort estimate</dt>
                        <dd>{timeline.estimate_days} days</dd>
                      </div>
                      <div>
                        <dt>Shortfall</dt>
                        <dd>
                          {timeline.shortfall_days > 0
                            ? `${timeline.shortfall_days} days`
                            : "None"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </Panel>

                <Panel
                  title="Override client target"
                  subtitle="Test a different deadline without changing the brief text."
                >
                  <label className="br-field-label" htmlFor="br-override-days">
                    Target timeline (working days)
                  </label>
                  <div className="br-input-row">
                    <input
                      id="br-override-days"
                      type="number"
                      className="br-input"
                      min={1}
                      max={3650}
                      step={1}
                      value={overrideInput}
                      onChange={(event) => {
                        setOverrideInput(event.target.value);
                        setOverrideError("");
                      }}
                      placeholder={
                        analysis.requested_timeline
                          ? String(analysis.requested_timeline.days)
                          : "e.g. 21"
                      }
                    />
                    <button
                      type="button"
                      className="br-button br-button-primary"
                      onClick={applyOverride}
                    >
                      Apply target
                    </button>
                  </div>
                  {overrideError && (
                    <p className="br-field-error" role="alert">
                      {overrideError}
                    </p>
                  )}
                  <div className="br-actions br-override-actions">
                    <button
                      type="button"
                      className="br-button br-button-quiet br-button-compact"
                      onClick={clearOverride}
                      disabled={timelineOverrideDays === null}
                    >
                      Use parsed deadline
                    </button>
                    {timelineOverrideDays !== null && (
                      <span className="br-chip br-chip-warn">
                        Manual override: {timelineOverrideDays} days
                      </span>
                    )}
                  </div>
                  <p className="br-helper-text">
                    The override updates the timeline badge, risk score context
                    for exports, Scope Agreement and print view. Risk score
                    itself stays as analysed.
                  </p>
                </Panel>
              </aside>
            </div>
          </div>
        )}

        {activeTab === "changes" && (
          <div className="ws-tab-panel" role="tabpanel" aria-label="Changes">
            {approvedScope ? (
              <>
                <div className="ws-tab-toolbar">
                  <div>
                    <h2 className="br-panel-title">Scope Agreement v1 &amp; change guard</h2>
                    <p className="br-helper-text">
                      Follow-up requests are classified against the approved
                      snapshot. Nothing is sent anywhere until you copy a reply.
                    </p>
                  </div>
                  <div className="br-actions">
                    <CopyButton text={agreementMd} label="Copy agreement" />
                    <DownloadButton
                      filename={`${fileBase}-scope-agreement-v1.md`}
                      content={agreementMd}
                      label="Download agreement"
                    />
                    <PrintButton />
                  </div>
                </div>

                <div className="br-changes-layout">
                  <div className="br-stack">
                    <Panel
                      title="Approved v1 snapshot"
                      subtitle={`Locked ${formatDateTime(approvedScope.approved_at)} · ${approvedScope.confirmed_items.length} confirmed items`}
                      actions={
                        <>
                          <button
                            type="button"
                            className="br-button br-button-quiet br-button-compact"
                            onClick={() =>
                              downloadJson(
                                `${fileBase}-approved-scope-v1.json`,
                                approvedScope,
                              )
                            }
                          >
                            <Download aria-hidden="true" /> Export v1 JSON
                          </button>
                          <button
                            type="button"
                            className="br-button br-button-quiet br-button-compact"
                            onClick={() => onNavigate("changes")}
                          >
                            Open full page
                            <ArrowRight aria-hidden="true" />
                          </button>
                        </>
                      }
                    >
                      <div className="br-agreement-summary">
                        <div className="br-agreement-head">
                          <div>
                            <p className="br-step-label">Scope Agreement (v1)</p>
                            <h3>{approvedScope.project_name}</h3>
                            <p className="br-helper-text">
                              {approvedScope.client_name} ·{" "}
                              {approvedScope.rulebook_label}
                            </p>
                          </div>
                          <span className="br-chip br-chip-good">
                            <ShieldCheck aria-hidden="true" /> Approved v1
                          </span>
                        </div>
                        <dl className="br-facts">
                          <div>
                            <dt>Indicative estimate</dt>
                            <dd>
                              {formatInrRange(
                                approvedScope.estimate.totals.inr_min,
                                approvedScope.estimate.totals.inr_max,
                              )}{" "}
                              · {formatHours(approvedScope.estimate.totals.hours)}{" "}
                              · ~{formatDays(approvedScope.estimate.totals.days)}
                            </dd>
                          </div>
                          <div>
                            <dt>Timeline check</dt>
                            <dd>
                              {timelineLabel(
                                approvedScope.timeline_realism.status,
                              )}{" "}
                              — {approvedScope.timeline_realism.message}
                            </dd>
                          </div>
                          <div>
                            <dt>Excluded / open items</dt>
                            <dd>{approvedScope.out_of_scope.length} recorded</dd>
                          </div>
                        </dl>
                        <details className="br-details">
                          <summary>View approved scope lines</summary>
                          <ul className="br-approved-lines">
                            {approvedScope.scope_lines.map((line, index) => (
                              <li key={`${index}-${line}`}>{line}</li>
                            ))}
                          </ul>
                        </details>
                        <div className="br-actions">
                          <button
                            type="button"
                            className="br-button br-button-quiet br-button-compact"
                            onClick={() => {
                              downloadJson(
                                `${fileBase}-approved-scope-v1.json`,
                                approvedScope,
                              );
                            }}
                          >
                            <Download aria-hidden="true" /> Download JSON
                          </button>
                          <button
                            type="button"
                            className="br-button br-button-quiet br-button-compact"
                            onClick={printDocument}
                          >
                            Print agreement / PDF
                          </button>
                        </div>
                      </div>
                    </Panel>

                    <Panel
                      title="Check a follow-up against v1"
                      subtitle="In scope, out of scope or unclear — with matching brief line, effort delta and reply drafts."
                    >
                      <ChangeCheckPanel
                        approvedScope={approvedScope}
                        pack={pack}
                        packIsCustom={packIsCustom}
                        onResult={onAddChangeCheck}
                        onNotify={onNotify}
                      />
                    </Panel>
                  </div>

                  <aside className="br-stack">
                    <Panel
                      title="Change history"
                      subtitle={`${changeChecks.length} check${changeChecks.length === 1 ? "" : "s"} stored in this session`}
                    >
                      {changeChecks.length === 0 ? (
                        <p className="br-helper-text">
                          No follow-up messages checked yet. Run one on the left
                          and it will be listed here with downloadable replies.
                        </p>
                      ) : (
                        <ul className="br-history-list">
                          {changeChecks.map((record) => (
                            <li key={record.id} className="br-history-item">
                              <div className="br-history-head">
                                <ClassificationBadge
                                  classification={record.result.classification}
                                  label={record.result.label}
                                />
                                <time dateTime={record.checked_at}>
                                  {formatDateTime(record.checked_at)}
                                </time>
                              </div>
                              <p className="br-history-request">
                                “{record.change_request.trim()}”
                              </p>
                              <p className="br-history-meta">
                                Extra {formatHours(record.result.extra_hours)} ·{" "}
                                {formatInrRange(
                                  record.result.extra_inr_min,
                                  record.result.extra_inr_max,
                                )}
                              </p>
                              <div className="br-actions">
                                <CopyButton
                                  text={record.result.reply.whatsapp}
                                  label="Copy reply"
                                  compact
                                />
                                <DownloadButton
                                  filename={`scope-change-${record.id.slice(0, 8)}.md`}
                                  content={changeReportMarkdown(
                                    record,
                                    approvedScope,
                                  )}
                                  label="Report .md"
                                  compact
                                />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Panel>
                    <Panel title="How classification works">
                      <ul className="br-next-list">
                        <li>
                          <strong>In scope</strong> — the item is in approved v1
                          and the wording is not asking for a vague upgrade.
                        </li>
                        <li>
                          <strong>Out of scope</strong> — a known extra module
                          (or removal) changes v1; effort and INR delta come from
                          the effort table.
                        </li>
                        <li>
                          <strong>Unclear</strong> — tentative or subjective
                          wording with no matching v1 line; clarify before
                          doing any work.
                        </li>
                      </ul>
                    </Panel>
                  </aside>
                </div>
              </>
            ) : (
              <div className="br-stack">
                <section className="br-empty-state br-empty-compact">
                  <span className="br-empty-icon" aria-hidden="true">
                    <ShieldAlert />
                  </span>
                  <h2>Approve Scope (v1) to arm the change guard</h2>
                  <p>
                    Approving snapshots the confirmed scope, exclusions,
                    estimate and timeline in this browser session. Later
                    follow-up messages can then be classified as in scope, out
                    of scope or unclear before you reply.
                  </p>
                  <div className="br-actions">
                    <button
                      type="button"
                      className="br-button br-button-primary"
                      onClick={openApproveDialog}
                    >
                      <ShieldCheck aria-hidden="true" /> Approve Scope (v1)
                    </button>
                    <button
                      type="button"
                      className="br-button br-button-quiet"
                      onClick={() => setActiveTab("checklist")}
                    >
                      <ListChecks aria-hidden="true" /> Review checklist first
                    </button>
                  </div>
                  <p className="br-helper-text">
                    Already have a v1 snapshot JSON? Import it on the{" "}
                    <button
                      type="button"
                      className="br-link-button"
                      onClick={() => onNavigate("changes")}
                    >
                      Changes page
                    </button>
                    .
                  </p>
                </section>
              </div>
            )}
          </div>
        )}
      </div>

      <dialog
        ref={dialogRef}
        className="br-dialog"
        aria-labelledby="br-approve-title"
      >
        <div className="br-dialog-card">
          <div className="br-dialog-head">
            <div>
              <p className="br-step-label">Scope Agreement v1</p>
              <h2 id="br-approve-title">
                {approvedScope ? "Re-approve this scope?" : "Approve this scope?"}
              </h2>
            </div>
            <button
              type="button"
              className="br-icon-button"
              aria-label="Close approval dialog"
              onClick={() => dialogRef.current?.close()}
            >
              <X aria-hidden="true" />
            </button>
          </div>
          <p className="br-dialog-lead">
            This locks the current snapshot as the baseline for Scope Creep
            Guard checks. It is stored only in your browser session — export
            the JSON afterwards if you want to keep or share it.
          </p>
          <dl className="br-facts br-dialog-facts">
            <div>
              <dt>Client / project</dt>
              <dd>
                {clientName} · {projectName}
              </dd>
            </div>
            <div>
              <dt>Confirmed scope</dt>
              <dd>
                {confirmed.length} items ({analysis.counts.confirmed} confirmed,{" "}
                {analysis.counts.unclear} unclear, {analysis.counts.missing}{" "}
                missing)
              </dd>
            </div>
            <div>
              <dt>Indicative estimate</dt>
              <dd>
                {formatInrRange(
                  analysis.estimate.totals.inr_min,
                  analysis.estimate.totals.inr_max,
                )}{" "}
                · {formatHours(analysis.estimate.totals.hours)} · ~
                {formatDays(analysis.estimate.totals.days)}
              </dd>
            </div>
            <div>
              <dt>Timeline</dt>
              <dd>
                {timelineLabel(timeline.status)} —{" "}
                {timeline.requested_label ?? "No deadline recorded"} against{" "}
                {timeline.estimate_days} days
              </dd>
            </div>
          </dl>
          <div className="br-alert br-alert-info">
            <Info aria-hidden="true" />
            <span>
              Unclear and missing items stay explicitly out of scope unless
              added later through a change request.
            </span>
          </div>
          <div className="br-dialog-actions">
            <button
              type="button"
              className="br-button br-button-quiet"
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </button>
            <button
              type="button"
              className="br-button br-button-primary"
              onClick={confirmApprove}
            >
              <Check aria-hidden="true" />
              {approvedScope ? "Re-approve Scope (v1)" : "Approve Scope (v1)"}
            </button>
          </div>
        </div>
      </dialog>

      {createPortal(
        <PrintSheet
          analysis={analysis}
          draft={draft}
          checklist={checklistItems}
          questions={questionEntries}
          timeline={timeline}
          approved={approvedScope}
        />,
        document.body,
      )}
    </>
  );
}
