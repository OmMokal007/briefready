import { useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  BookOpen,
  Calculator,
  Check,
  Download,
  Info,
  ListChecks,
  RefreshCw,
  Save,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { Panel } from "../components";
import {
  formatInr,
  formatInrRange,
  formatNumber,
} from "../model";
import { downloadJson } from "../markdown";
import {
  isScopePack,
  PROJECT_META,
  PROJECT_TYPES,
  type PackSectionKey,
  type ScopePack,
} from "../types";

const SECTIONS: Array<{
  key: PackSectionKey;
  label: string;
  hint: string;
}> = [
  {
    key: "ecommerce",
    label: "Ecommerce rules",
    hint: "Storefront, UPI checkout, catalog and ownership rules",
  },
  {
    key: "landing_page",
    label: "Landing Page rules",
    hint: "Offer, sections, lead form and launch rules",
  },
  {
    key: "mobile_app",
    label: "Mobile App rules",
    hint: "Screens, auth, backend, notifications and store release",
  },
  {
    key: "vague_triggers",
    label: "Vague words",
    hint: "Subjective triggers, risk points and clarifying questions",
  },
  {
    key: "scope_check",
    label: "Scope check",
    hint: "In/out/unclear markers and change-item keywords",
  },
  {
    key: "effort_table",
    label: "Effort table (INR)",
    hint: "India-first baselines, hours, days and INR bands",
  },
];

function sectionValue(pack: ScopePack, key: PackSectionKey): unknown {
  if (key === "ecommerce" || key === "landing_page" || key === "mobile_app") {
    return pack.rulebooks[key];
  }
  if (key === "vague_triggers") return pack.vague_triggers;
  if (key === "scope_check") return pack.scope_check;
  return pack.effort_table;
}

function withSection(
  pack: ScopePack,
  key: PackSectionKey,
  value: unknown,
): ScopePack {
  if (key === "ecommerce" || key === "landing_page" || key === "mobile_app") {
    return {
      ...pack,
      rulebooks: { ...pack.rulebooks, [key]: value },
    } as ScopePack;
  }
  if (key === "vague_triggers") {
    return { ...pack, vague_triggers: value } as ScopePack;
  }
  if (key === "scope_check") {
    return { ...pack, scope_check: value } as ScopePack;
  }
  return { ...pack, effort_table: value } as ScopePack;
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function RulesPage({
  pack,
  packIsCustom,
  loading,
  error,
  onRetry,
  onApplyPack,
  onResetPack,
  onNotify,
}: {
  pack: ScopePack | null;
  packIsCustom: boolean;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onApplyPack: (next: ScopePack) => void;
  onResetPack: () => Promise<void>;
  onNotify: (message: string, tone?: "good" | "neutral" | "bad") => void;
}) {
  const [section, setSection] = useState<PackSectionKey>("ecommerce");
  const [edits, setEdits] = useState<Partial<Record<PackSectionKey, string>>>({});
  const [sectionError, setSectionError] = useState("");
  const [importError, setImportError] = useState("");
  const [importNote, setImportNote] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const savedJson = useMemo(
    () => (pack ? pretty(sectionValue(pack, section)) : ""),
    [pack, section],
  );
  const editorValue = edits[section] ?? savedJson;
  const dirty = editorValue !== savedJson;

  const dirtyKeys = useMemo(() => {
    if (!pack) return [] as PackSectionKey[];
    return SECTIONS.map((entry) => entry.key).filter((key) => {
      const edited = edits[key];
      if (edited === undefined) return false;
      return edited !== pretty(sectionValue(pack, key));
    });
  }, [edits, pack]);

  const totals = useMemo(() => {
    if (!pack) return null;
    const ruleCount = PROJECT_TYPES.reduce(
      (sum, type) => sum + pack.rulebooks[type].items.length,
      0,
    );
    const effortCount = Object.keys(pack.effort_table.items).length;
    return {
      ruleCount,
      effortCount,
      vagueCount: pack.vague_triggers.length,
      changeCount: pack.scope_check.change_items.length,
    };
  }, [pack]);

  function selectSection(key: PackSectionKey) {
    setSection(key);
    setSectionError("");
  }

  function updateEditor(value: string) {
    setEdits((current) => ({ ...current, [section]: value }));
    setSectionError("");
  }

  function discardSection() {
    setEdits((current) => {
      const next = { ...current };
      delete next[section];
      return next;
    });
    setSectionError("");
  }

  function parseSection(
    base: ScopePack,
    key: PackSectionKey,
    raw: string,
  ): { ok: true; next: ScopePack } | { ok: false; error: string } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (parseError) {
      return {
        ok: false,
        error: `${
          SECTIONS.find((entry) => entry.key === key)?.label ?? key
        }: invalid JSON. ${parseError instanceof Error ? parseError.message : ""}`,
      };
    }
    const next = withSection(base, key, parsed);
    if (!isScopePack(next)) {
      return {
        ok: false,
        error: `${
          SECTIONS.find((entry) => entry.key === key)?.label ?? key
        }: the JSON is missing required fields or has the wrong shape (check rulebook items, effort entries, vague triggers and markers).`,
      };
    }
    return { ok: true, next };
  }

  function applySection() {
    if (!pack) return;
    if (!dirty) {
      setSectionError("No changes to apply in this section.");
      return;
    }
    const result = parseSection(pack, section, editorValue);
    if (!result.ok) {
      setSectionError(result.error);
      return;
    }
    onApplyPack(result.next);
    setEdits((current) => {
      const next = { ...current };
      delete next[section];
      return next;
    });
    setSectionError("");
    setImportNote("");
    onNotify("Section applied to the active scope pack.");
  }

  function applyAll() {
    if (!pack) return;
    if (dirtyKeys.length === 0) {
      setSectionError("No unsaved edits across the pack.");
      return;
    }
    let next = pack;
    for (const key of dirtyKeys) {
      const raw = edits[key];
      if (raw === undefined) continue;
      const result = parseSection(next, key, raw);
      if (!result.ok) {
        setSection(key);
        setSectionError(result.error);
        return;
      }
      next = result.next;
    }
    onApplyPack(next);
    setEdits({});
    setSectionError("");
    setImportNote("");
    onNotify("All edited sections applied to the active scope pack.");
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setImportError("");
    setImportNote("");
    if (!file) return;
    if (file.size > 5_000_000) {
      setImportError("That file is larger than 5 MB. Import a smaller scope pack.");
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
      if (!isScopePack(parsed)) {
        setImportError(
          "That JSON is not a ScopeGuard scope pack. It needs rulebooks for ecommerce, landing_page and mobile_app, vague_triggers, scope_check and effort_table.",
        );
        return;
      }
      onApplyPack(parsed);
      setEdits({});
      setSectionError("");
      setImportNote(
        `Imported scope pack “${file.name}” and applied it to this session.`,
      );
    } catch {
      setImportError("Could not read that file. Export the pack again and retry.");
    }
  }

  function handleExport() {
    if (!pack) return;
    downloadJson("scopeguard-scope-pack.json", pack);
    onNotify("Scope pack downloaded as JSON.", "neutral");
  }

  async function handleReset() {
    setImportError("");
    setImportNote("");
    await onResetPack();
    setEdits({});
    setSectionError("");
  }

  if (loading && !pack) {
    return (
      <div className="sg-page">
        <section className="sg-empty-state">
          <span className="sg-empty-icon" aria-hidden="true">
            <BookOpen />
          </span>
          <h2>Loading the built-in rulebook pack…</h2>
          <p>The rulebooks and effort table are served by the local backend.</p>
        </section>
      </div>
    );
  }

  if (!pack) {
    return (
      <div className="sg-page">
        <section className="sg-empty-state">
          <span className="sg-empty-icon" aria-hidden="true">
            <BookOpen />
          </span>
          <h2>Could not load the rulebook pack</h2>
          <p>{error || "The backend did not return the built-in pack."}</p>
          <div className="sg-actions">
            <button
              type="button"
              className="sg-button sg-button-primary"
              onClick={onRetry}
            >
              Retry
            </button>
          </div>
        </section>
      </div>
    );
  }

  const currentMeta = SECTIONS.find((entry) => entry.key === section);

  return (
    <div className="sg-page">
      <div className="sg-banner sg-banner-info">
        <div className="sg-banner-icon" aria-hidden="true">
          <BookOpen />
        </div>
        <div className="sg-banner-copy">
          <strong>
            {packIsCustom ? "Custom pack active in this session" : "Built-in rulebook pack"}
          </strong>
          <p>
            {totals
              ? `${totals.ruleCount} rule checks across 3 project types · ${totals.vagueCount} vague triggers · ${totals.changeCount} change items · ${totals.effortCount} effort items · currency ${pack.currency}`
              : ""}
          </p>
        </div>
        <span className="sg-chip">
          <FileStatusIcon custom={packIsCustom} />
          {packIsCustom ? "Session-only edits" : `Version ${pack.version}`}
        </span>
      </div>

      <div className="sg-rules-layout">
        <div className="sg-stack">
          <div className="sg-rule-tabs" role="tablist" aria-label="Rulebook sections">
            {SECTIONS.map((entry) => {
              const isDirty =
                edits[entry.key] !== undefined &&
                edits[entry.key] !== pretty(sectionValue(pack, entry.key));
              return (
                <button
                  key={entry.key}
                  type="button"
                  role="tab"
                  aria-selected={section === entry.key}
                  className={`sg-rule-tab ${section === entry.key ? "is-active" : ""}`}
                  onClick={() => selectSection(entry.key)}
                >
                  <span>{entry.label}</span>
                  {isDirty && <span className="sg-dirty-dot" aria-label="Unsaved" />}
                </button>
              );
            })}
          </div>

          <Panel
            title={currentMeta?.label ?? section}
            subtitle={currentMeta?.hint}
            actions={
              <>
                {dirty && <span className="sg-chip sg-chip-warn">Unsaved edits</span>}
                <button
                  type="button"
                  className="sg-button sg-button-quiet sg-button-compact"
                  onClick={discardSection}
                  disabled={!dirty}
                >
                  Discard
                </button>
                <button
                  type="button"
                  className="sg-button sg-button-primary sg-button-compact"
                  onClick={applySection}
                  disabled={!dirty}
                >
                  <Save aria-hidden="true" /> Apply section
                </button>
              </>
            }
          >
            <label className="sg-field-label" htmlFor="sg-rule-editor">
              Edit JSON for {currentMeta?.label}
            </label>
            <textarea
              id="sg-rule-editor"
              className="sg-code-editor"
              value={editorValue}
              onChange={(event) => updateEditor(event.target.value)}
              spellCheck={false}
              wrap="off"
              rows={22}
              aria-describedby="sg-rule-editor-help"
            />
            <div className="sg-field-foot" id="sg-rule-editor-help">
              <span>
                Edits apply only when you click <strong>Apply section</strong> or{" "}
                <strong>Apply all edits</strong>. The backend validates the pack
                again on the next analysis.
              </span>
              <span className="sg-code-count">
                {editorValue.split("\n").length.toLocaleString("en-IN")} lines
              </span>
            </div>
            {sectionError && (
              <div className="sg-alert sg-alert-error" role="alert">
                <Info aria-hidden="true" />
                <span>{sectionError}</span>
              </div>
            )}
          </Panel>

          <Panel
            title="Saved pack preview"
            subtitle="Read-only view of the currently applied section. Unsaved editor text is not shown here."
          >
            {section === "effort_table" && (
              <EffortTablePreview pack={pack} />
            )}
            {(section === "ecommerce" ||
              section === "landing_page" ||
              section === "mobile_app") && (
              <RulebookPreview pack={pack} type={section} />
            )}
            {section === "vague_triggers" && <VaguePreview pack={pack} />}
            {section === "scope_check" && <ScopeCheckPreview pack={pack} />}
          </Panel>
        </div>

        <aside className="sg-stack">
          <Panel title="Scope pack actions">
            <p className="sg-helper-text">
              A scope pack bundles all rulebooks, vague triggers, scope-check
              config and the effort table. Export it to share or back up; import
              it to switch presets for this browser session.
            </p>
            <div className="sg-pack-actions">
              <button
                type="button"
                className="sg-button sg-button-primary"
                onClick={handleExport}
              >
                <Download aria-hidden="true" /> Export scope pack JSON
              </button>
              <label className="sg-button sg-button-quiet sg-file-button" htmlFor="sg-import-pack-file">
                <Upload aria-hidden="true" /> Import scope pack JSON
                <input
                  id="sg-import-pack-file"
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="sg-file-input"
                  onChange={(event) => void handleImport(event)}
                />
              </label>
              <button
                type="button"
                className="sg-button sg-button-quiet"
                onClick={() => void handleReset()}
                disabled={loading}
              >
                <RefreshCw aria-hidden="true" />
                {loading ? "Resetting…" : "Reset to built-in pack"}
              </button>
            </div>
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
            {dirtyKeys.length > 0 && (
              <div className="sg-apply-all">
                <p>
                  <strong>
                    {dirtyKeys.length} section{dirtyKeys.length === 1 ? "" : "s"} with
                    unsaved edits:
                  </strong>{" "}
                  {dirtyKeys
                    .map(
                      (key) =>
                        SECTIONS.find((entry) => entry.key === key)?.label ?? key,
                    )
                    .join(", ")}
                </p>
                <button
                  type="button"
                  className="sg-button sg-button-primary"
                  onClick={applyAll}
                >
                  <Check aria-hidden="true" /> Apply all edits
                </button>
              </div>
            )}
          </Panel>

          <Panel title="Editing guide">
            <ul className="sg-next-list">
              <li>
                <strong>Rulebook item fields:</strong> <code>id</code>,{" "}
                <code>label</code>, <code>category</code>, <code>question</code>,{" "}
                <code>keywords</code>, optional <code>patterns</code>,{" "}
                <code>effort_item</code> and <code>risk_weight</code>.
              </li>
              <li>
                <strong>Effort entries:</strong> <code>label</code>,{" "}
                <code>hours</code>, <code>days</code>, <code>inr_min</code> and{" "}
                <code>inr_max</code>. Keep INR in rupees.
              </li>
              <li>
                <strong>Change items</strong> in Scope check map a follow-up
                keyword group to an <code>effort_item</code> so extra hours and
                INR deltas are calculated automatically.
              </li>
              <li>
                Every rule and vague-trigger question must end with{" "}
                <code>?</code>.
              </li>
              <li>
                Nothing is saved on the server. Export the pack to keep edits,
                or reset to the built-in India-first defaults.
              </li>
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function FileStatusIcon({ custom }: { custom: boolean }) {
  return custom ? <Info aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />;
}

function RulebookPreview({
  pack,
  type,
}: {
  pack: ScopePack;
  type: "ecommerce" | "landing_page" | "mobile_app";
}) {
  const book = pack.rulebooks[type];
  return (
    <div>
      <div className="sg-preview-facts">
        <span className="sg-chip">{PROJECT_META[type].label}</span>
        <span className="sg-chip">{book.items.length} rule checks</span>
        <span className="sg-chip">
          Baseline key: <code>{book.baseline_key}</code>
        </span>
      </div>
      <p className="sg-helper-text">{book.description}</p>
      <div className="sg-table-wrap">
        <table className="sg-table">
          <thead>
            <tr>
              <th>Rule</th>
              <th>Category</th>
              <th>Keywords / patterns</th>
              <th>Effort item</th>
              <th className="sg-num">Weight</th>
            </tr>
          </thead>
          <tbody>
            {book.items.map((item) => (
              <tr key={item.id}>
                <td>
                  <strong>{item.label}</strong>
                  <small>
                    {item.id} · {item.question}
                  </small>
                </td>
                <td>{item.category}</td>
                <td>
                  <span className="sg-keyword-list">
                    {item.keywords.slice(0, 4).map((keyword) => (
                      <span key={keyword} className="sg-word-chip">
                        {keyword}
                      </span>
                    ))}
                    {item.keywords.length > 4 && (
                      <span className="sg-word-chip sg-word-chip-more">
                        +{item.keywords.length - 4}
                      </span>
                    )}
                    {item.patterns && item.patterns.length > 0 && (
                      <span className="sg-word-chip sg-word-chip-strong">
                        regex ×{item.patterns.length}
                      </span>
                    )}
                  </span>
                </td>
                <td>
                  {item.effort_item ? <code>{item.effort_item}</code> : "—"}
                </td>
                <td className="sg-num">{item.risk_weight}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function VaguePreview({ pack }: { pack: ScopePack }) {
  return (
    <div className="sg-table-wrap">
      <table className="sg-table">
        <thead>
          <tr>
            <th>Trigger word</th>
            <th>Why it is risky</th>
            <th>Clarifying question</th>
            <th className="sg-num">Risk pts</th>
          </tr>
        </thead>
        <tbody>
          {pack.vague_triggers.map((trigger) => (
            <tr key={trigger.word}>
              <td>
                <span className="sg-word-chip sg-word-chip-strong">
                  {trigger.word}
                </span>
              </td>
              <td>{trigger.why}</td>
              <td>{trigger.question}</td>
              <td className="sg-num">{trigger.risk_points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ScopeCheckPreview({ pack }: { pack: ScopePack }) {
  const config = pack.scope_check;
  const markerGroups: Array<[string, string[]]> = [
    ["In-scope markers", config.in_scope_markers],
    ["Out-of-scope markers", config.out_of_scope_markers],
    ["Ambiguous markers", config.ambiguous_markers],
    ["Removal markers", config.removal_markers],
  ];
  return (
    <div>
      <div className="sg-marker-grid">
        {markerGroups.map(([label, markers]) => (
          <div key={label} className="sg-marker-card">
            <h4>
              {label} <span className="sg-count-chip">{markers.length}</span>
            </h4>
            <div className="sg-chip-cloud">
              {markers.map((marker) => (
                <span key={marker} className="sg-word-chip">
                  {marker}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <h4 className="sg-preview-subhead">
        Change items <span className="sg-count-chip">{config.change_items.length}</span>
      </h4>
      <div className="sg-table-wrap">
        <table className="sg-table">
          <thead>
            <tr>
              <th>Change item</th>
              <th>Category</th>
              <th>Keywords</th>
              <th>Effort item</th>
            </tr>
          </thead>
          <tbody>
            {config.change_items.map((item) => (
              <tr key={item.id}>
                <td>
                  <strong>{item.label}</strong>
                  <small>{item.id}</small>
                </td>
                <td>{item.category}</td>
                <td>
                  <span className="sg-keyword-list">
                    {item.keywords.slice(0, 4).map((keyword) => (
                      <span key={keyword} className="sg-word-chip">
                        {keyword}
                      </span>
                    ))}
                    {item.keywords.length > 4 && (
                      <span className="sg-word-chip sg-word-chip-more">
                        +{item.keywords.length - 4}
                      </span>
                    )}
                  </span>
                </td>
                <td>
                  <code>{item.effort_item}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EffortTablePreview({ pack }: { pack: ScopePack }) {
  const table = pack.effort_table;
  return (
    <div>
      <h4 className="sg-preview-subhead">
        <Calculator aria-hidden="true" /> Baselines
      </h4>
      <div className="sg-baseline-grid">
        {PROJECT_TYPES.map((type) => {
          const base = table.baselines[type];
          return (
            <div key={type} className="sg-baseline-mini">
              <span className="sg-step-label">{PROJECT_META[type].shortLabel}</span>
              <strong>{formatInrRange(base.inr_min, base.inr_max)}</strong>
              <small>
                {formatNumber(base.hours)} h · {formatNumber(base.days)} days ·{" "}
                {base.label}
              </small>
            </div>
          );
        })}
      </div>
      <p className="sg-helper-text">
        {table.rate_basis} · currency {table.currency} (
        {table.currency_symbol})
        {typeof table.blended_rate_inr_per_hour === "number"
          ? ` · reference ₹${formatNumber(table.blended_rate_inr_per_hour)}/hour`
          : ""}
      </p>
      <h4 className="sg-preview-subhead">
        <ListChecks aria-hidden="true" /> Effort items
        <span className="sg-count-chip">{Object.keys(table.items).length}</span>
      </h4>
      <div className="sg-table-wrap">
        <table className="sg-table">
          <thead>
            <tr>
              <th>Key</th>
              <th>Label</th>
              <th className="sg-num">Hours</th>
              <th className="sg-num">Days</th>
              <th className="sg-num">INR min</th>
              <th className="sg-num">INR max</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(table.items).map(([key, entry]) => (
              <tr key={key}>
                <td>
                  <code>{key}</code>
                </td>
                <td>{entry.label}</td>
                <td className="sg-num">{formatNumber(entry.hours)}</td>
                <td className="sg-num">{formatNumber(entry.days)}</td>
                <td className="sg-num">{formatInr(entry.inr_min)}</td>
                <td className="sg-num">{formatInr(entry.inr_max)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
