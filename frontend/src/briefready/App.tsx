import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  CircleHelp,
  FilePlus2,
  GitPullRequest,
  LayoutDashboard,
  ScanText,
  ShieldCheck,
  ShieldAlert,
  X,
} from "lucide-react";
import { fetchPack, ScopeApiError } from "./api";
import {
  isApprovedScope,
  isBriefDraft,
  isProjectType,
  isScopeAnalysis,
  isScopeChangeResult,
  isScopePack,
  PAGE_PATHS,
  pageFromPath,
  PROJECT_META,
  PROJECT_TYPES,
  type ApprovedScope,
  type BriefDraft,
  type ChangeCheckRecord,
  type PageKey,
  type ProjectType,
  type ScopeAnalysis,
  type ScopeCheckConfig,
  type ScopePack,
} from "./types";
import {
  normalizeImportedApprovedScope,
} from "./model";
import { IntakePage } from "./pages/IntakePage";
import { WorkspacePage } from "./pages/WorkspacePage";
import { ChangesPage } from "./pages/ChangesPage";
import { RulesPage } from "./pages/RulesPage";

const SESSION_KEY = "briefready:session:v1";

type StoredState = {
  intakeText: string;
  projectType: ProjectType;
  analysis: ScopeAnalysis | null;
  briefDraft: BriefDraft;
  checklist: Record<string, boolean>;
  customQuestions: string[];
  timelineOverrideDays: number | null;
  approvedScope: ApprovedScope | null;
  changeChecks: ChangeCheckRecord[];
  customPack: ScopePack | null;
};

const EMPTY_DRAFT: BriefDraft = {
  clientName: "",
  projectName: "",
  notes: "",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function readSession(): Partial<StoredState> {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return {};
    const data: unknown = JSON.parse(raw);
    if (!isRecord(data)) return {};
    const out: Partial<StoredState> = {};
    if (typeof data.intakeText === "string") out.intakeText = data.intakeText;
    if (isProjectType(data.projectType)) out.projectType = data.projectType;
    if (isScopeAnalysis(data.analysis)) out.analysis = data.analysis;
    if (isBriefDraft(data.briefDraft)) out.briefDraft = data.briefDraft;
    if (isRecord(data.checklist)) {
      const checks: Record<string, boolean> = {};
      for (const [key, value] of Object.entries(data.checklist)) {
        if (typeof value === "boolean") checks[key] = value;
      }
      out.checklist = checks;
    }
    if (Array.isArray(data.customQuestions)) {
      out.customQuestions = data.customQuestions.filter(
        (item): item is string => typeof item === "string",
      );
    }
    if (
      typeof data.timelineOverrideDays === "number" &&
      Number.isFinite(data.timelineOverrideDays) &&
      data.timelineOverrideDays >= 1
    ) {
      out.timelineOverrideDays = data.timelineOverrideDays;
    }
    if (isApprovedScope(data.approvedScope)) {
      const normalized = normalizeImportedApprovedScope(data.approvedScope);
      if (normalized.ok) out.approvedScope = normalized.scope;
    }
    if (Array.isArray(data.changeChecks)) {
      const checks: ChangeCheckRecord[] = [];
      for (const entry of data.changeChecks) {
        if (
          isRecord(entry) &&
          typeof entry.id === "string" &&
          typeof entry.checked_at === "string" &&
          typeof entry.change_request === "string" &&
          isProjectType(entry.project_type) &&
          isScopeChangeResult(entry.result)
        ) {
          checks.push({
            id: entry.id,
            checked_at: entry.checked_at,
            change_request: entry.change_request,
            project_type: entry.project_type,
            result: entry.result,
          });
        }
      }
      out.changeChecks = checks;
    }
    if (isScopePack(data.customPack)) out.customPack = data.customPack;
    return out;
  } catch {
    return {};
  }
}

const NAV_ITEMS: Array<{
  key: PageKey;
  label: string;
  hint: string;
  icon: typeof ScanText;
}> = [
  { key: "intake", label: "Intake & Rulebook", hint: "New scope", icon: ScanText },
  {
    key: "workspace",
    label: "Workspace",
    hint: "Review & agree",
    icon: LayoutDashboard,
  },
  {
    key: "changes",
    label: "Changes",
    hint: "Creep guard",
    icon: GitPullRequest,
  },
  { key: "rules", label: "Rules & Effort", hint: "Edit pack", icon: BookOpen },
];

const PAGE_TITLES: Record<PageKey, { title: string; subtitle: string }> = {
  intake: {
    title: "Intake & Rulebook",
    subtitle:
      "Paste the client message, choose the project type and run the deterministic review.",
  },
  workspace: {
    title: "Scope Review & Agreement",
    subtitle:
      "Confirm the scope, check timeline realism and lock Scope Agreement v1.",
  },
  changes: {
    title: "Scope Creep Guard",
    subtitle:
      "Compare a follow-up request against the approved v1 snapshot before saying yes.",
  },
  rules: {
    title: "Rulebooks & Effort Table",
    subtitle:
      "Inspect or tune rules, vague-word triggers and the India-first effort bands.",
  },
};

export function BriefReadyApp() {
  const initial = useRef<Partial<StoredState> | null>(null);
  if (initial.current === null) initial.current = readSession();
  const boot = initial.current;

  const [page, setPage] = useState<PageKey>(() => pageFromPath(window.location.pathname));
  const [navOpen, setNavOpen] = useState(false);
  const [intakeNonce, setIntakeNonce] = useState(0);

  const [intakeText, setIntakeText] = useState(boot.intakeText ?? "");
  const [projectType, setProjectType] = useState<ProjectType>(
    boot.projectType ?? "ecommerce",
  );
  const [analysis, setAnalysis] = useState<ScopeAnalysis | null>(
    boot.analysis ?? null,
  );
  const [briefDraft, setBriefDraft] = useState<BriefDraft>(() => {
    const stored = boot.briefDraft;
    if (stored) return stored;
    if (boot.analysis) return { ...EMPTY_DRAFT, projectName: boot.analysis.rulebook.label };
    return EMPTY_DRAFT;
  });
  const [checklist, setChecklist] = useState<Record<string, boolean>>(
    boot.checklist ?? {},
  );
  const [customQuestions, setCustomQuestions] = useState<string[]>(
    boot.customQuestions ?? [],
  );
  const [timelineOverrideDays, setTimelineOverrideDays] = useState<number | null>(
    boot.timelineOverrideDays ?? null,
  );
  const [approvedScope, setApprovedScope] = useState<ApprovedScope | null>(
    boot.approvedScope ?? null,
  );
  const [changeChecks, setChangeChecks] = useState<ChangeCheckRecord[]>(
    boot.changeChecks ?? [],
  );

  const [pack, setPack] = useState<ScopePack | null>(boot.customPack ?? null);
  const [packIsCustom, setPackIsCustom] = useState(boot.customPack !== null);
  const [packLoading, setPackLoading] = useState(false);
  const [packError, setPackError] = useState("");

  const [toast, setToast] = useState<{
    id: number;
    message: string;
    tone: "good" | "neutral" | "bad";
  } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string, tone: "good" | "neutral" | "bad" = "good") => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      setToast({ id: Date.now(), message, tone });
      toastTimer.current = window.setTimeout(() => setToast(null), 3600);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const loadBuiltInPack = useCallback(async () => {
    setPackLoading(true);
    setPackError("");
    try {
      const next = await fetchPack();
      setPack(next);
      setPackIsCustom(false);
    } catch (error) {
      setPackError(
        error instanceof ScopeApiError
          ? error.message
          : "Could not load the built-in rulebook pack.",
      );
    } finally {
      setPackLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!boot.customPack) {
      void loadBuiltInPack();
    }
    // Only run on first mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPop = () => {
      setPage(pageFromPath(window.location.pathname));
      setNavOpen(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Keep the working session in sessionStorage only (cleared when tab closes).
  useEffect(() => {
    const state: StoredState = {
      intakeText,
      projectType,
      analysis,
      briefDraft,
      checklist,
      customQuestions,
      timelineOverrideDays,
      approvedScope,
      changeChecks,
      customPack: packIsCustom ? pack : null,
    };
    try {
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(state));
    } catch {
      // Session storage can be unavailable or full; the app still works in memory.
    }
  }, [
    intakeText,
    projectType,
    analysis,
    briefDraft,
    checklist,
    customQuestions,
    timelineOverrideDays,
    approvedScope,
    changeChecks,
    pack,
    packIsCustom,
  ]);

  const navigate = useCallback((key: PageKey) => {
    const path = PAGE_PATHS[key];
    if (window.location.pathname !== path) {
      window.history.pushState({}, "", path);
    }
    setPage(key);
    setNavOpen(false);
    window.scrollTo(0, 0);
    window.requestAnimationFrame(() => {
      document.getElementById("br-main")?.focus({ preventScroll: true });
    });
  }, []);

  const startNewScope = useCallback(() => {
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage failures.
    }
    setIntakeText("");
    setProjectType("ecommerce");
    setAnalysis(null);
    setBriefDraft(EMPTY_DRAFT);
    setChecklist({});
    setCustomQuestions([]);
    setTimelineOverrideDays(null);
    setApprovedScope(null);
    setChangeChecks([]);
    setIntakeNonce((value) => value + 1);
    navigate("intake");
    showToast("Started a new scope. Your previous session was cleared.", "neutral");
  }, [navigate, showToast]);

  const handleAnalyzed = useCallback(
    (result: ScopeAnalysis, text: string, type: ProjectType) => {
      setIntakeText(text);
      setProjectType(type);
      setAnalysis(result);
      setBriefDraft({
        ...EMPTY_DRAFT,
        projectName: result.rulebook.label,
      });
      setChecklist({});
      setCustomQuestions([]);
      setTimelineOverrideDays(null);
      setApprovedScope(null);
      setChangeChecks([]);
      showToast("Scope analysis ready. Review it in the workspace.");
    },
    [showToast],
  );

  const updateBriefDraft = useCallback((patch: Partial<BriefDraft>) => {
    setBriefDraft((current) => ({ ...current, ...patch }));
  }, []);

  const toggleCheck = useCallback((id: string) => {
    setChecklist((current) => ({ ...current, [id]: !current[id] }));
  }, []);

  const addCustomQuestion = useCallback((raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    const question = cleaned.endsWith("?") ? cleaned : `${cleaned}?`;
    setCustomQuestions((current) =>
      current.some((entry) => entry.toLowerCase() === question.toLowerCase())
        ? current
        : [...current, question],
    );
  }, []);

  const removeCustomQuestion = useCallback((index: number) => {
    setCustomQuestions((current) => current.filter((_, i) => i !== index));
  }, []);

  const setTimelineOverride = useCallback((days: number | null) => {
    setTimelineOverrideDays(days);
  }, []);

  const approveScope = useCallback(
    (scope: ApprovedScope) => {
      setApprovedScope(scope);
      showToast("Scope Agreement v1 approved and stored in this browser session.");
    },
    [showToast],
  );

  const addChangeCheck = useCallback((record: ChangeCheckRecord) => {
    setChangeChecks((current) => [record, ...current].slice(0, 20));
  }, []);

  const importApprovedScope = useCallback(
    (scope: ApprovedScope) => {
      setApprovedScope(scope);
      setChangeChecks([]);
      showToast(`Imported approved v1 scope for ${scope.project_name}.`);
    },
    [showToast],
  );

  const applyPack = useCallback(
    (next: ScopePack) => {
      setPack(next);
      setPackIsCustom(true);
      setPackError("");
      showToast("Custom scope pack applied for this browser session.");
    },
    [showToast],
  );

  const resetPack = useCallback(async () => {
    await loadBuiltInPack();
    showToast("Reset to the built-in rulebook pack.", "neutral");
  }, [loadBuiltInPack, showToast]);

  const retryPack = useCallback(() => {
    void loadBuiltInPack();
  }, [loadBuiltInPack]);

  const pageMeta = PAGE_TITLES[page];
  const analysisType = analysis?.project_type ?? projectType;

  return (
    <>
      <a
        className="br-skip"
        href="#br-main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("br-main")?.focus();
        }}
      >
        Skip to content
      </a>
      <div className={`br-app ${navOpen ? "br-nav-open" : ""}`}>
        <aside className="br-sidebar" aria-label="BriefReady navigation">
          <div className="br-brand-row">
            <a
              className="br-brand"
              href="/"
              onClick={(event) => {
                event.preventDefault();
                navigate("intake");
              }}
            >
              <span className="br-brand-mark" aria-hidden="true">
                <ShieldCheck />
              </span>
              <span className="br-brand-copy">
                <strong>BriefReady</strong>
                <small>Scope clarity, in writing</small>
              </span>
            </a>
            <button
              type="button"
              className="br-icon-button br-nav-close"
              aria-label="Close navigation"
              onClick={() => setNavOpen(false)}
            >
              <X aria-hidden="true" />
            </button>
          </div>

          <nav className="br-nav">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.key}
                  href={PAGE_PATHS[item.key]}
                  className={`br-nav-link ${page === item.key ? "is-active" : ""}`}
                  aria-current={page === item.key ? "page" : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    navigate(item.key);
                  }}
                >
                  <span className="br-nav-icon" aria-hidden="true">
                    <Icon />
                  </span>
                  <span className="br-nav-copy">
                    <strong>{item.label}</strong>
                    <small>{item.hint}</small>
                  </span>
                </a>
              );
            })}
          </nav>

          <div className="br-sidebar-card">
            <div className="br-sidebar-card-head">
              <ShieldCheck aria-hidden="true" />
              <span>Working session</span>
            </div>
            {analysis ? (
              <>
                <p className="br-sidebar-project">
                  {briefDraft.projectName.trim() || analysis.rulebook.label}
                </p>
                <div className="br-sidebar-meta">
                  <span>{PROJECT_META[analysis.project_type].shortLabel}</span>
                  <span className={`br-tone-text-${analysis.risk_band.toLowerCase()}`}>
                    Risk {analysis.risk_score}/100
                  </span>
                </div>
                <div className="br-sidebar-counts">
                  <span>
                    <strong>{analysis.counts.confirmed}</strong> confirmed
                  </span>
                  <span>
                    <strong>{analysis.counts.unclear}</strong> unclear
                  </span>
                  <span>
                    <strong>{analysis.counts.missing}</strong> missing
                  </span>
                </div>
                <div className="br-sidebar-foot">
                  {approvedScope ? (
                    <span className="br-chip br-chip-good">
                      <ShieldCheck aria-hidden="true" /> v1 approved
                    </span>
                  ) : (
                    <span className="br-chip">Not approved yet</span>
                  )}
                </div>
              </>
            ) : (
              <p className="br-sidebar-empty">
                No scope analysed yet. Start with a client message on the
                intake page.
              </p>
            )}
            <button
              type="button"
              className="br-button br-button-sidebar"
              onClick={startNewScope}
            >
              <FilePlus2 aria-hidden="true" />
              New scope
            </button>
          </div>

          <p className="br-sidebar-note">
            <CircleHelp aria-hidden="true" />
            Deterministic rulebook engine. No accounts or server-side storage;
            this session lives only in this browser tab.
          </p>
        </aside>

        <div className="br-main-wrap">
          <header className="br-topbar">
            <div className="br-topbar-left">
              <button
                type="button"
                className="br-icon-button br-nav-toggle"
                aria-label="Open navigation"
                onClick={() => setNavOpen(true)}
              >
                <ScanText aria-hidden="true" />
              </button>
              <div>
                <p className="br-eyebrow">BriefReady workspace</p>
                <h1>{pageMeta.title}</h1>
                <p className="br-topbar-subtitle">{pageMeta.subtitle}</p>
              </div>
            </div>
            <div className="br-topbar-right">
              {packIsCustom ? (
                <span className="br-chip br-chip-warn">
                  <BookOpen aria-hidden="true" /> Custom rule pack
                </span>
              ) : (
                <span className="br-chip">
                  <BookOpen aria-hidden="true" /> Built-in rule pack
                </span>
              )}
              <span className="br-chip br-chip-local">
                <ShieldAlert aria-hidden="true" /> Session only
              </span>
            </div>
          </header>

          <main id="br-main" className="br-main" tabIndex={-1}>
            {page === "intake" && (
              <IntakePage
                key={intakeNonce}
                pack={pack}
                packIsCustom={packIsCustom}
                packLoading={packLoading}
                packError={packError}
                onRetryPack={retryPack}
                initialText={intakeText}
                initialProjectType={analysis ? analysisType : projectType}
                existingAnalysis={analysis}
                onAnalyzed={handleAnalyzed}
                onNavigate={navigate}
              />
            )}
            {page === "workspace" && (
              <WorkspacePage
                analysis={analysis}
                draft={briefDraft}
                checklistState={checklist}
                customQuestions={customQuestions}
                timelineOverrideDays={timelineOverrideDays}
                approvedScope={approvedScope}
                changeChecks={changeChecks}
                pack={pack}
                packIsCustom={packIsCustom}
                sourceText={intakeText}
                onChangeDraft={updateBriefDraft}
                onToggleCheck={toggleCheck}
                onAddQuestion={addCustomQuestion}
                onRemoveQuestion={removeCustomQuestion}
                onTimelineOverride={setTimelineOverride}
                onApprove={approveScope}
                onAddChangeCheck={addChangeCheck}
                onNavigate={navigate}
                onNotify={showToast}
              />
            )}
            {page === "changes" && (
              <ChangesPage
                analysis={analysis}
                approvedScope={approvedScope}
                changeChecks={changeChecks}
                pack={pack}
                packIsCustom={packIsCustom}
                onImportApproved={importApprovedScope}
                onAddChangeCheck={addChangeCheck}
                onNavigate={navigate}
                onNotify={showToast}
              />
            )}
            {page === "rules" && (
              <RulesPage
                pack={pack}
                packIsCustom={packIsCustom}
                loading={packLoading}
                error={packError}
                onRetry={retryPack}
                onApplyPack={applyPack}
                onResetPack={resetPack}
                onNotify={showToast}
              />
            )}
          </main>
        </div>
      </div>

      {navOpen && (
        <button
          type="button"
          className="br-nav-scrim"
          aria-label="Close navigation"
          onClick={() => setNavOpen(false)}
        />
      )}

      {toast && (
        <div
          className={`br-toast br-toast-${toast.tone}`}
          role="status"
          aria-live="polite"
          key={toast.id}
        >
          <ShieldCheck aria-hidden="true" />
          <span>{toast.message}</span>
          <button
            type="button"
            className="br-icon-button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}

export type { ScopeCheckConfig, ProjectType };
export { PROJECT_TYPES };
