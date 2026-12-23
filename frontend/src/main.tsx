import "@fontsource-variable/manrope";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./briefready/briefready.css";

import { createRoot } from "react-dom/client";
import {
  CircleCheck,
  CircleDashed,
  CircleHelp,
  FileText,
  ListChecks,
  MessagesSquare,
  ScanText,
} from "lucide-react";
import { BriefReadyApp } from "./briefready/App";

/* --------------------------------------------------------------------------
 * Legacy BriefReady exports kept for existing modules (Review.tsx and
 * intakeHelper.ts) so the old workspace stays type-safe while BriefReady is
 * the active app shell. The live routes are rendered by BriefReadyApp.
 * ------------------------------------------------------------------------ */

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

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(<BriefReadyApp />);
}
