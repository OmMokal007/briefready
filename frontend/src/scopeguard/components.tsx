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
    <span className={`sg-pill sg-pill-${status.toLowerCase()}`}>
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
      className={`sg-ring-wrap ${compact ? "sg-ring-wrap-compact" : ""}`}
      aria-label={`Risk score ${score} out of 100, ${band}`}
    >
      <svg className="sg-ring" viewBox="0 0 104 104" role="img" aria-hidden="true">
        <circle className="sg-ring-track" cx="52" cy="52" r={radius} />
        <circle
          className={`sg-ring-value sg-ring-${tone}`}
          cx="52"
          cy="52"
          r={radius}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 52 52)"
        />
        <text className="sg-ring-number" x="52" y="59" textAnchor="middle">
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
    <span className={`sg-pill sg-pill-tone-${tone}`}>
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
    <span className={`sg-classification sg-classification-${classification}`}>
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
      className={`sg-button sg-button-quiet ${compact ? "sg-button-compact" : ""}`}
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
      className={`sg-button sg-button-quiet ${compact ? "sg-button-compact" : ""}`}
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
      className={`sg-button sg-button-quiet ${compact ? "sg-button-compact" : ""}`}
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
    <section className={`sg-panel ${className}`}>
      {(title || actions) && (
        <div className="sg-panel-head">
          <div>
            {title && <h2 className="sg-panel-title">{title}</h2>}
            {subtitle && <p className="sg-panel-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="sg-actions">{actions}</div>}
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
    <div className={`sg-checklist ${compact ? "sg-checklist-compact" : ""}`}>
      {groups.map((group) => {
        const groupItems = items.filter((item) => item.group === group.key);
        if (!groupItems.length) return null;
        return (
          <div className="sg-checklist-group" key={group.key}>
            <h3 className="sg-checklist-title">
              {group.title}
              <span className="sg-count-chip">
                {groupItems.filter((item) => item.done).length}/
                {groupItems.length}
              </span>
            </h3>
            <ul className="sg-checklist-list">
              {groupItems.map((item) => (
                <li key={item.id} className={item.done ? "is-done" : ""}>
                  <label className="sg-check-row">
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => onToggle?.(item.id)}
                      disabled={!onToggle}
                    />
                    <span className="sg-check-box" aria-hidden="true">
                      <Check />
                    </span>
                    <span className="sg-check-copy">
                      <span className="sg-check-label">{item.label}</span>
                      {!compact && item.hint && (
                        <span className="sg-check-hint">{item.hint}</span>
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
    <span className={`sg-icon-badge sg-tone-${tone}`} aria-hidden="true">
      <Icon />
    </span>
  );
}
