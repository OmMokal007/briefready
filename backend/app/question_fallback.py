from __future__ import annotations

from collections.abc import Iterable, Mapping

CATEGORY_QUESTIONS: dict[str, str] = {
    "deliverables": "What exact end product or screens do you need at launch?",
    "pages": "Which pages or sections must exist on day one (e.g., catalog, checkout, contact)?",
    "features": "Which core actions must work in v1 (search, accounts, cart, messaging, admin)?",
    "payments": "How should money be collected (UPI/cards/gateway, invoicing, refunds, taxes)?",
    "timing": "Do you have a hard launch date or phased milestone timeline?",
    "budget": "Is there a target budget range or scope cap we should design around?",
    "content": "Who will provide copy, product photos, pricing, and legal policies?",
    "design": "Are there brand guidelines, reference sites, or accessibility requirements?",
}


def fallback_questions_for_points(
    points: Iterable[Mapping[str, object]],
    existing_questions: Iterable[str] | None = None,
    *,
    min_questions: int = 3,
    max_questions: int = 5,
) -> list[str]:
    questions: list[str] = []
    seen: set[str] = set()

    for q in existing_questions or ():
        cleaned = q.strip()
        if cleaned and cleaned.lower() not in seen:
            seen.add(cleaned.lower())
            questions.append(cleaned if cleaned.endswith("?") else f"{cleaned}?")

    if len(questions) >= min_questions:
        return questions[:max_questions]

    for point in points:
        status = str(point.get("status", "")).strip().lower()
        if status == "confirmed":
            continue
        category = str(point.get("category", "")).strip().lower()
        for key, prompt_q in CATEGORY_QUESTIONS.items():
            if key in category and prompt_q.lower() not in seen:
                seen.add(prompt_q.lower())
                questions.append(prompt_q)
                break
        if len(questions) >= max_questions:
            break

    defaults = [
        "Which pages or screens are mandatory for launch?",
        "What payment, checkout, or inquiry flow do you expect?",
        "What is your target timeline or launch window?",
    ]
    for q in defaults:
        if len(questions) >= min_questions:
            break
        if q.lower() not in seen:
            seen.add(q.lower())
            questions.append(q)

    return questions[:max_questions]