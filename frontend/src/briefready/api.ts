import {
  isScopeAnalysis,
  isScopeChangeResult,
  isScopePack,
  type ApprovedScope,
  type ProjectType,
  type ScopeAnalysis,
  type ScopeChangeResult,
  type ScopePack,
} from "./types";

// Optional absolute backend origin for deployed frontends
// (e.g. VITE_API_BASE_URL=https://briefready-api.onrender.com). When empty, the
// app calls same-origin "/api/..." (Vite dev proxy or a Vercel rewrite).
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "")
  .trim()
  .replace(/\/+$/, "");

export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

export class ScopeApiError extends Error {
  status: number;
  retryAfterSeconds: number | null;

  constructor(message: string, status: number, retryAfterSeconds: number | null) {
    super(message);
    this.name = "ScopeApiError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function detailFrom(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const detail = (data as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail.trim()) return detail.trim();
  if (Array.isArray(detail)) {
    const messages = detail
      .map((entry) => {
        if (entry && typeof entry === "object" && "msg" in entry) {
          const msg = (entry as { msg?: unknown }).msg;
          if (typeof msg === "string") return msg;
        }
        return null;
      })
      .filter((entry): entry is string => Boolean(entry));
    if (messages.length) return messages.join(" ");
  }
  if (detail && typeof detail === "object" && "message" in detail) {
    const message = (detail as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  if ("message" in data) {
    const message = (data as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return null;
}

async function requestJson(
  path: string,
  init: RequestInit,
  timeoutMs = 45000,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort("timeout"), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetch(apiUrl(path), {
        ...init,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ScopeApiError(
          "The request timed out. Your text is still here — try again.",
          0,
          null,
        );
      }
      void error;
      throw new ScopeApiError(
        "Could not reach the BriefReady service. Check that the backend is running and try again.",
        0,
        null,
      );
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      let retryAfter: number | null = null;
      if (response.status === 429) {
        const header = response.headers.get("Retry-After");
        const parsed = header === null ? NaN : Number(header);
        retryAfter = Number.isFinite(parsed)
          ? Math.min(86400, Math.max(1, Math.floor(parsed)))
          : 60;
      }
      const message =
        detailFrom(data) ??
        (response.status === 429
          ? "Too many requests. Please wait a moment and try again."
          : `The request failed (HTTP ${response.status}). Please try again.`);
      throw new ScopeApiError(message, response.status, retryAfter);
    }
    return data;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchPack(): Promise<ScopePack> {
  const data = await requestJson(
    "/api/rulebooks",
    { method: "GET", headers: { Accept: "application/json" } },
    20000,
  );
  if (!isScopePack(data)) {
    throw new ScopeApiError(
      "The rulebook pack from the server was not in the expected format.",
      502,
      null,
    );
  }
  return data;
}

export async function runScopeReview(input: {
  text: string;
  project_type: ProjectType;
  pack?: ScopePack;
}): Promise<ScopeAnalysis> {
  const body: Record<string, unknown> = {
    text: input.text,
    project_type: input.project_type,
  };
  if (input.pack) body.pack = input.pack;
  const data = await requestJson("/api/scope-review", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!isScopeAnalysis(data)) {
    throw new ScopeApiError(
      "The analysis response could not be verified. Your text is still here — please try again.",
      502,
      null,
    );
  }
  return data;
}

export async function runScopeCheck(input: {
  project_type: ProjectType;
  approved_scope: ApprovedScope;
  change_request: string;
  pack?: ScopePack;
}): Promise<ScopeChangeResult> {
  const body: Record<string, unknown> = {
    project_type: input.project_type,
    approved_scope: input.approved_scope,
    change_request: input.change_request,
  };
  if (input.pack) body.pack = input.pack;
  const data = await requestJson("/api/scope-check", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });
  if (!isScopeChangeResult(data)) {
    throw new ScopeApiError(
      "The change-check response could not be verified. Please try again.",
      502,
      null,
    );
  }
  return data;
}
