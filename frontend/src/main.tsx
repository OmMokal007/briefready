import "@fontsource-variable/manrope";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./style.css";
import "./review.css";
import "./intake.css";

import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Clipboard,
  FileText,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  MessagesSquare,
  Plus,
  ScanText,
  ShieldCheck,
  Shuffle,
  X,
} from "lucide-react";
import ReviewView from "./Review";

export const statuses = ["Confirmed", "Unclear", "Missing"] as const;
export type Status = (typeof statuses)[number];
export type Point = { category: string; status: Status; quote: string | null };
export type Review = {
  points: Point[];
  vague: string[];
  questions: string[];
  mode: "Groq" | "Local demo";
};
export type Line = { id: number; value: string; done: boolean };
export const unknown = "To be confirmed";
export const statusIcons = {
  Confirmed: CircleCheck,
  Unclear: CircleHelp,
  Missing: CircleDashed,
};
export const tabs = {
  Review: ScanText,
  "Project brief": FileText,
  Checklist: ListChecks,
  "Client questions": MessagesSquare,
};
export type Tab = keyof typeof tabs;

export const categories = new Set([
  "Deliverables",
  "Features",
  "Exclusions",
  "Pages",
  "Content",
  "Deadline",
  "Design",
  "Acceptance",
  "Responsibilities",
  "Constraints",
]);

export function isReview(
  value: unknown,
  source: string,
  mode: Review["mode"],
): value is Review {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<Review>;
  const cited = (s: unknown): s is string =>
    typeof s === "string" && s.trim().length > 0 && source.includes(s);
  return (
    data.mode === mode &&
    Array.isArray(data.points) &&
    data.points.length > 0 &&
    data.points.every(
      (p) =>
        p &&
        categories.has(p.category) &&
        statuses.includes(p.status) &&
        (p.status === "Missing" ? p.quote === null : cited(p.quote)),
    ) &&
    Array.isArray(data.vague) &&
    data.vague.every(cited) &&
    Array.isArray(data.questions) &&
    data.questions.length <= 5 &&
    data.questions.every(
      (q) => typeof q === "string" && q.trim().endsWith("?"),
    )
  );
}

type Mode = Review["mode"];
type Info =
  | "How it works"
  | "Privacy"
  | "Start a new request?"
  | "Replace this review?";

async function fetchStatus(): Promise<Mode | undefined> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch("/api/status", {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) return undefined;
    const data: unknown = await response.json().catch(() => null);
    if (
      data &&
      typeof data === "object" &&
      "mode" in data &&
      ((data as { mode?: unknown }).mode === "Local demo" ||
        (data as { mode?: unknown }).mode === "Groq")
    ) {
      return (data as { mode: Mode }).mode;
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(timer);
  }
}

function formatCountdown(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function detailFrom(data: unknown): string | null {
  if (data && typeof data === "object" && "detail" in data) {
    const detail = (data as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
  }
  return null;
}

function App() {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode | undefined>(undefined);
  const [error, setError] = useState("");
  const [infoLine, setInfoLine] = useState("");
  const [busy, setBusy] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [session, setSession] = useState<{
    source: string;
    result: Review;
  } | null>(null);
  const [editing, setEditing] = useState(true);
  const [info, setInfo] = useState<Info>("Privacy");

  const pendingRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const count = Array.from(text).length;
  const changed = !!session && text !== session.source;

  useEffect(() => {
    let active = true;
    void fetchStatus().then((nextMode) => {
      if (!active) return;
      if (nextMode) {
        setMode(nextMode);
      } else {
        setError(
          "Could not reach the review service. Check your connection and try again.",
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!editing) {
      headingRef.current?.focus({ preventScroll: true });
    } else if (session) {
      textareaRef.current?.focus();
    }
    window.scrollTo(0, 0);
  }, [editing, session]);

  useEffect(() => {
    if (!retryAt) {
      setSeconds(0);
      return;
    }
    const update = () => {
      const remaining = Math.max(
        0,
        Math.ceil((retryAt - Date.now()) / 1000),
      );
      setSeconds(remaining);
      if (remaining === 0) {
        setRetryAt(0);
      }
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [retryAt]);

  function help(title: Info) {
    setInfo(title);
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }

  function closeDialog() {
    dialogRef.current?.close();
  }

  function changeText(value: string) {
    setText(value);
    setError("");
    setInfoLine("");
  }

  function toggleExample() {
    if (busy) return;
    if (text.length === 0) {
      setText("Build a modern website quickly");
      setError("");
      setInfoLine("");
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    } else {
      setText("");
      setError("");
      setInfoLine("");
    }
  }

  async function pasteFromClipboard() {
    const field = textareaRef.current;
    if (!field || busy) return;
    const before = text;
    const start = field.selectionStart ?? before.length;
    const end = field.selectionEnd ?? before.length;
    try {
      const clip = await navigator.clipboard.readText();
      if (
        !textareaRef.current ||
        field.value !== before ||
        field.disabled
      ) {
        return;
      }
      if (!clip) {
        setError("There is no text on your clipboard.");
        return;
      }
      const nextText =
        before.slice(0, start) + clip + before.slice(end);
      setText(nextText);
      setError("");
      setInfoLine("");
      window.requestAnimationFrame(() => {
        const current = textareaRef.current;
        if (!current || current.disabled) return;
        const caret = start + clip.length;
        current.focus();
        current.setSelectionRange(caret, caret);
      });
    } catch {
      setError("Clipboard access blocked. Paste directly into the field.");
    }
  }

  function restorePrevious() {
    if (!session) return;
    setText(session.source);
    setError("");
    setInfoLine("");
    setEditing(false);
  }

  function appendGuidedAnswers(addition: string) {
    if (busy || !addition.trim()) return;
    const base = text.trimEnd();
    const next = base ? `${base}\n\n${addition.trim()}` : addition.trim();
    if (Array.from(next).length > 8000) {
      setError(
        "Adding these answers would exceed 8,000 characters. Shorten the request first.",
      );
      setEditing(true);
      return;
    }
    setText(next);
    setEditing(true);
    setError("");
    setInfoLine(
      "Client answers added as [Client answer] notes. Review the request again when ready.",
    );
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }

  function cancel() {
    pendingRef.current?.abort();
  }

  async function review(replace = false) {
    if (busy || pendingRef.current) return;
    if (!text.trim() || count > 8000) {
      setError("Enter a request of 1 to 8,000 characters.");
      textareaRef.current?.focus();
      return;
    }
    if (session && !changed) {
      setText(session.source);
      setEditing(false);
      return;
    }
    if (seconds > 0) return;
    if (changed && !replace) {
      help("Replace this review?");
      return;
    }

    setBusy(true);
    setError("");
    setInfoLine("");
    const controller = new AbortController();
    pendingRef.current = controller;
    const timer = window.setTimeout(
      () => controller.abort("timeout"),
      45000,
    );

    try {
      let activeMode = mode;
      if (!activeMode) {
        const nextMode = await fetchStatus();
        if (nextMode) {
          setMode(nextMode);
          setInfoLine(
            "Connected. Check the processing notice below, then review your request.",
          );
          return;
        }
        setError(
          "Could not reach the review service. Check your connection and try again.",
        );
        return;
      }

      const response = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, mode: activeMode }),
        signal: controller.signal,
      });
      const data: unknown = await response.json().catch(() => null);
      if (controller.signal.aborted) throw "Canceled";

      if (!response.ok) {
        if (response.status === 409) {
          const nextMode = await fetchStatus();
          if (nextMode) setMode(nextMode);
          return;
        }
        if (response.status === 429) {
          const header = response.headers.get("Retry-After");
          const parsed = header === null ? NaN : Number(header);
          const delay = Number.isFinite(parsed)
            ? Math.min(86400, Math.max(1, Math.floor(parsed)))
            : 60;
          setRetryAt(Date.now() + delay * 1000);
          return;
        }
        setError(
          detailFrom(data) ?? "The review failed. Please retry.",
        );
        return;
      }

      if (!isReview(data, text, activeMode)) {
        setError(
          "The review could not be verified. Your request is still here. Please retry.",
        );
        return;
      }

      setSession({ source: text, result: data });
      setEditing(false);
    } catch {
      if (controller.signal.aborted) {
        if (controller.signal.reason === "timeout") {
          setError(
            "The review timed out. Your text is ready to retry.",
          );
        } else {
          setError(
            "Stopped waiting for the review. Your text is still here.",
          );
        }
      } else {
        setError(
          "Could not reach the review service. Check your connection and try again.",
        );
      }
    } finally {
      window.clearTimeout(timer);
      if (pendingRef.current === controller) {
        pendingRef.current = null;
      }
      setBusy(false);
    }
  }

  function confirmDialog() {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    if (info === "Start a new request?") {
      setSession(null);
      setText("");
      setEditing(true);
      setError("");
      setInfoLine("");
      setRetryAt(0);
      setSeconds(0);
    } else if (info === "Replace this review?") {
      void review(true);
    }
  }

  const noticeText =
    mode === "Local demo"
      ? "Local demo. Processed on this computer."
      : mode === "Groq"
        ? "Sent to Groq for review. See data retention."
        : "Check how your request is processed.";

  const primaryLabel = busy
    ? "Reviewing…"
    : seconds > 0
      ? `Retry in ${formatCountdown(seconds)}`
      : session && !changed
        ? "Return to review"
        : "Review request";

  const privacyModeText =
    mode === "Local demo"
      ? "This demo uses limited English matching rules on this computer. No request is sent to Groq."
      : "Submitting sends the original message to Groq. If the answer cannot be verified, BriefReady may send it once more. Remove sensitive details first.";

  return (
    <div className={editing ? "home" : "workspace"}>
      <button
        type="button"
        className="skip"
        onClick={(event) => {
          if (editing && !busy) {
            textareaRef.current?.focus();
          } else {
            event.preventDefault();
            document.getElementById("main")?.focus();
          }
        }}
      >
        Skip to content
      </button>

      <header>
        <div className="brand">
          <img src="/icon.svg" alt="" />
          BriefReady
        </div>
        <div className="links">
          <button
            type="button"
            onClick={() => help("How it works")}
          >
            <CircleHelp />
            How it works
          </button>
          <button type="button" onClick={() => help("Privacy")}>
            <ShieldCheck />
            Privacy
          </button>
          {!editing && (
            <button
              type="button"
              className="start-over"
              onClick={() => help("Start a new request?")}
            >
              <Plus />
              New request
            </button>
          )}
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        {editing && (
          <section className="hero" data-enter>
            <svg
              className="plane"
              viewBox="0 0 280 165"
              aria-hidden="true"
            >
              <path
                className="trail"
                d="M3 156C106 154 168 72 120 65S75 164 219 48"
              />
              <g transform="translate(182 8) rotate(6 40 35)">
                <path fill="#86adff" d="M0 27 85 0 34 67 27 41Z" />
                <path
                  fill="#2047bd"
                  d="M27 41 85 0 39 46 34 67Z"
                />
                <path fill="#386cfa" d="M39 46 85 0 67 63Z" />
              </g>
            </svg>

            <h1>
              From vague requests
              <br />
              to <em>clear briefs.</em>
            </h1>
            <p>
              Paste a client message to spot gaps, draft a project brief
              and prepare questions to send back.
            </p>

            <div className="paper" aria-busy={busy}>
              <div className="row">
                <label htmlFor="text">
                  <FileText />
                  Client request
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={toggleExample}
                >
                  {text.length === 0 ? (
                    <>
                      <Shuffle />
                      Try an example
                    </>
                  ) : (
                    <>
                      <X />
                      Clear
                    </>
                  )}
                </button>
              </div>

              <textarea
                id="text"
                ref={textareaRef}
                value={text}
                disabled={busy}
                placeholder="Paste your client’s email, message, or project notes here…"
                aria-describedby="counter processing request-error"
                aria-invalid={
                  count > 8000 || (!!error && !text.trim())
                }
                onChange={(event) => changeText(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    (event.ctrlKey || event.metaKey)
                  ) {
                    event.preventDefault();
                    void review();
                  }
                }}
              />

              <div id="request-error">
                {error && <div role="alert">{error}</div>}
                {seconds > 0 && (
                  <div role="status">
                    Review limit reached. You can keep editing while you
                    wait.
                  </div>
                )}
                {seconds === 0 && infoLine && (
                  <div role="status">{infoLine}</div>
                )}
              </div>

              <div className="row actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void pasteFromClipboard()}
                >
                  <Clipboard />
                  Paste
                </button>
                <small
                  id="counter"
                  className={count > 8000 ? "over" : undefined}
                >
                  {count.toLocaleString("en-US")} / 8,000
                </small>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || seconds > 0}
                  onClick={() => void review()}
                >
                  {primaryLabel}
                  {busy ? (
                    <LoaderCircle className="spin" />
                  ) : seconds > 0 ? null : (
                    <ArrowRight />
                  )}
                </button>
              </div>
            </div>

            {busy && (
              <div className="progress">
                <LoaderCircle className="spin" aria-hidden="true" />
                <span role="status">
                  Checking the request and matching quotes…
                </span>
                <button type="button" onClick={cancel}>
                  Cancel
                </button>
              </div>
            )}

            {changed && (
              <button
                type="button"
                className="restore"
                onClick={restorePrevious}
              >
                Return to previous review
              </button>
            )}

            <button
              type="button"
              id="processing"
              className="note"
              onClick={() => help("Privacy")}
            >
              <LockKeyhole />
              {noticeText}
            </button>
          </section>
        )}

        {session && (
          <div hidden={editing}>
            <ReviewView
              key={session.source}
              source={session.source}
              result={session.result}
              headingRef={headingRef}
              onEdit={() => setEditing(true)}
              onAppendAnswers={appendGuidedAnswers}
            />
          </div>
        )}
      </main>

      <dialog ref={dialogRef} aria-labelledby="dialog-title">
        <div className="row">
          <h2 id="dialog-title">{info}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={closeDialog}
          >
            <X />
          </button>
        </div>

        {info === "Privacy" && (
          <div className="policy">
            <p>
              BriefReady keeps your request and edits in memory until you
              start over or reload. {privacyModeText}
            </p>
            {mode !== "Local demo" && (
              <p>
                Groq may keep inputs and outputs for up to 30 days for
                reliability or abuse investigations, unless Zero Data
                Retention is enabled or longer retention is required by
                law.{" "}
                <a
                  href="https://console.groq.com/docs/your-data"
                  target="_blank"
                  rel="noreferrer"
                >
                  Groq data policy
                </a>
              </p>
            )}
            <p>
              BriefReady logs response status and duration. Temporary rate
              limits use an in-memory identifier. Your clipboard is
              managed by your device.
            </p>
          </div>
        )}

        {info === "How it works" && (
          <ol>
            <li>
              Paste a client message and choose Review request.
            </li>
            <li>
              Select a quote to see it in context. Check the
              interpretation: an exact quote can still be misunderstood.
            </li>
            <li>
              Only confirmed details go into your draft. Edit the brief,
              check off deliverables and copy your questions in priority
              order.
            </li>
          </ol>
        )}

        {info === "Start a new request?" && (
          <>
            <p>
              Your current request, review and edits will be cleared. Copy
              anything you want to keep first.
            </p>
            <div className="row">
              <button type="button" onClick={closeDialog}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                onClick={confirmDialog}
              >
                Clear and start over
              </button>
            </div>
          </>
        )}

        {info === "Replace this review?" && (
          <>
            <p>
              A successful review will replace your current draft and
              edits. If it fails, you can still return to them.
            </p>
            <div className="row">
              <button type="button" onClick={closeDialog}>
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                onClick={confirmDialog}
              >
                Replace review
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
