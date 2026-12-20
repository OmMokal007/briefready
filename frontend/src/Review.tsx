import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { statuses, statusIcons, tabs, unknown } from "./main";
import type { Line, Point, Review as ReviewData, Status, Tab } from "./main";
import {
  buildBuilderPrompt,
  buildClientFollowUpMessage,
  createGuidedAnswers,
  formatGuidedAnswersForRequest,
  starterPackLabel,
  starterPacks,
  type GuidedAnswer,
} from "./intakeHelper";

const labels: Record<string, string> = {
  Deliverables: "Deliverables",
  Pages: "Pages and sections",
  Features: "Features",
  Content: "Content and assets",
  Deadline: "Timing",
  Design: "Design direction",
  Acceptance: "Definition of done",
  Responsibilities: "Who does what",
  Constraints: "Budget and constraints",
  Exclusions: "Exclusions",
};

const missingHints: Record<string, string> = {
  Deliverables: "What should be handed over?",
  Pages: "Which pages should be included?",
  Features: "What must work at launch?",
  Content: "Which text, images or files are available?",
  Deadline: "When is the work due?",
  Design: "Which style or references should guide the work?",
  Acceptance: "How will the client approve the work?",
  Responsibilities: "Who supplies materials and signs off?",
  Constraints: "Are there cost or technical limits?",
};

const copyNames: Record<Tab, string> = {
  Review: "findings",
  "Project brief": "project brief",
  Checklist: "checklist",
  "Client questions": "client questions",
};

function label(category: string): string {
  return labels[category] ?? category;
}

function briefFrom(points: Point[]): string {
  const grouped = new Map<string, Set<string>>();
  for (const point of points) {
    if (!grouped.has(point.category)) {
      grouped.set(point.category, new Set());
    }
    const values = grouped.get(point.category)!;
    if (point.status === "Confirmed" && point.quote) {
      values.add(point.quote);
    } else {
      values.add(unknown);
    }
  }
  return [...grouped.entries()]
    .map(
      ([category, values]) =>
        `${label(category)}: ${[...values].join("; ")}`,
    )
    .join("\n\n");
}

function tasksFrom(points: Point[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const scope = new Set(["Deliverables", "Pages", "Features"]);
  for (const point of points) {
    if (
      point.status === "Confirmed" &&
      point.quote &&
      scope.has(point.category) &&
      !seen.has(point.quote)
    ) {
      seen.add(point.quote);
      out.push(point.quote);
    }
  }
  return out;
}

function lines(values: string[]): Line[] {
  return values.map((value, id) => ({ id, value, done: false }));
}

function openScopeFrom(points: Point[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  const scope = new Set(["Deliverables", "Features", "Pages"]);
  for (const point of points) {
    if (scope.has(point.category) && point.status !== "Confirmed") {
      const name = label(point.category);
      if (!seen.has(name)) {
        seen.add(name);
        out.push(`${name}: ${unknown}`);
      }
    }
  }
  return out.join("\n");
}

function listText(rows: Line[], tasks: boolean): string {
  const kept = rows.filter((row) => row.value.trim());
  if (tasks) {
    if (kept.length === 0) return unknown;
    return kept
      .map((row) => `${row.done ? "[x]" : "[ ]"} ${row.value}`)
      .join("\n");
  }
  return kept.map((row, index) => `${index + 1}. ${row.value}`).join("\n");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightParts(
  source: string,
  quote: string,
  vague: string[],
): string[] {
  const terms = (quote ? [quote] : [...vague].sort((a, b) => b.length - a.length))
    .filter((term) => term.length > 0);
  if (terms.length === 0) return [source];

  const expression = terms
    .map((term) => {
      const escaped = escapeRegExp(term);
      const before = /^[\p{L}\p{N}]/u.test(term)
        ? "(?<![\\p{L}\\p{N}_])"
        : "";
      const after = /[\p{L}\p{N}]$/u.test(term)
        ? "(?![\\p{L}\\p{N}_])"
        : "";
      return `${before}${escaped}${after}`;
    })
    .join("|");

  return source.split(new RegExp(`(${expression})`, "gu"));
}

type CopyState = "idle" | "copied" | "manual";

function CopyButton({
  text,
  name,
  title = "Copy",
}: {
  text: string;
  name: string;
  title?: string;
}) {
  const [state, setState] = useState<CopyState>("idle");
  const timerRef = useRef<number | null>(null);
  const manualRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setState("idle");
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [text]);

  useEffect(() => {
    if (state !== "manual") return;
    const field = manualRef.current;
    if (field) {
      field.focus();
      field.select();
    }
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setState("idle");
        timerRef.current = null;
      }, 1800);
    } catch {
      setState("manual");
    }
  }

  return (
    <div className="copy-wrap">
      <button
        type="button"
        className="copy"
        title={title}
        disabled={!text.trim()}
        aria-label={`${state === "copied" ? "Copied" : "Copy"} ${name}`}
        aria-live="polite"
        onClick={() => void copy()}
      >
        {state === "copied" ? <Check /> : <Copy />}
        {state === "copied" ? "Copied" : "Copy"}
      </button>
      {state === "manual" && (
        <div className="manual">
          <label>
            Copy selected text manually
            <textarea
              ref={manualRef}
              readOnly
              value={text}
              aria-label="Copy selected text manually"
            />
          </label>
          <button type="button" onClick={() => setState("idle")}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}

function LineEditor({
  rows,
  setRows,
  tasks,
}: {
  rows: Line[];
  setRows: Dispatch<SetStateAction<Line[]>>;
  tasks: boolean;
}) {
  const next = useRef(
    Math.max(-1, ...rows.map((row) => row.id)) + 1,
  );
  const containerRef = useRef<HTMLDivElement | null>(null);

  function updateValue(id: number, value: string) {
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, value } : row)),
    );
  }

  function toggleDone(id: number) {
    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, done: !row.done } : row,
      ),
    );
  }

  function removeRow(id: number) {
    setRows((current) => current.filter((row) => row.id !== id));
  }

  function moveRow(index: number, delta: number) {
    setRows((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const nextRows = [...current];
      [nextRows[index], nextRows[target]] = [
        nextRows[target],
        nextRows[index],
      ];
      return nextRows;
    });
  }

  function addRow() {
    const id = next.current++;
    const oldLength = rows.length;
    setRows((current) => [...current, { id, value: "", done: false }]);
    window.requestAnimationFrame(() => {
      const fields =
        containerRef.current?.querySelectorAll<HTMLTextAreaElement>(
          ".line-text",
        );
      fields?.[oldLength]?.focus();
    });
  }

  const doneCount = rows.filter((row) => row.done).length;

  return (
    <div className="line-editor" ref={containerRef}>
      <small>
        {tasks
          ? rows.length === 0
            ? "To be confirmed. No deliverables listed."
            : `${doneCount} of ${rows.length} complete`
          : rows.length === 0
            ? "No open questions. You can add your own."
            : "Most important first. Use the arrows to adjust priority."}
      </small>

      {rows.map((row, index) => (
        <div className="edit-line" key={row.id}>
          {tasks ? (
            <input
              type="checkbox"
              checked={row.done}
              aria-label={`Complete item ${index + 1}`}
              onChange={() => toggleDone(row.id)}
            />
          ) : (
            <span className="rank">{index + 1}</span>
          )}
          <textarea
            className="line-text"
            rows={tasks ? 1 : 2}
            autoComplete="off"
            spellCheck={false}
            placeholder={tasks ? "Add a deliverable" : "Write a question"}
            aria-label={
              tasks ? `item ${index + 1}` : `question ${index + 1}`
            }
            value={row.value}
            onChange={(event) => updateValue(row.id, event.target.value)}
          />
          <div className="line-tools">
            {!tasks && (
              <>
                <button
                  type="button"
                  aria-label={`Raise priority of question ${index + 1}`}
                  disabled={index === 0}
                  onClick={() => moveRow(index, -1)}
                >
                  <ChevronUp />
                </button>
                <button
                  type="button"
                  aria-label={`Lower priority of question ${index + 1}`}
                  disabled={index === rows.length - 1}
                  onClick={() => moveRow(index, 1)}
                >
                  <ChevronDown />
                </button>
              </>
            )}
            <button
              type="button"
              aria-label={
                tasks
                  ? `Remove item ${index + 1}`
                  : `Remove question ${index + 1}`
              }
              onClick={() => removeRow(row.id)}
            >
              <X />
            </button>
          </div>
        </div>
      ))}

      <button type="button" className="add-line" onClick={addRow}>
        <Plus />
        {tasks ? "Add item" : "Add question"}
      </button>
    </div>
  );
}

export default function Review({
  source,
  result,
  headingRef,
  onEdit,
  onAppendAnswers,
}: {
  source: string;
  result: ReviewData;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onEdit: () => void;
  onAppendAnswers: (addition: string) => void;
}) {
  const points = result.points;
  const [brief, setBrief] = useState(() => briefFrom(points));
  const [tasks, setTasks] = useState(() => lines(tasksFrom(points)));
  const [questions, setQuestions] = useState(() =>
    lines(result.questions),
  );
  const [unresolved, setUnresolved] = useState(() =>
    openScopeFrom(points),
  );
  const [tab, select] = useState<Tab>("Review");
  const [filter, setFilter] = useState<Status | "All">("All");
  const [quote, highlight] = useState("");
  const [answers, setAnswers] = useState<GuidedAnswer[]>(() =>
    createGuidedAnswers(),
  );
  const [packId, setPackId] = useState("");

  const navRef = useRef<HTMLElement | null>(null);
  const sourceRef = useRef<HTMLParagraphElement | null>(null);
  const lastQuoteRef = useRef<HTMLButtonElement | null>(null);

  const hasOpenScope = points.some(
    (point) =>
      ["Deliverables", "Features", "Pages"].includes(point.category) &&
      point.status !== "Confirmed",
  );

  const checklist =
    [
      tasks.some((task) => task.value.trim())
        ? listText(tasks, true)
        : "",
      unresolved.trim(),
    ]
      .filter(Boolean)
      .join("\n\n") || unknown;
  const asks = listText(questions, false);
  const content: Record<Tab, string> = {
    Review: points
      .map(
        (point) =>
          `${point.status} — ${label(point.category)}: ${point.quote ?? unknown}`,
      )
      .join("\n"),
    "Project brief": brief,
    Checklist: checklist,
    "Client questions": asks,
  };
  const all = `Project brief\n${brief}\n\nChecklist\n${checklist}${asks ? `\n\nClient questions\n${asks}` : ""}`;
  const openCount = points.filter(
    (point) => point.status !== "Confirmed",
  ).length;
  const visible = points.filter(
    (point) => filter === "All" || filter === point.status,
  );

  const modeLine =
    result.mode === "Local demo"
      ? "Local demo uses limited English rules. Check each match before sharing."
      : "Reviewed with Groq. Check the quoted wording before sharing.";

  const hasVisibleQuote = visible.some((point) => Boolean(point.quote));
  const hint =
    filter !== "All"
      ? visible.length === 0
        ? `No ${filter.toLowerCase()} points in this request.`
        : `Showing ${visible.length} ${filter.toLowerCase()} ${visible.length === 1 ? "point" : "points"}.${hasVisibleQuote ? " Select a quote to find it in the request." : ""}`
      : `${openCount === 0 ? "All listed points have supporting quotes." : `${openCount} ${openCount === 1 ? "point needs" : "points need"} clarification.`}${hasVisibleQuote ? " Select a quote to find it in the request." : ""}`;

  const parts = highlightParts(source, quote, result.vague);
  const selectedPack =
    starterPacks.find((pack) => pack.id === packId) ?? null;
  const answerText = formatGuidedAnswersForRequest(answers);
  const followUp = buildClientFollowUpMessage(answers);
  const builderPrompt = buildBuilderPrompt({
    points,
    answers,
    vague: result.vague,
    starterPack: selectedPack,
  });

  function updateAnswer(id: string, value: string) {
    setAnswers((current) =>
      current.map((item) =>
        item.id === id ? { ...item, answer: value } : item,
      ),
    );
  }

  useEffect(() => {
    if (!quote) return;
    const mark = sourceRef.current?.querySelector("mark.selected");
    mark?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [quote]);

  function choose(name: Tab) {
    highlight("");
    select(name);
    const nav = navRef.current;
    if (nav) {
      const top = nav.getBoundingClientRect().top;
      if (top < 0) nav.scrollIntoView({ block: "start" });
    }
  }

  function chooseFilter(nextFilter: Status | "All") {
    setFilter(nextFilter);
    highlight("");
  }

  function selectQuote(
    quoteText: string,
    button: HTMLButtonElement,
  ) {
    lastQuoteRef.current = button;
    highlight(quote === quoteText ? "" : quoteText);
  }

  function backToFindings() {
    highlight("");
    lastQuoteRef.current?.focus();
  }

  return (
    <section className="results">
      <button
        type="button"
        className="edit-source"
        onClick={onEdit}
      >
        <ArrowLeft />
        Edit request
      </button>

      <div className="review-title">
        <h1 tabIndex={-1} ref={headingRef}>
          Request <em>review</em>
        </h1>
        <CopyButton
          text={all}
          name="all drafts"
          title="Copy all drafts"
        />
      </div>

      <small>{modeLine}</small>

      <nav aria-label="Review and drafts" ref={navRef}>
        {(Object.keys(tabs) as Tab[]).map((name) => {
          const Icon = tabs[name];
          return (
            <button
              key={name}
              type="button"
              aria-pressed={tab === name}
              onClick={() => choose(name)}
            >
              <Icon />
              {name}
            </button>
          );
        })}
      </nav>

      <details className="intake-panel">
        <summary>
          <Sparkles />
          Guided intake &amp; exports
        </summary>
        <div className="intake-body">
          <div>
            <div className="row">
              <h3>Starter pack</h3>
              <small>{starterPackLabel}</small>
            </div>
            <label htmlFor="starter-pack">Optional starting point</label>
            <select
              id="starter-pack"
              value={packId}
              onChange={(event) => setPackId(event.target.value)}
            >
              <option value="">None</option>
              {starterPacks.map((pack) => (
                <option key={pack.id} value={pack.id}>
                  {pack.name}
                </option>
              ))}
            </select>
            {selectedPack && (
              <div className="intake-pack">
                <small>{starterPackLabel}</small>
                <p>{selectedPack.description}</p>
                <div className="row">
                  <small>Starter prompt</small>
                  <CopyButton
                    text={selectedPack.starterPrompt}
                    name="starter prompt"
                    title="Copy starter prompt"
                  />
                </div>
                <p>{selectedPack.starterPrompt}</p>
                <div className="row">
                  <small>Starter checklist</small>
                  <CopyButton
                    text={selectedPack.checklist
                      .map((item) => `- ${item}`)
                      .join("\n")}
                    name="starter checklist"
                    title="Copy starter checklist"
                  />
                </div>
                <ul>
                  {selectedPack.checklist.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div>
            <h3>Guided follow-up questions</h3>
            <small className="intake-note">
              Optional. Answers are tagged [Client answer] when appended and
              are never treated as part of the original pasted quote.
            </small>
            <div className="intake-questions">
              {answers.map((item) => (
                <div className="intake-question" key={item.id}>
                  <label htmlFor={`intake-${item.id}`}>
                    <span>{item.topic}</span>
                    <small>{item.question}</small>
                  </label>
                  <textarea
                    id={`intake-${item.id}`}
                    rows={2}
                    value={item.answer}
                    placeholder="Client answer (optional)"
                    onChange={(event) =>
                      updateAnswer(item.id, event.target.value)
                    }
                  />
                </div>
              ))}
            </div>
            <div className="intake-actions">
              <button
                type="button"
                className="primary"
                disabled={!answerText}
                onClick={() => onAppendAnswers(answerText)}
              >
                Append [Client answer] notes to request
              </button>
              <small className="intake-note">
                The request stays unchanged until you append and review again.
              </small>
            </div>
          </div>

          <div className="intake-exports">
            <div>
              <div className="row">
                <h3>Client follow-up message</h3>
                <CopyButton
                  text={followUp}
                  name="client follow-up message"
                  title="Copy client follow-up message"
                />
              </div>
              <textarea
                className="intake-export"
                readOnly
                aria-label="Client follow-up message"
                placeholder="Answer or skip guided questions to build a follow-up."
                value={followUp}
              />
              <small className="intake-note">
                Short WhatsApp/email message asking only unanswered guided
                questions.
              </small>
            </div>
            <div>
              <div className="row">
                <h3>Builder handoff prompt</h3>
                <CopyButton
                  text={builderPrompt}
                  name="builder handoff prompt"
                  title="Copy builder handoff prompt"
                />
              </div>
              <textarea
                className="intake-export"
                readOnly
                aria-label="Builder handoff prompt"
                value={builderPrompt}
              />
              <small className="intake-note">
                Separates Verified Quotes, Client Selections, and Open/TBD.
                Starter-pack suggestions are never listed as quotes.
              </small>
            </div>
          </div>
        </div>
      </details>

      <div className="spread">
        <article className="original">
          <div className="row">
            <h2>Original request</h2>
            <CopyButton text={source} name="original request" />
          </div>

          <p className="source" tabIndex={0} ref={sourceRef}>
            {parts.map((part, index) =>
              index % 2 === 1 ? (
                <mark
                  key={index}
                  className={quote ? "selected" : undefined}
                >
                  {part}
                </mark>
              ) : (
                part
              ),
            )}
          </p>

          {quote ? (
            <button
              type="button"
              className="clear-mark"
              onClick={backToFindings}
            >
              <ArrowLeft />
              Back to findings
            </button>
          ) : result.vague.length > 0 ? (
            <div className="terms">
              <small>Vague wording</small>
              <div>
                {result.vague.map((term, index) => (
                  <mark key={`${term}-${index}`}>{term}</mark>
                ))}
              </div>
            </div>
          ) : null}
        </article>

        <article className="output" key={tab}>
          <div className="row">
            <h2>{tab === "Review" ? "Findings" : tab}</h2>
            <CopyButton text={content[tab]} name={copyNames[tab]} />
          </div>

          {tab === "Review" ? (
            <>
              <div
                className="filters"
                role="group"
                aria-label="Filter findings"
              >
                {(["All", ...statuses] as const).map((name) => {
                  const count =
                    name === "All"
                      ? points.length
                      : points.filter(
                          (point) => point.status === name,
                        ).length;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={filter === name}
                      onClick={() => chooseFilter(name)}
                    >
                      {name}
                      <b>{count}</b>
                    </button>
                  );
                })}
              </div>

              <div className="review-hint" role="status">
                {hint}
              </div>

              {visible.map((point, index) => {
                const Icon = statusIcons[point.status];
                return (
                  <div
                    className="point"
                    key={`${point.category}-${point.status}-${point.quote ?? ""}-${index}`}
                  >
                    <span className={point.status}>
                      <Icon />
                      {point.status}
                    </span>
                    <div>
                      {label(point.category)}
                      {point.status === "Missing" || !point.quote ? (
                        <small>
                          {missingHints[point.category] ?? unknown}
                        </small>
                      ) : (
                        <button
                          type="button"
                          className="evidence"
                          aria-pressed={quote === point.quote}
                          onClick={(event) =>
                            selectQuote(
                              point.quote!,
                              event.currentTarget,
                            )
                          }
                        >
                          “{point.quote}”
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                className="primary"
                onClick={() => choose("Project brief")}
              >
                Edit brief
                <ArrowRight />
              </button>
            </>
          ) : null}

          {tab === "Project brief" ? (
            <>
              <textarea
                className="brief-text"
                aria-label="Project brief"
                value={brief}
                onChange={(event) => setBrief(event.target.value)}
              />
              <small className="draft-note">
                Edits stay here until you replace the review, start over or
                reload.
              </small>
            </>
          ) : null}

          {tab === "Checklist" ? (
            <>
              <LineEditor
                rows={tasks}
                setRows={setTasks}
                tasks
              />
              {hasOpenScope && (
                <div className="unresolved">
                  <label htmlFor="open-items">Open scope</label>
                  <small>
                    These details are not confirmed tasks.
                  </small>
                  <textarea
                    id="open-items"
                    value={unresolved}
                    onChange={(event) =>
                      setUnresolved(event.target.value)
                    }
                  />
                </div>
              )}
              <small className="draft-note">
                Edits stay here until you replace the review, start over or
                reload.
              </small>
            </>
          ) : null}

          {tab === "Client questions" ? (
            <>
              <LineEditor
                rows={questions}
                setRows={setQuestions}
                tasks={false}
              />
              <small className="draft-note">
                Edits stay here until you replace the review, start over or
                reload.
              </small>
            </>
          ) : null}
        </article>
      </div>
    </section>
  );
}
