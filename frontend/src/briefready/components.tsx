import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Clock,
  Copy,
  Download,
  FileText,
  Printer,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import {
  timelineLabel,
  timelineTone,
  type ChecklistItem,
} from "./model";
import {
  copyToClipboard,
  downloadMarkdown,
  printDocument,
} from "./markdown";
import type {
  FindingStatus,
  RiskBand,
  ScopeChangeClassification,
  TimelineRealism,
} from "./types";

export function StatusPill({ status }: { status: FindingStatus }) {
  const Icon =
    status === "Confirmed"
      ? CircleCheck
      : status === "Unclear"
        ? CircleHelp
        : CircleDashed;
  return (
    <span className={`br-pill br-pill-${status.toLowerCase()}`}>
      <Icon aria-hidden="true" />
      {status}
    </span>
  );
}

export function RiskRing({
  score,
  band,
  compact = false,
}: {
  score: number;
  band: RiskBand;
  compact?: boolean;
}) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference * (1 - clamped / 100);
  const tone = band.toLowerCase();
  return (
    <div
      className={`br-ring-wrap ${compact ? "br-ring-wrap-compact" : ""}`}
      aria-label={`Risk score ${score} out of 100, ${band}`}
    >
      <svg className="br-ring" viewBox="0 0 104 104" role="img" aria-hidden="true">
        <circle className="br-ring-track" cx="52" cy="52" r={radius} />
        <circle
          className={`br-ring-value br-ring-${tone}`}
          cx="52"
          cy="52"
          r={radius}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 52 52)"
        />
        <text className="br-ring-number" x="52" y="59" textAnchor="middle">
          {score}
        </text>
      </svg>
    </div>
  );
}

export function TimelineBadge({ timeline }: { timeline: TimelineRealism }) {
  const tone = timelineTone(timeline.status);
  const Icon =
    timeline.status === "comfortable"
      ? CircleCheck
      : timeline.status === "unrealistic"
        ? TriangleAlert
        : timeline.status === "tight"
          ? Clock
          : CircleHelp;
  return (
    <span className={`br-pill br-pill-tone-${tone}`}>
      <Icon aria-hidden="true" />
      {timelineLabel(timeline.status)}
    </span>
  );
}

export function ClassificationBadge({
  classification,
  label,
}: {
  classification: ScopeChangeClassification;
  label: string;
}) {
  const Icon =
    classification === "in_scope"
      ? ShieldCheck
      : classification === "out_of_scope"
        ? ShieldAlert
        : TriangleAlert;
  return (
    <span className={`br-classification br-classification-${classification}`}>
      <Icon aria-hidden="true" />
      {label}
    </span>
  );
}

export function CopyButton({
  text,
  label = "Copy",
  compact = false,
}: {
  text: string;
  label?: string;
  compact?: boolean;
}) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const timer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  async function handleCopy() {
    try {
      await copyToClipboard(text);
      setState("copied");
    } catch {
      setState("error");
    }
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2200);
  }

  return (
    <button
      type="button"
      className={`br-button br-button-quiet ${compact ? "br-button-compact" : ""}`}
      onClick={() => void handleCopy()}
    >
      {state === "copied" ? (
        <Check aria-hidden="true" />
      ) : (
        <Copy aria-hidden="true" />
      )}
      {state === "copied" ? "Copied" : state === "error" ? "Copy failed" : label}
    </button>
  );
}

export function DownloadButton({
  filename,
  content,
  label = "Download Markdown",
  compact = false,
}: {
  filename: string;
  content: string;
  label?: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      className={`br-button br-button-quiet ${compact ? "br-button-compact" : ""}`}
      onClick={() => downloadMarkdown(filename, content)}
    >
      <Download aria-hidden="true" />
      {label}
    </button>
  );
}

export function PrintButton({
  label = "Print / Save PDF",
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      className={`br-button br-button-quiet ${compact ? "br-button-compact" : ""}`}
      onClick={printDocument}
    >
      <Printer aria-hidden="true" />
      {label}
    </button>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className = "",
}: {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`br-panel ${className}`}>
      {(title || actions) && (
        <div className="br-panel-head">
          <div>
            {title && <h2 className="br-panel-title">{title}</h2>}
            {subtitle && <p className="br-panel-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="br-actions">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function ChecklistView({
  items,
  onToggle,
  compact = false,
}: {
  items: ChecklistItem[];
  onToggle?: (id: string) => void;
  compact?: boolean;
}) {
  const groups: Array<{ key: ChecklistItem["group"]; title: string }> = [
    { key: "scope", title: "Scope coverage" },
    { key: "delivery", title: "Delivery gates" },
  ];
  return (
    <div className={`br-checklist ${compact ? "br-checklist-compact" : ""}`}>
      {groups.map((group) => {
        const groupItems = items.filter((item) => item.group === group.key);
        if (!groupItems.length) return null;
        return (
          <div className="br-checklist-group" key={group.key}>
            <h3 className="br-checklist-title">
              {group.title}
              <span className="br-count-chip">
                {groupItems.filter((item) => item.done).length}/
                {groupItems.length}
              </span>
            </h3>
            <ul className="br-checklist-list">
              {groupItems.map((item) => (
                <li key={item.id} className={item.done ? "is-done" : ""}>
                  <label className="br-check-row">
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => onToggle?.(item.id)}
                      disabled={!onToggle}
                    />
                    <span className="br-check-box" aria-hidden="true">
                      <Check />
                    </span>
                    <span className="br-check-copy">
                      <span className="br-check-label">{item.label}</span>
                      {!compact && item.hint && (
                        <span className="br-check-hint">{item.hint}</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function IconBadge({
  icon,
  tone = "neutral",
}: {
  icon: "file" | "shield" | "warn" | "clock";
  tone?: "neutral" | "low" | "moderate" | "high";
}) {
  const Icon =
    icon === "file"
      ? FileText
      : icon === "shield"
        ? ShieldCheck
        : icon === "warn"
          ? TriangleAlert
          : Clock;
  return (
    <span className={`br-icon-badge br-tone-${tone}`} aria-hidden="true">
      <Icon />
    </span>
  );
}
