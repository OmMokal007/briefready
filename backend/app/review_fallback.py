"""Deterministic follow-up questions for missing or unclear brief categories.

Used by ``POST /api/review`` only when the model returns fewer than three
questions, so vague requests still get a useful client follow-up without
inventing any verbatim quotes.
"""
from __future__ import annotations

from typing import Any, Dict, Iterable, List

# Plain-language questions keyed by the frontend brief categories.
_CATEGORY_QUESTIONS: Dict[str, str] = {
    "Pages": "Which pages and sections should the site include?",
    "Features": (
        "Which features must work at launch, including any payments or checkout?"
    ),
    "Deadline": "When is the final deadline or launch date?",
    "Constraints": "What budget or technical constraints should we plan around?",
    "Content": "Who will provide the text, images, and other content?",
    "Design": "Which design style or references should guide the look?",
    "Acceptance": "How will the client review and approve the finished work?",
    "Responsibilities": "Who is responsible for each task and sign-off?",
    "Deliverables": "What exactly should be delivered at handover?",
    "Exclusions": "What is explicitly out of scope?",
}

# Ordered so the questions most likely to unblock a vague brief come first.
_CATEGORY_ORDER = (
    "Pages",
    "Features",
    "Deadline",
    "Constraints",
    "Content",
    "Design",
    "Acceptance",
    "Responsibilities",
    "Deliverables",
    "Exclusions",
)


def fallback_questions_for_points(
    points: Iterable[Dict[str, Any]], *, limit: int = 5
) -> List[str]:
    """Return up to ``limit`` deterministic questions for open categories.

    Only Missing/Unclear points are considered, and the result depends solely
    on the point categories/statuses. Every question is plain language and
    ends with a question mark; no quote text is generated or modified.
    """
    if limit <= 0:
        return []

    open_categories = set()
    for point in points or []:
        if not isinstance(point, dict):
            continue
        category = point.get("category")
        status = point.get("status")
        if not isinstance(category, str) or not isinstance(status, str):
            continue
        if category in _CATEGORY_QUESTIONS and status.strip().lower() in {
            "missing",
            "unclear",
        }:
            open_categories.add(category)

    questions = [
        _CATEGORY_QUESTIONS[category]
        for category in _CATEGORY_ORDER
        if category in open_categories
    ]
    return questions[:limit]
