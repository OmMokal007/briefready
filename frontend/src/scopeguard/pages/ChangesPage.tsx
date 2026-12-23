import { useRef, useState, type ChangeEvent } from "react";
import {
  ArrowRight,
  Download,
  FileText,
  Info,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { ChangeCheckPanel } from "../ChangeCheckPanel";
import {
  ClassificationBadge,
  CopyButton,
  DownloadButton,
  Panel,
} from "../components";
import {
  formatDateTime,
  formatDays,
  formatHours,
  formatInrRange,
  normalizeImportedApprovedScope,
  timelineLabel,
} from "../model";
import {
  agreementMarkdown,
  changeReportMarkdown,
  downloadJson,
  safeFilename,
} from "../markdown";
import type {
  ApprovedScope,
  ChangeCheckRecord,
  PageKey,
  ScopeAnalysis,
  ScopePack,
} from "../types";

export function ChangesPage({
  analysis,
  approvedScope,
  changeChecks,
  pack,
  packIsCustom,
  onImportApproved,
  onAddChangeCheck,
  onNavigate,
  onNotify,
}: {
  analysis: ScopeAnalysis | null;
  approvedScope: ApprovedScope | null;
  changeChecks: ChangeCheckRecord[];
  pack: ScopePack | null;
  packIsCustom: boolean;
  onImportApproved: (scope: ApprovedScope) => void;
  onAddChangeCheck: (record: ChangeCheckRecord) => void;
  onNavigate: (page: PageKey) => void;
  onNotify: (message: string, tone?: "good" | "neutral" | "bad") => void;
}) {
  const [importError, setImportError] = useState("");
  const [importNote, setImportNote] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setImportError("");
    setImportNote("");
    if (!file) return;
    if (file.size > 2_000_000) {
      setImportError("That file is larger than 2 MB. Import a smaller snapshot JSON.");
      return;
    }
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setImportError("That file is not valid JSON.");
        return;
      }
      const normalized = normalizeImportedApprovedScope(parsed);
      if (!normalized.ok) {
        setImportError(normalized.error);
        return;
      }
      onImportApproved(normalized.scope);
      setImportNote(
        `Loaded ${normalized.scope.project_name} — approved v1 snapshot.`,
      );
    } catch {
      setImportError("Could not read that file. Try exporting the JSON again.");
    }
  }

  const agreementMd = approvedScope ? agreementMarkdown(approvedScope) : "";
  const fileBase = approvedScope
    ? safeFilename(approvedScope.project_name, "scope")
    : "scope";

  return (
    <div className="sg-page">
      {!approvedScope && (
        <div className="sg-changes-empty-grid">
          <section className="sg-empty-state sg-empty-compact">
            <span className="sg-empty-icon" aria-hidden="true">
              <ShieldAlert />
            </span>
            <h2>No approved v1 snapshot in this session yet</h2>
            <p>
              The Scope Creep Guard compares each follow-up message against an
              approved v1 baseline. Approve the scope from the workspace, or
              import a snapshot JSON exported earlier. Snapshots stay only in
              this browser session.
            </p>
            <div className="sg-actions">
              <button
                type="button"
                className="sg-button sg-button-primary"
                onClick={() => onNavigate("workspace")}
              >
                {analysis ? "Open workspace" : "Start with intake"}
                <ArrowRight aria-hidden="true" />
              </button>
              {analysis && (
                <button
                  type="button"
                  className="sg-button sg-button-quiet"
                  onClick={() => onNavigate("intake")}
                >
                  New analysis
                </button>
              )}
            </div>
            {analysis && (
              <p className="sg-helper-text">
                In the workspace, open the <strong>Changes</strong> tab or click{" "}
                <strong>Approve Scope (v1)</strong>, then export the JSON here
                to keep a copy.
              </p>
            )}
          </section>

          <Panel
            title="Import approved scope JSON"
            subtitle="Use a snapshot exported from ScopeGuard or a compatible v1 payload."
          >
            <label className="sg-dropzone" htmlFor="sg-import-scope-file">
              <Upload aria-hidden="true" />
              <span>
                <strong>Choose a JSON snapshot</strong>
                <small>
                  Needs version 1, a project_type and confirmed items or scope
                  lines.
                </small>
              </span>
              <input
                id="sg-import-scope-file"
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="sg-file-input"
                onChange={(event) => void handleFile(event)}
              />
            </label>
            {importError && (
              <div className="sg-alert sg-alert-error" role="alert">
                <Info aria-hidden="true" />
                <span>{importError}</span>
              </div>
            )}
            {importNote && (
              <div className="sg-alert sg-alert-success" role="status">
                <ShieldCheck aria-hidden="true" />
                <span>{importNote}</span>
              </div>
            )}
            <div className="sg-import-help">
              <h3>What the scope check reads</h3>
              <ul>
                <li>
                  <code>project_type</code>, <code>client_name</code> and{" "}
                  <code>project_name</code>
                </li>
                <li>
                  <code>confirmed_items</code> (ids, labels, effort items) and{" "}
                  <code>scope_lines</code>
                </li>
                <li>
                  <code>out_of_scope</code> / excluded items so they stay
                  excluded
                </li>
                <li>
                  Optional <code>brief_text</code> as a fallback when no
                  confirmed items are supplied
                </li>
              </ul>
              <p className="sg-helper-text">
                The endpoint is stateless: the snapshot you see here is sent
                with each check from your browser.
              </p>
            </div>
          </Panel>
        </div>
      )}

      {approvedScope && (
        <>
          <div className="sg-banner sg-banner-good">
            <div className="sg-banner-icon" aria-hidden="true">
              <ShieldCheck />
            </div>
            <div className="sg-banner-copy">
              <strong>Guarding: {approvedScope.project_name}</strong>
              <p>
                {approvedScope.client_name} · {approvedScope.rulebook_label} ·
                approved {formatDateTime(approvedScope.approved_at)} ·{" "}
                {approvedScope.confirmed_items.length} confirmed items ·{" "}
                {formatInrRange(
                  approvedScope.estimate.totals.inr_min,
                  approvedScope.estimate.totals.inr_max,
                )}{" "}
                indicative
              </p>
            </div>
            <div className="sg-actions">
              <button
                type="button"
                className="sg-button sg-button-quiet sg-button-compact"
                onClick={() =>
                  downloadJson(
                    `${fileBase}-approved-scope-v1.json`,
                    approvedScope,
                  )
                }
              >
                <Download aria-hidden="true" /> Export v1 JSON
              </button>
              <DownloadButton
                filename={`${fileBase}-scope-agreement-v1.md`}
                content={agreementMd}
                label="Agreement .md"
                compact
              />
            </div>
          </div>

          <div className="sg-changes-page-grid">
            <div className="sg-stack">
              <Panel
                title="Check a follow-up against approved v1"
                subtitle="The backend receives the snapshot plus this message; nothing is stored server-side."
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

            <aside className="sg-stack">
              <Panel
                title="Approved v1 snapshot"
                subtitle={`${approvedScope.confirmed_items.length} confirmed items · risk ${approvedScope.risk_score}/100 (${approvedScope.risk_band})`}
              >
                <dl className="sg-facts">
                  <div>
                    <dt>Estimate</dt>
                    <dd>
                      {formatInrRange(
                        approvedScope.estimate.totals.inr_min,
                        approvedScope.estimate.totals.inr_max,
                      )}{" "}
                      · {formatHours(approvedScope.estimate.totals.hours)} · ~
                      {formatDays(approvedScope.estimate.totals.days)}
                    </dd>
                  </div>
                  <div>
                    <dt>Timeline</dt>
                    <dd>
                      {timelineLabel(approvedScope.timeline_realism.status)} —{" "}
                      {approvedScope.timeline_realism.requested_label ??
                        "No target found"}{" "}
                      against {approvedScope.timeline_realism.estimate_days} days
                    </dd>
                  </div>
                  {approvedScope.requested_timeline && (
                    <div>
                      <dt>Parsed target</dt>
                      <dd>
                        {approvedScope.requested_timeline.label} (
                        {approvedScope.requested_timeline.days} days)
                      </dd>
                    </div>
                  )}
                </dl>
                <details className="sg-details" open>
                  <summary>Approved scope lines</summary>
                  <ul className="sg-approved-lines">
                    {approvedScope.scope_lines.map((line, index) => (
                      <li key={`${index}-${line}`}>{line}</li>
                    ))}
                  </ul>
                </details>
                {approvedScope.out_of_scope.length > 0 && (
                  <details className="sg-details">
                    <summary>
                      Excluded / open items ({approvedScope.out_of_scope.length})
                    </summary>
                    <ul className="sg-approved-lines">
                      {approvedScope.out_of_scope.map((item) => (
                        <li key={item.id}>
                          {item.label} <small>({item.category})</small>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <div className="sg-snapshot-actions">
                  <button
                    type="button"
                    className="sg-button sg-button-quiet sg-button-compact"
                    onClick={() =>
                      downloadJson(
                        `${fileBase}-approved-scope-v1.json`,
                        approvedScope,
                      )
                    }
                  >
                    <Download aria-hidden="true" /> Export JSON
                  </button>
                  <CopyButton
                    text={agreementMd}
                    label="Copy agreement"
                    compact
                  />
                </div>
              </Panel>

              <Panel title="Swap or restore snapshot">
                <label className="sg-dropzone sg-dropzone-compact" htmlFor="sg-replace-scope-file">
                  <Upload aria-hidden="true" />
                  <span>
                    <strong>Import another v1 JSON</strong>
                    <small>Replaces the snapshot and clears the history below.</small>
                  </span>
                  <input
                    id="sg-replace-scope-file"
                    type="file"
                    accept="application/json,.json"
                    className="sg-file-input"
                    onChange={(event) => void handleFile(event)}
                  />
                </label>
                {importError && (
                  <div className="sg-alert sg-alert-error" role="alert">
                    <Info aria-hidden="true" />
                    <span>{importError}</span>
                  </div>
                )}
                {importNote && (
                  <div className="sg-alert sg-alert-success" role="status">
                    <ShieldCheck aria-hidden="true" />
                    <span>{importNote}</span>
                  </div>
                )}
                <p className="sg-helper-text">
                  Exports include everything needed for stateless checks:
                  confirmed items, scope lines, exclusions, estimate and
                  timeline.
                </p>
              </Panel>

              <Panel
                title="Change history"
                subtitle={`${changeChecks.length} check${changeChecks.length === 1 ? "" : "s"} in this session`}
              >
                {changeChecks.length === 0 ? (
                  <p className="sg-helper-text">
                    No follow-up messages checked yet. Run one above and it will
                    appear here with copyable replies and a downloadable report.
                  </p>
                ) : (
                  <ul className="sg-history-list">
                    {changeChecks.map((record) => (
                      <li key={record.id} className="sg-history-item">
                        <div className="sg-history-head">
                          <ClassificationBadge
                            classification={record.result.classification}
                            label={record.result.label}
                          />
                          <time dateTime={record.checked_at}>
                            {formatDateTime(record.checked_at)}
                          </time>
                        </div>
                        <p className="sg-history-request">
                          “{record.change_request.trim()}”
                        </p>
                        <p className="sg-history-meta">
                          Extra {formatHours(record.result.extra_hours)} ·{" "}
                          {formatInrRange(
                            record.result.extra_inr_min,
                            record.result.extra_inr_max,
                          )}
                        </p>
                        <div className="sg-actions">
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

              <Panel title="Classification guide">
                <ul className="sg-next-list">
                  <li>
                    <strong>In scope</strong> — covered by v1 and not a vague
                    upgrade request; no extra hours or cost.
                  </li>
                  <li>
                    <strong>Out of scope</strong> — new module or removal;
                    effort and INR delta are calculated from the effort table.
                    Reply with a written change request.
                  </li>
                  <li>
                    <strong>Unclear</strong> — tentative or subjective wording
                    with no matching v1 line; ask for specifics before doing
                    any work.
                  </li>
                </ul>
                <p className="sg-helper-text">
                  <FileText aria-hidden="true" /> Estimates are indicative
                  planning ranges, not a fixed quote. Add GST and third-party
                  fees separately.
                </p>
              </Panel>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
