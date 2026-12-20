/**
 * Client-side guided intake helpers.
 *
 * Everything in this module is optional scaffolding for the person preparing
 * the brief. Starter packs are explicitly unconfirmed suggestions and are
 * never presented as verbatim quotes. Guided answers are tagged with
 * "[Client answer]" before they are appended to the request text.
 */

export type StarterPack = {
  id: string;
  name: string;
  description: string;
  starterPrompt: string;
  checklist: string[];
};

export const starterPackLabel = "Unconfirmed suggestions — not quotes.";

export const starterPacks: StarterPack[] = [
  {
    id: "goods-marketplace",
    name: "Goods Marketplace",
    description:
      "Buyers browse listings, sellers manage products, and orders are paid for online.",
    starterPrompt:
      "I need a marketplace where people can list and buy goods. Please confirm the pages, how payments and delivery work, the deadline, budget, and who updates the site.",
    checklist: [
      "Buyer and seller accounts",
      "Product listings and search",
      "Cart and checkout with payments",
      "Order and delivery details",
      "Admin approval and updates",
    ],
  },
  {
    id: "b2b-catalog",
    name: "B2B Catalog",
    description:
      "A product catalogue for business buyers with enquiry or quote requests.",
    starterPrompt:
      "I need a B2B product catalog website. Please confirm the product categories, inquiry or ordering flow, pages, timeline, budget, and who maintains the catalog.",
    checklist: [
      "Product categories and detail pages",
      "Inquiry or quote request form",
      "Downloadable specs or catalogs",
      "Admin catalog updates",
      "Timeline and budget",
    ],
  },
  {
    id: "service-booking",
    name: "Service Booking",
    description:
      "Clients choose a service, pick a time, and confirm their booking.",
    starterPrompt:
      "I need a website where clients can book services. Please confirm the services, booking and payment flow, pages, deadline, budget, and who manages bookings.",
    checklist: [
      "Service list and pricing",
      "Availability and booking form",
      "Payment or deposit handling",
      "Confirmation and reminder messages",
      "Admin calendar updates",
    ],
  },
  {
    id: "landing-page",
    name: "Landing Page",
    description:
      "A focused single page that explains an offer and captures enquiries.",
    starterPrompt:
      "I need a single landing page for a campaign. Please confirm the sections, call to action, content, launch deadline, budget, and who updates it.",
    checklist: [
      "Hero and value proposition",
      "Key benefits and social proof",
      "Call to action or form",
      "Content and image ownership",
      "Launch deadline and updates",
    ],
  },
];

export type GuidedQuestion = {
  id: string;
  topic: string;
  question: string;
};

export const guidedQuestions: GuidedQuestion[] = [
  {
    id: "pages",
    topic: "Pages & sections",
    question: "Which pages and sections should the site include?",
  },
  {
    id: "payments",
    topic: "Payments & checkout",
    question: "How should payments and checkout work, if at all?",
  },
  {
    id: "timeline",
    topic: "Timeline & deadline",
    question: "What is the final deadline or launch date?",
  },
  {
    id: "budget",
    topic: "Budget & constraints",
    question:
      "What budget, technical, or other constraints should we plan around?",
  },
  {
    id: "admin",
    topic: "Admin & updates",
    question: "Who will update or maintain the site after launch, and how?",
  },
];

export type GuidedAnswer = GuidedQuestion & { answer: string };

export function createGuidedAnswers(): GuidedAnswer[] {
  return guidedQuestions.map((question) => ({ ...question, answer: "" }));
}

export function unansweredGuidedAnswers(
  answers: GuidedAnswer[],
): GuidedAnswer[] {
  return answers.filter((item) => item.answer.trim().length === 0);
}

export function tagClientAnswer(answer: string): string {
  const cleaned = answer.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned.startsWith("[Client answer]")
    ? cleaned
    : `[Client answer] ${cleaned}`;
}

export function formatGuidedAnswersForRequest(
  answers: GuidedAnswer[],
): string {
  return answers
    .map((item) => {
      const answer = item.answer.replace(/\s+/g, " ").trim();
      if (!answer) return "";
      return `[Client answer] ${item.topic}: ${answer}`;
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * Build a short WhatsApp/email follow-up that asks only unanswered guided
 * questions. Returns an empty string when every guided question is answered.
 */
export function buildClientFollowUpMessage(
  answers: GuidedAnswer[],
  extraQuestions: string[] = [],
): string {
  const open = unansweredGuidedAnswers(answers).map((item) => item.question);
  const seen = new Set(open.map((question) => question.toLowerCase()));

  for (const question of extraQuestions) {
    const cleaned = question.replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    open.push(cleaned);
  }

  if (open.length === 0) return "";
  const lines = open.map((question, index) => `${index + 1}. ${question}`);
  return `Hi! A few quick questions so I can finalise the brief:\n\n${lines.join("\n")}\n\nThank you!`;
}

export type IntakePoint = {
  category: string;
  status: string;
  quote: string | null;
};

export type BuilderPromptInput = {
  points: IntakePoint[];
  answers: GuidedAnswer[];
  vague?: string[];
  starterPack?: StarterPack | null;
};

const categoryLabels: Record<string, string> = {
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

function categoryLabel(category: string): string {
  return categoryLabels[category] ?? category;
}

/**
 * Build a clean developer/AI-builder handoff. Verified Quotes only contain
 * Confirmed points with verbatim quotes; starter-pack suggestions are never
 * placed in that section.
 */
export function buildBuilderPrompt({
  points,
  answers,
  vague = [],
  starterPack = null,
}: BuilderPromptInput): string {
  const verified = points.filter(
    (point) =>
      point.status === "Confirmed" &&
      typeof point.quote === "string" &&
      point.quote.trim().length > 0,
  );
  const open = points.filter(
    (point) =>
      point.status !== "Confirmed" ||
      typeof point.quote !== "string" ||
      point.quote.trim().length === 0,
  );
  const selections = answers.filter((item) => item.answer.trim().length > 0);
  const unanswered = unansweredGuidedAnswers(answers);

  const lines: string[] = ["# Developer / AI builder handoff", ""];

  lines.push("## Verified Quotes");
  if (verified.length === 0) {
    lines.push("- None confirmed.");
  } else {
    for (const point of verified) {
      lines.push(`- ${categoryLabel(point.category)}: "${point.quote}"`);
    }
  }

  lines.push("", "## Client Selections");
  if (selections.length === 0) {
    lines.push("- No guided answers yet.");
  } else {
    for (const item of selections) {
      lines.push(
        `- ${item.topic}: ${item.answer.replace(/\s+/g, " ").trim()}`,
      );
    }
  }

  lines.push("", "## Open / TBD");
  const openLines: string[] = [];
  for (const point of open) {
    const evidence = point.quote ? ` — "${point.quote}"` : "";
    openLines.push(
      `- ${categoryLabel(point.category)} (${point.status}): ${
        point.quote ? "Needs confirmation" : "To be confirmed"
      }${evidence}`,
    );
  }
  for (const item of unanswered) {
    openLines.push(`- Open question (${item.topic}): ${item.question}`);
  }
  if (vague.length > 0) {
    openLines.push(
      `- Vague wording to confirm: ${vague
        .map((term) => `"${term}"`)
        .join(", ")}`,
    );
  }
  if (starterPack) {
    openLines.push(
      `- Starter pack considered: ${starterPack.name} (unconfirmed suggestions, not quotes)`,
    );
  }
  if (openLines.length === 0) {
    lines.push("- None.");
  } else {
    lines.push(...openLines);
  }

  return lines.join("\n");
}
