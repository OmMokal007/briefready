import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Clipboard,
  FileText,
  Info,
  LoaderCircle,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { runScopeReview, ScopeApiError } from "../api";
import {
  PROJECT_META,
  PROJECT_TYPES,
  type PageKey,
  type ProjectType,
  type ScopeAnalysis,
  type ScopePack,
} from "../types";
import { formatNumber, formatInrRange } from "../model";

const SAMPLES: Record<ProjectType, string> = {
  ecommerce:
    "We need a modern online store to sell our handmade saris. Customers should pay by UPI or cards, get GST invoices and order confirmation emails. There will be about 250 products in 6 categories. We want a refund policy page and a fast checkout. Launch in 3 weeks. Who updates stock after launch?",
  landing_page:
    "Build a clean landing page for our Diwali offer. It should collect enquiries through a contact form and show testimonials. We will share photos but need help with copy. Launch next week — simple and modern.",
  mobile_app:
    "We want a simple Android and iOS app for booking yoga classes. Users should sign up with OTP, see their bookings, and get push notifications. Payments via UPI. Backend on Firebase. Publish to Play Store and App Store within 6 weeks.",
};

function formatCountdown(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function IntakePage({
  pack,
  packIsCustom,
  packLoading,
  packError,
  onRetryPack,
  initialText,
  initialProjectType,
  existingAnalysis,
  onAnalyzed,
  onNavigate,
}: {
  pack: ScopePack | null;
  packIsCustom: boolean;
  packLoading: boolean;
  packError: string;
  onRetryPack: () => void;
  initialText: string;
  initialProjectType: ProjectType;
  existingAnalysis: ScopeAnalysis | null;
  onAnalyzed: (result: ScopeAnalysis, text: string, type: ProjectType) => void;
  onNavigate: (page: PageKey) => void;
}) {
  const [text, setText] = useState(initialText);
  const [type, setType] = useState<ProjectType>(initialProjectType);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const count = Array.from(text).length;
  const tooLong = count > 8000;

  useEffect(() => {
    if (!retryAt) {
      setSeconds(0);
      return;
    }
    const update = () => {
      const remaining = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining === 0) setRetryAt(0);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [retryAt]);

  function changeText(value: string) {
    setText(value);
    setError("");
    setNotice("");
  }

  function useSample(sampleType: ProjectType) {
    if (busy) return;
    setType(sampleType);
    setText(SAMPLES[sampleType]);
    setError("");
    setNotice("Sample message loaded. Edit it or analyse as-is.");
    setConfirmReplace(false);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function clearText() {
    if (busy) return;
    setText("");
    setError("");
    setNotice("");
    textareaRef.current?.focus();
  }

  async function pasteFromClipboard() {
    if (busy) return;
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip) {
        setError("There is no text on your clipboard.");
        return;
      }
      changeText(text + clip);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    } catch {
      setError("Clipboard access blocked. Paste directly into the field.");
    }
  }

  async function analyse() {
    if (busy) return;
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Paste a client request of 1 to 8,000 characters first.");
      textareaRef.current?.focus();
      return;
    }
    if (count > 8000) {
      setError("Shorten the request to 8,000 characters or fewer.");
      textareaRef.current?.focus();
      return;
    }
    if (seconds > 0) return;
    setConfirmReplace(false);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await runScopeReview({
        text,
        project_type: type,
        pack: packIsCustom && pack ? pack : undefined,
      });
      onAnalyzed(result, text, type);
      onNavigate("workspace");
    } catch (err) {
      if (err instanceof ScopeApiError) {
        if (err.status === 429 && err.retryAfterSeconds) {
          setRetryAt(Date.now() + err.retryAfterSeconds * 1000);
          setError("Too many requests. Wait for the timer and try again.");
        } else {
          setError(err.message);
        }
      } else {
        setError("Scope analysis failed unexpectedly. Your request is still here.");
      }
    } finally {
      setBusy(false);
    }
  }

  function requestAnalyse() {
    if (busy) return;
    const trimmed = text.trim();
    if (!trimmed || count > 8000) {
      setError(
        !trimmed
          ? "Paste a client request of 1 to 8,000 characters first."
          : "Shorten the request to 8,000 characters or fewer.",
      );
      textareaRef.current?.focus();
      return;
    }
    if (existingAnalysis) {
      setConfirmReplace(true);
      return;
    }
    void analyse();
  }

  const selectedBook = pack?.rulebooks[type] ?? null;
  const baselineKey = selectedBook?.baseline_key ?? type;
  const baseline = pack
    ? pack.effort_table.baselines[baselineKey as ProjectType] ?? null
    : null;
  const vagueTriggers = pack?.vague_triggers ?? [];

  return (
    <div className="sg-page">
      {existingAnalysis && (
        <div className="sg-banner sg-banner-info">
          <div className="sg-banner-icon" aria-hidden="true">
            <FileText />
          </div>
          <div className="sg-banner-copy">
            <strong>Current scope is loaded</strong>
            <p>
              {existingAnalysis.rulebook.label} · Risk {existingAnalysis.risk_score}
              /100 ({existingAnalysis.risk_band}) ·{" "}
              {existingAnalysis.counts.confirmed} confirmed,{" "}
              {existingAnalysis.counts.unclear} unclear,{" "}
              {existingAnalysis.counts.missing} missing.
            </p>
          </div>
          <div className="sg-actions">
            <button
              type="button"
              className="sg-button sg-button-primary"
              onClick={() => onNavigate("workspace")}
            >
              Open workspace
              <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className="sg-intake-grid">
        <section className="sg-panel sg-intake-form">
          <div className="sg-panel-head">
            <div>
              <p className="sg-step-label">Step 1</p>
              <h2 className="sg-panel-title">Paste the client message</h2>
              <p className="sg-panel-subtitle">
                Use the client&apos;s own words. Every confirmed or unclear
                finding will quote this text verbatim.
              </p>
            </div>
            <span className={`sg-char-count ${tooLong ? "is-over" : ""}`}>
              {count.toLocaleString("en-IN")} / 8,000
            </span>
          </div>

          <label className="sg-field-label" htmlFor="sg-intake-text">
            Client request
          </label>
          <textarea
            id="sg-intake-text"
            ref={textareaRef}
            className="sg-textarea sg-intake-textarea"
            value={text}
            onChange={(event) => changeText(event.target.value)}
            placeholder="e.g. We need a modern online store with UPI payments, GST invoices and a refund policy. Launch in 3 weeks. Who updates stock?"
            rows={11}
            spellCheck
            aria-describedby="sg-intake-help"
            disabled={busy}
          />
          <div className="sg-field-foot" id="sg-intake-help">
            <span>
              The text stays in this browser tab and is sent to your local
              ScopeGuard backend for deterministic analysis.
            </span>
            <div className="sg-inline-actions">
              <button
                type="button"
                className="sg-text-button"
                onClick={() => void pasteFromClipboard()}
                disabled={busy}
              >
                <Clipboard aria-hidden="true" /> Paste
              </button>
              <button
                type="button"
                className="sg-text-button"
                onClick={clearText}
                disabled={busy || !text}
              >
                <X aria-hidden="true" /> Clear
              </button>
            </div>
          </div>

          <div className="sg-samples">
            <p className="sg-field-label">
              <Sparkles aria-hidden="true" /> Or load a sample message
            </p>
            <div className="sg-sample-row">
              {PROJECT_TYPES.map((sampleType) => (
                <button
                  key={sampleType}
                  type="button"
                  className="sg-sample-button"
                  onClick={() => useSample(sampleType)}
                  disabled={busy}
                >
                  {PROJECT_META[sampleType].shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="sg-field-block">
            <p className="sg-step-label">Step 2</p>
            <h2 className="sg-panel-title sg-field-title">Choose the project type</h2>
            <div className="sg-type-grid" role="radiogroup" aria-label="Project type">
              {PROJECT_TYPES.map((option) => {
                const meta = PROJECT_META[option];
                const active = type === option;
                const ruleCount = pack?.rulebooks[option]?.items.length;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`sg-type-card ${active ? "is-active" : ""}`}
                    onClick={() => {
                      setType(option);
                      setError("");
                    }}
                    disabled={busy}
                  >
                    <span className="sg-type-card-top">
                      <strong>{meta.shortLabel}</strong>
                      <span className="sg-radio-dot" aria-hidden="true" />
                    </span>
                    <span className="sg-type-desc">{meta.description}</span>
                    {typeof ruleCount === "number" && (
                      <span className="sg-type-meta">{ruleCount} rule checks</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="sg-alert sg-alert-error" role="alert">
              <Info aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {notice && !error && (
            <div className="sg-alert sg-alert-neutral" role="status">
              <Info aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}
          {confirmReplace && existingAnalysis && (
            <div className="sg-inline-confirm" role="alertdialog" aria-label="Replace current scope">
              <p>
                Running a new analysis replaces the current workspace and clears
                its approved v1 snapshot and change-check history.
              </p>
              <div className="sg-actions">
                <button
                  type="button"
                  className="sg-button sg-button-primary"
                  onClick={() => void analyse()}
                  disabled={busy}
                >
                  Replace &amp; analyse
                  <ArrowRight aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="sg-button sg-button-quiet"
                  onClick={() => setConfirmReplace(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="sg-intake-actions">
            <button
              type="button"
              className="sg-button sg-button-primary sg-button-large"
              onClick={requestAnalyse}
              disabled={busy || seconds > 0 || !text.trim() || tooLong}
            >
              {busy ? (
                <>
                  <LoaderCircle className="sg-spin" aria-hidden="true" />
                  Analysing scope…
                </>
              ) : seconds > 0 ? (
                `Retry in ${formatCountdown(seconds)}`
              ) : (
                <>
                  Analyze scope
                  <ArrowRight aria-hidden="true" />
                </>
              )}
            </button>
            <p className="sg-helper-text">
              Deterministic rulebook review · ~10 requests/minute per IP · No
              account needed.
            </p>
          </div>
        </section>

        <aside className="sg-intake-side">
          <section className="sg-panel sg-rulebook-preview">
            <div className="sg-panel-head">
              <div>
                <p className="sg-step-label">Rulebook preview</p>
                <h2 className="sg-panel-title">
                  {selectedBook ? selectedBook.label : PROJECT_META[type].label}
                </h2>
              </div>
              {packIsCustom ? (
                <span className="sg-chip sg-chip-warn">Custom pack</span>
              ) : (
                <span className="sg-chip">
                  {pack ? `v${pack.version}` : "Built-in"}
                </span>
              )}
            </div>

            {packLoading && (
              <p className="sg-helper-text">
                <LoaderCircle className="sg-spin" aria-hidden="true" /> Loading
                built-in rulebook pack…
              </p>
            )}
            {packError && (
              <div className="sg-alert sg-alert-error" role="alert">
                <Info aria-hidden="true" />
                <span>{packError}</span>
                <button
                  type="button"
                  className="sg-text-button"
                  onClick={onRetryPack}
                >
                  Retry
                </button>
              </div>
            )}

            <p className="sg-preview-desc">
              {selectedBook?.description ?? PROJECT_META[type].description}
            </p>

            {baseline && (
              <div className="sg-baseline-card">
                <div className="sg-baseline-head">
                  <BookOpen aria-hidden="true" />
                  <div>
                    <strong>India-first baseline</strong>
                    <span>{baseline.label}</span>
                  </div>
                </div>
                <div className="sg-baseline-stats">
                  <div>
                    <span>Hours</span>
                    <strong>{formatNumber(baseline.hours)}</strong>
                  </div>
                  <div>
                    <span>Days</span>
                    <strong>{baseline.days}</strong>
                  </div>
                  <div>
                    <span>Indicative INR</span>
                    <strong>{formatInrRange(baseline.inr_min, baseline.inr_max)}</strong>
                  </div>
                </div>
              </div>
            )}

            {selectedBook && (
              <div className="sg-preview-section">
                <h3>
                  Checks in this rulebook
                  <span className="sg-count-chip">{selectedBook.items.length}</span>
                </h3>
                <ul className="sg-mini-list">
                  {selectedBook.items.slice(0, 6).map((item) => (
                    <li key={item.id}>
                      <span>{item.label}</span>
                      <span className="sg-mini-cat">{item.category}</span>
                    </li>
                  ))}
                </ul>
                {selectedBook.items.length > 6 && (
                  <details className="sg-details">
                    <summary>
                      Show all {selectedBook.items.length} rule checks
                    </summary>
                    <ul className="sg-mini-list">
                      {selectedBook.items.slice(6).map((item) => (
                        <li key={item.id}>
                          <span>{item.label}</span>
                          <span className="sg-mini-cat">{item.category}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            {vagueTriggers.length > 0 && (
              <div className="sg-preview-section">
                <h3>
                  Vague-word triggers
                  <span className="sg-count-chip">{vagueTriggers.length}</span>
                </h3>
                <div className="sg-chip-cloud">
                  {vagueTriggers.slice(0, 14).map((trigger) => (
                    <span
                      key={trigger.word}
                      className="sg-word-chip"
                      title={trigger.why}
                    >
                      {trigger.word}
                    </span>
                  ))}
                  {vagueTriggers.length > 14 && (
                    <span className="sg-word-chip sg-word-chip-more">
                      +{vagueTriggers.length - 14} more
                    </span>
                  )}
                </div>
                <p className="sg-helper-text">
                  These words add risk points and generate a clarifying question
                  with a verbatim quote.
                </p>
              </div>
            )}

            <div className="sg-preview-foot">
              <ShieldCheck aria-hidden="true" />
              <p>
                Edit rulebooks and INR bands on the{" "}
                <button
                  type="button"
                  className="sg-link-button"
                  onClick={() => onNavigate("rules")}
                >
                  Rules &amp; Effort
                </button>{" "}
                page. Custom packs live only in this browser session.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
