import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Clock,
  IndianRupee,
  Info,
  LoaderCircle,
  MessageCircle,
  Mail,
  Send,
  Sparkles,
} from "lucide-react";
import { runScopeCheck, ScopeApiError } from "./api";
import {
  ClassificationBadge,
  CopyButton,
  DownloadButton,
} from "./components";
import {
  formatDays,
  formatHours,
  formatInr,
  formatInrRange,
} from "./model";
import { changeReportMarkdown } from "./markdown";
import type {
  ApprovedScope,
  ChangeCheckRecord,
  ScopeChangeResult,
  ScopePack,
} from "./types";

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function signedHours(value: number): string {
  if (value === 0) return "0 hours";
  const sign = value > 0 ? "+" : "−";
  return `${sign}${formatHours(Math.abs(value))}`;
}

function signedDays(value: number): string {
  if (value === 0) return "0 days";
  const sign = value > 0 ? "+" : "−";
  return `${sign}${formatDays(Math.abs(value))}`;
}

function signedInr(value: number): string {
  if (value === 0) return formatInr(0);
  const sign = value > 0 ? "+" : "−";
  return `${sign}${formatInr(Math.abs(value))}`;
}

function signedInrRange(min: number, max: number): string {
  if (min === 0 && max === 0) return formatInr(0);
  if (min === max) return signedInr(min);
  return `${signedInr(min)} to ${signedInr(max)}`;
}

const SAMPLE_FOLLOW_UPS: Array<{ label: string; text: string }> = [
  {
    label: "Extra feature ask",
    text: "Can we also add a blog section and user login to the website?",
  },
  {
    label: "Fuzzy tweak request",
    text: "Could you make the homepage feel more modern and better with a few tweaks?",
  },
];

export function ChangeCheckPanel({
  approvedScope,
  pack,
  packIsCustom,
  onResult,
  onNotify,
}: {
  approvedScope: ApprovedScope;
  pack: ScopePack | null;
  packIsCustom: boolean;
  onResult: (record: ChangeCheckRecord) => void;
  onNotify: (message: string, tone?: "good" | "neutral" | "bad") => void;
}) {
  const [changeText, setChangeText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [record, setRecord] = useState<ChangeCheckRecord | null>(null);
  const [replyTab, setReplyTab] = useState<"whatsapp" | "email">("whatsapp");
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const count = Array.from(changeText).length;

  useEffect(() => {
    if (!cooldownUntil) {
      setCooldown(0);
      return;
    }
    const update = () => {
      const remaining = Math.max(
        0,
        Math.ceil((cooldownUntil - Date.now()) / 1000),
      );
      setCooldown(remaining);
      if (remaining === 0) setCooldownUntil(0);
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  // Reset the visible result when the approved snapshot changes underneath us.
  useEffect(() => {
    setRecord(null);
    setError("");
  }, [approvedScope.approved_at]);

  async function check() {
    if (busy) return;
    const trimmed = changeText.trim();
    if (!trimmed) {
      setError("Paste the client's follow-up message first.");
      textareaRef.current?.focus();
      return;
    }
    if (count > 8000) {
      setError("Shorten the follow-up message to 8,000 characters or fewer.");
      textareaRef.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result: ScopeChangeResult = await runScopeCheck({
        project_type: approvedScope.project_type,
        approved_scope: approvedScope,
        change_request: changeText,
        pack: packIsCustom && pack ? pack : undefined,
      });
      const next: ChangeCheckRecord = {
        id: makeId(),
        checked_at: new Date().toISOString(),
        change_request: changeText,
        project_type: approvedScope.project_type,
        result,
      };
      setRecord(next);
      setReplyTab("whatsapp");
      onResult(next);
      const tone =
        result.classification === "in_scope"
          ? "good"
          : result.classification === "out_of_scope"
            ? "bad"
            : "neutral";
      onNotify(`Change checked: ${result.label}.`, tone);
    } catch (err) {
      if (err instanceof ScopeApiError) {
        if (err.status === 429 && err.retryAfterSeconds) {
          setCooldownUntil(Date.now() + err.retryAfterSeconds * 1000);
          setError("Too many requests. Wait for the timer and try again.");
        } else {
          setError(err.message);
        }
      } else {
        setError("The scope check failed unexpectedly. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  function useSample(sample: string) {
    if (busy) return;
    setChangeText(sample);
    setError("");
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }

  const result = record?.result ?? null;
  const resultTone = result
    ? result.classification === "in_scope"
      ? "low"
      : result.classification === "out_of_scope"
        ? "high"
        : "moderate"
    : "low";

  return (
    <div className="br-change-panel">
      <div className="br-change-form">
        <div className="br-field-head">
          <label className="br-field-label" htmlFor="br-change-text">
            Follow-up client message
          </label>
          <span className={`br-char-count ${count > 8000 ? "is-over" : ""}`}>
            {count.toLocaleString("en-IN")} / 8,000
          </span>
        </div>
        <textarea
          id="br-change-text"
          ref={textareaRef}
          className="br-textarea"
          rows={4}
          value={changeText}
          onChange={(event) => {
            setChangeText(event.target.value);
            setError("");
          }}
          placeholder="e.g. Can you also add a blog section and user login? Or: Can you make the checkout feel more modern?"
          disabled={busy}
        />
        <div className="br-sample-row br-sample-row-quiet">
          <span className="br-helper-text">
            <Sparkles aria-hidden="true" /> Try:
          </span>
          {SAMPLE_FOLLOW_UPS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              className="br-sample-button br-sample-button-small"
              onClick={() => useSample(sample.text)}
              disabled={busy}
            >
              {sample.label}
            </button>
          ))}
        </div>
        {error && (
          <div className="br-alert br-alert-error" role="alert">
            <Info aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        <div className="br-change-actions">
          <button
            type="button"
            className="br-button br-button-primary"
            onClick={() => void check()}
            disabled={busy || cooldown > 0 || !changeText.trim() || count > 8000}
          >
            {busy ? (
              <>
                <LoaderCircle className="br-spin" aria-hidden="true" />
                Checking against v1…
              </>
            ) : cooldown > 0 ? (
              `Retry in ${cooldown}s`
            ) : (
              <>
                <Send aria-hidden="true" />
                Check against approved v1
              </>
            )}
          </button>
          <span className="br-helper-text">
            Compared with {approvedScope.project_name} · approved{" "}
            {new Date(approvedScope.approved_at).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </span>
        </div>
      </div>

      {record && result && (
        <article className={`br-result-card br-result-${resultTone}`}>
          <div className="br-result-head">
            <div>
              <p className="br-step-label">Scope check result</p>
              <ClassificationBadge
                classification={result.classification}
                label={result.label}
              />
            </div>
            <DownloadButton
              filename={`scope-change-${record.id.slice(0, 8)}.md`}
              content={changeReportMarkdown(record, approvedScope)}
              label="Download change report"
              compact
            />
          </div>

          <p className="br-result-reason">{result.reason}</p>

          <div className="br-result-quote">
            <span className="br-result-quote-label">Matching brief line</span>
            <p>{result.matching_brief_line}</p>
            {record.result.quote && (
              <blockquote>
                <span>Triggering quote from follow-up</span>
                “{result.quote}”
              </blockquote>
            )}
          </div>

          {result.matched_items.length > 0 && (
            <div className="br-matched-row">
              {result.matched_items.map((item) => (
                <span
                  key={item.id}
                  className={`br-chip ${item.approved ? "br-chip-good" : "br-chip-bad"}`}
                  title={item.quote ?? undefined}
                >
                  {item.label}
                  <small>{item.approved ? "in v1" : "not in v1"}</small>
                </span>
              ))}
            </div>
          )}

          <div className="br-delta-grid">
            <div className="br-delta-card">
              <span className="br-delta-label">
                <Clock aria-hidden="true" /> Extra effort
              </span>
              <strong>{signedHours(result.extra_hours)}</strong>
              <small>{signedDays(result.extra_days)}</small>
            </div>
            <div className="br-delta-card">
              <span className="br-delta-label">
                <IndianRupee aria-hidden="true" /> Estimate delta
              </span>
              <strong>
                {signedInrRange(result.extra_inr_min, result.extra_inr_max)}
              </strong>
              <small>
                {result.estimate_delta.direction === "add"
                  ? "Added to indicative estimate (plus GST)"
                  : result.estimate_delta.direction === "remove"
                    ? "Reduction / credit against indicative estimate"
                    : "No estimate change"}
              </small>
            </div>
          </div>

          {result.estimate_delta.lines.length > 0 && (
            <ul className="br-delta-lines">
              {result.estimate_delta.lines.map((line) => (
                <li key={line.key}>
                  <span>{line.label}</span>
                  <span>
                    {formatHours(line.hours)} ·{" "}
                    {formatInrRange(line.inr_min, line.inr_max)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="br-replies">
            <div className="br-replies-head">
              <div className="br-segmented" role="tablist" aria-label="Reply draft">
                <button
                  type="button"
                  role="tab"
                  aria-selected={replyTab === "whatsapp"}
                  className={replyTab === "whatsapp" ? "is-active" : ""}
                  onClick={() => setReplyTab("whatsapp")}
                >
                  <MessageCircle aria-hidden="true" /> WhatsApp reply
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={replyTab === "email"}
                  className={replyTab === "email" ? "is-active" : ""}
                  onClick={() => setReplyTab("email")}
                >
                  <Mail aria-hidden="true" /> Email reply
                </button>
              </div>
              <CopyButton
                text={
                  replyTab === "whatsapp"
                    ? result.reply.whatsapp
                    : `Subject: ${result.reply.email_subject}\n\n${result.reply.email}`
                }
                label={replyTab === "whatsapp" ? "Copy WhatsApp reply" : "Copy email reply"}
              />
            </div>
            {replyTab === "whatsapp" ? (
              <div className="br-reply-box">
                <span className="br-reply-tag">WhatsApp · ready to send</span>
                <p>{result.reply.whatsapp}</p>
              </div>
            ) : (
              <div className="br-reply-box">
                <span className="br-reply-tag">
                  Subject: {result.reply.email_subject}
                </span>
                <p className="br-reply-email">{result.reply.email}</p>
              </div>
            )}
            <p className="br-helper-text">
              Reply drafts are polite starting points. Review names, taxes and
              delivery dates before sending.
            </p>
          </div>
        </article>
      )}

      {!record && (
        <div className="br-empty-inline">
          <ArrowRight aria-hidden="true" />
          <p>
            Paste the follow-up message above and run the check. BriefReady
            returns in-scope, out-of-scope or unclear with matching brief line,
            effort delta and reply drafts.
          </p>
        </div>
      )}
    </div>
  );
}
