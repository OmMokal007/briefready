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
    <div className="br-page">
      {existingAnalysis && (
        <div className="br-banner br-banner-info">
          <div className="br-banner-icon" aria-hidden="true">
            <FileText />
          </div>
          <div className="br-banner-copy">
            <strong>Current scope is loaded</strong>
            <p>
              {existingAnalysis.rulebook.label} · Risk {existingAnalysis.risk_score}
              /100 ({existingAnalysis.risk_band}) ·{" "}
              {existingAnalysis.counts.confirmed} confirmed,{" "}
              {existingAnalysis.counts.unclear} unclear,{" "}
              {existingAnalysis.counts.missing} missing.
            </p>
          </div>
          <div className="br-actions">
            <button
              type="button"
              className="br-button br-button-primary"
              onClick={() => onNavigate("workspace")}
            >
              Open workspace
              <ArrowRight aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className="br-intake-grid">
        <section className="br-panel br-intake-form">
          <div className="br-panel-head">
            <div>
              <p className="br-step-label">Step 1</p>
              <h2 className="br-panel-title">Paste the client message</h2>
              <p className="br-panel-subtitle">
                Use the client&apos;s own words. Every confirmed or unclear
                finding will quote this text verbatim.
              </p>
            </div>
            <span className={`br-char-count ${tooLong ? "is-over" : ""}`}>
              {count.toLocaleString("en-IN")} / 8,000
            </span>
          </div>

          <label className="br-field-label" htmlFor="br-intake-text">
            Client request
          </label>
          <textarea
            id="br-intake-text"
            ref={textareaRef}
            className="br-textarea br-intake-textarea"
            value={text}
            onChange={(event) => changeText(event.target.value)}
            placeholder="e.g. We need a modern online store with UPI payments, GST invoices and a refund policy. Launch in 3 weeks. Who updates stock?"
            rows={11}
            spellCheck
            aria-describedby="br-intake-help"
            disabled={busy}
          />
          <div className="br-field-foot" id="br-intake-help">
            <span>
              The text stays in this browser tab and is sent to your local
              BriefReady backend for deterministic analysis.
            </span>
            <div className="br-inline-actions">
              <button
                type="button"
                className="br-text-button"
                onClick={() => void pasteFromClipboard()}
                disabled={busy}
              >
                <Clipboard aria-hidden="true" /> Paste
              </button>
              <button
                type="button"
                className="br-text-button"
                onClick={clearText}
                disabled={busy || !text}
              >
                <X aria-hidden="true" /> Clear
              </button>
            </div>
          </div>

          <div className="br-samples">
            <p className="br-field-label">
              <Sparkles aria-hidden="true" /> Or load a sample message
            </p>
            <div className="br-sample-row">
              {PROJECT_TYPES.map((sampleType) => (
                <button
                  key={sampleType}
                  type="button"
                  className="br-sample-button"
                  onClick={() => useSample(sampleType)}
                  disabled={busy}
                >
                  {PROJECT_META[sampleType].shortLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="br-field-block">
            <p className="br-step-label">Step 2</p>
            <h2 className="br-panel-title br-field-title">Choose the project type</h2>
            <div className="br-type-grid" role="radiogroup" aria-label="Project type">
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
                    className={`br-type-card ${active ? "is-active" : ""}`}
                    onClick={() => {
                      setType(option);
                      setError("");
                    }}
                    disabled={busy}
                  >
                    <span className="br-type-card-top">
                      <strong>{meta.shortLabel}</strong>
                      <span className="br-radio-dot" aria-hidden="true" />
                    </span>
                    <span className="br-type-desc">{meta.description}</span>
                    {typeof ruleCount === "number" && (
                      <span className="br-type-meta">{ruleCount} rule checks</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="br-alert br-alert-error" role="alert">
              <Info aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {notice && !error && (
            <div className="br-alert br-alert-neutral" role="status">
              <Info aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}
          {confirmReplace && existingAnalysis && (
            <div className="br-inline-confirm" role="alertdialog" aria-label="Replace current scope">
              <p>
                Running a new analysis replaces the current workspace and clears
                its approved v1 snapshot and change-check history.
              </p>
              <div className="br-actions">
                <button
                  type="button"
                  className="br-button br-button-primary"
                  onClick={() => void analyse()}
                  disabled={busy}
                >
                  Replace &amp; analyse
                  <ArrowRight aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="br-button br-button-quiet"
                  onClick={() => setConfirmReplace(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="br-intake-actions">
            <button
              type="button"
              className="br-button br-button-primary br-button-large"
              onClick={requestAnalyse}
              disabled={busy || seconds > 0 || !text.trim() || tooLong}
            >
              {busy ? (
                <>
                  <LoaderCircle className="br-spin" aria-hidden="true" />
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
            <p className="br-helper-text">
              Deterministic rulebook review · ~10 requests/minute per IP · No
              account needed.
            </p>
          </div>
        </section>

        <aside className="br-intake-side">
          <section className="br-panel br-rulebook-preview">
            <div className="br-panel-head">
              <div>
                <p className="br-step-label">Rulebook preview</p>
                <h2 className="br-panel-title">
                  {selectedBook ? selectedBook.label : PROJECT_META[type].label}
                </h2>
              </div>
              {packIsCustom ? (
                <span className="br-chip br-chip-warn">Custom pack</span>
              ) : (
                <span className="br-chip">
                  {pack ? `v${pack.version}` : "Built-in"}
                </span>
              )}
            </div>

            {packLoading && (
              <p className="br-helper-text">
                <LoaderCircle className="br-spin" aria-hidden="true" /> Loading
                built-in rulebook pack…
              </p>
            )}
            {packError && (
              <div className="br-alert br-alert-error" role="alert">
                <Info aria-hidden="true" />
                <span>{packError}</span>
                <button
                  type="button"
                  className="br-text-button"
                  onClick={onRetryPack}
                >
                  Retry
                </button>
              </div>
            )}

            <p className="br-preview-desc">
              {selectedBook?.description ?? PROJECT_META[type].description}
            </p>

            {baseline && (
              <div className="br-baseline-card">
                <div className="br-baseline-head">
                  <BookOpen aria-hidden="true" />
                  <div>
                    <strong>India-first baseline</strong>
                    <span>{baseline.label}</span>
                  </div>
                </div>
                <div className="br-baseline-stats">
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
              <div className="br-preview-section">
                <h3>
                  Checks in this rulebook
                  <span className="br-count-chip">{selectedBook.items.length}</span>
                </h3>
                <ul className="br-mini-list">
                  {selectedBook.items.slice(0, 6).map((item) => (
                    <li key={item.id}>
                      <span>{item.label}</span>
                      <span className="br-mini-cat">{item.category}</span>
                    </li>
                  ))}
                </ul>
                {selectedBook.items.length > 6 && (
                  <details className="br-details">
                    <summary>
                      Show all {selectedBook.items.length} rule checks
                    </summary>
                    <ul className="br-mini-list">
                      {selectedBook.items.slice(6).map((item) => (
                        <li key={item.id}>
                          <span>{item.label}</span>
                          <span className="br-mini-cat">{item.category}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            {vagueTriggers.length > 0 && (
              <div className="br-preview-section">
                <h3>
                  Vague-word triggers
                  <span className="br-count-chip">{vagueTriggers.length}</span>
                </h3>
                <div className="br-chip-cloud">
                  {vagueTriggers.slice(0, 14).map((trigger) => (
                    <span
                      key={trigger.word}
                      className="br-word-chip"
                      title={trigger.why}
                    >
                      {trigger.word}
                    </span>
                  ))}
                  {vagueTriggers.length > 14 && (
                    <span className="br-word-chip br-word-chip-more">
                      +{vagueTriggers.length - 14} more
                    </span>
                  )}
                </div>
                <p className="br-helper-text">
                  These words add risk points and generate a clarifying question
                  with a verbatim quote.
                </p>
              </div>
            )}

            <div className="br-preview-foot">
              <ShieldCheck aria-hidden="true" />
              <p>
                Edit rulebooks and INR bands on the{" "}
                <button
                  type="button"
                  className="br-link-button"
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
