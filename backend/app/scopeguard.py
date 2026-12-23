"""ScopeGuard deterministic scope-review and scope-change engine.

Everything in this module is deterministic and stateless: rulebooks and the
India-first effort table are plain JSON files under ``app/rules`` and approved
v1 snapshots are supplied by the client on every scope-check request.
"""
from __future__ import annotations

import copy
import json
import re
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Mapping, Optional, Sequence, Tuple

RULES_DIR = Path(__file__).resolve().parent / "rules"
PROJECT_TYPES: Tuple[str, ...] = ("ecommerce", "landing_page", "mobile_app")
CATEGORIES: Tuple[str, ...] = (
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
)
ESTIMATE_DISCLAIMER = (
    "Indicative planning estimate only, based on the editable India-first effort "
    "table. It is not a fixed quote; confirm scope, taxes (GST) and payment "
    "terms in writing before starting work."
)

# A vague word only makes a matched rule Unclear when it could plausibly
# describe that rule's category (e.g. "modern design", not "modern store with
# 500 products"). Anything else stays Confirmed and is still reported as vague.
VAGUE_CATEGORIES: Dict[str, Tuple[str, ...]] = {
    "modern": ("Design",),
    "clean": ("Design",),
    "beautiful": ("Design",),
    "nice": ("Design",),
    "innovative": ("Design",),
    "world-class": ("Design",),
    "simple": ("Features",),
    "user-friendly": ("Features",),
    "intuitive": ("Features",),
    "seamless": ("Features",),
    "fast": ("Constraints",),
    "robust": ("Constraints",),
    "scalable": ("Constraints",),
    "quickly": ("Deadline",),
    "asap": ("Deadline",),
    "cheap": ("Constraints",),
    "affordable": ("Constraints",),
    "good": ("Acceptance",),
    "great": ("Acceptance",),
    "high-quality": ("Acceptance",),
}


class PackValidationError(ValueError):
    """Raised when a client-supplied ScopeGuard pack is malformed."""


# ---------------------------------------------------------------------------
# Pack loading and validation
# ---------------------------------------------------------------------------


def _read_json(filename: str) -> Dict[str, Any]:
    with (RULES_DIR / filename).open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        raise PackValidationError(f"{filename} must contain a JSON object.")
    return data


def load_default_pack() -> Dict[str, Any]:
    """Load the built-in rulebooks, vague triggers and effort table."""
    rulebooks = {
        project_type: _read_json(f"{project_type}.json")
        for project_type in PROJECT_TYPES
    }
    common = _read_json("common.json")
    effort_table = _read_json("effort_table.json")
    pack: Dict[str, Any] = {
        "version": "1.0",
        "product": "ScopeGuard",
        "currency": effort_table.get("currency", "INR"),
        "rulebooks": rulebooks,
        "vague_triggers": common.get("vague_triggers", []),
        "scope_check": common.get("scope_check", {}),
        "effort_table": effort_table,
    }
    _validate_pack(pack)
    return pack


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise PackValidationError(message)


def _validate_effort_entry(entry: Any, where: str) -> None:
    _require(isinstance(entry, dict), f"{where} must be an object.")
    _require(
        isinstance(entry.get("label"), str) and bool(entry["label"].strip()),
        f"{where}.label must be a non-empty string.",
    )
    for field in ("hours", "days", "inr_min", "inr_max"):
        _require(
            _is_number(entry.get(field)) and entry[field] >= 0,
            f"{where}.{field} must be a non-negative number.",
        )
    _require(
        entry["inr_min"] <= entry["inr_max"],
        f"{where}.inr_min cannot exceed inr_max.",
    )


def _string_list(value: Any, where: str, *, allow_empty: bool = True) -> List[str]:
    _require(isinstance(value, list), f"{where} must be a list.")
    if not allow_empty:
        _require(bool(value), f"{where} cannot be empty.")
    out: List[str] = []
    for index, item in enumerate(value):
        _require(
            isinstance(item, str) and bool(item.strip()),
            f"{where}[{index}] must be a non-empty string.",
        )
        out.append(item)
    return out


def _validate_pack(pack: Any) -> None:
    _require(isinstance(pack, dict), "Scope pack must be a JSON object.")

    effort_table = pack.get("effort_table")
    _require(isinstance(effort_table, dict), "effort_table must be an object.")
    baselines = effort_table.get("baselines")
    _require(isinstance(baselines, dict), "effort_table.baselines must be an object.")
    for project_type in PROJECT_TYPES:
        _validate_effort_entry(
            baselines.get(project_type),
            f"effort_table.baselines.{project_type}",
        )
    effort_items = effort_table.get("items")
    _require(isinstance(effort_items, dict), "effort_table.items must be an object.")
    for key, entry in effort_items.items():
        _validate_effort_entry(entry, f"effort_table.items.{key}")

    rulebooks = pack.get("rulebooks")
    _require(isinstance(rulebooks, dict), "rulebooks must be an object.")
    for project_type in PROJECT_TYPES:
        book = rulebooks.get(project_type)
        _require(isinstance(book, dict), f"rulebooks.{project_type} is required.")
        items = book.get("items")
        _require(
            isinstance(items, list) and len(items) > 0,
            f"rulebooks.{project_type}.items must be a non-empty list.",
        )
        baseline_key = book.get("baseline_key", project_type)
        _require(
            isinstance(baseline_key, str) and baseline_key in baselines,
            f"rulebooks.{project_type}.baseline_key must name an effort baseline.",
        )
        seen_ids: set[str] = set()
        for index, item in enumerate(items):
            where = f"rulebooks.{project_type}.items[{index}]"
            _require(isinstance(item, dict), f"{where} must be an object.")
            item_id = item.get("id")
            _require(
                isinstance(item_id, str) and bool(item_id.strip()),
                f"{where}.id must be a non-empty string.",
            )
            _require(item_id not in seen_ids, f"Duplicate rule id: {item_id}.")
            seen_ids.add(item_id)
            _require(
                isinstance(item.get("label"), str) and bool(item["label"].strip()),
                f"{where}.label must be a non-empty string.",
            )
            _require(
                item.get("category") in CATEGORIES,
                f"{where}.category must be one of {', '.join(CATEGORIES)}.",
            )
            question = item.get("question")
            _require(
                isinstance(question, str) and question.strip().endswith("?"),
                f"{where}.question must be a question ending with '?'.",
            )
            keywords = _string_list(item.get("keywords", []), f"{where}.keywords")
            patterns = _string_list(item.get("patterns", []), f"{where}.patterns")
            _require(
                bool(keywords or patterns),
                f"{where} needs at least one keyword or pattern.",
            )
            for pattern in patterns:
                try:
                    re.compile(pattern, re.IGNORECASE)
                except re.error as exc:  # pragma: no cover - defensive
                    raise PackValidationError(
                        f"{where}.patterns contains invalid regex: {exc}"
                    ) from exc
            _require(
                _is_number(item.get("risk_weight", 0)) and item.get("risk_weight", 0) >= 0,
                f"{where}.risk_weight must be a non-negative number.",
            )
            effort_item = item.get("effort_item")
            if effort_item is not None:
                _require(
                    isinstance(effort_item, str) and effort_item in effort_items,
                    f"{where}.effort_item must name an effort_table item.",
                )

    triggers = pack.get("vague_triggers")
    _require(isinstance(triggers, list), "vague_triggers must be a list.")
    for index, trigger in enumerate(triggers):
        where = f"vague_triggers[{index}]"
        _require(isinstance(trigger, dict), f"{where} must be an object.")
        for field in ("word", "why", "question"):
            _require(
                isinstance(trigger.get(field), str) and bool(trigger[field].strip()),
                f"{where}.{field} must be a non-empty string.",
            )
        _require(
            trigger["question"].strip().endswith("?"),
            f"{where}.question must end with '?'.",
        )
        _require(
            _is_number(trigger.get("risk_points", 0)) and trigger.get("risk_points", 0) >= 0,
            f"{where}.risk_points must be a non-negative number.",
        )

    scope_check = pack.get("scope_check")
    _require(isinstance(scope_check, dict), "scope_check must be an object.")
    for field in (
        "in_scope_markers",
        "out_of_scope_markers",
        "ambiguous_markers",
        "removal_markers",
    ):
        _string_list(
            scope_check.get(field, []),
            f"scope_check.{field}",
            allow_empty=False,
        )
    change_items = scope_check.get("change_items")
    _require(
        isinstance(change_items, list) and len(change_items) > 0,
        "scope_check.change_items must be a non-empty list.",
    )
    for index, item in enumerate(change_items):
        where = f"scope_check.change_items[{index}]"
        _require(isinstance(item, dict), f"{where} must be an object.")
        for field in ("id", "label", "category"):
            _require(
                isinstance(item.get(field), str) and bool(item[field].strip()),
                f"{where}.{field} must be a non-empty string.",
            )
        _string_list(item.get("keywords"), f"{where}.keywords", allow_empty=False)
        effort_item = item.get("effort_item")
        _require(
            isinstance(effort_item, str) and effort_item in effort_items,
            f"{where}.effort_item must name an effort_table item.",
        )


def resolve_pack(pack: Optional[Mapping[str, Any]]) -> Dict[str, Any]:
    """Return a validated deep copy of the supplied pack or the built-in pack."""
    if pack is None:
        return copy.deepcopy(load_default_pack())
    candidate = copy.deepcopy(dict(pack))
    _validate_pack(candidate)
    candidate.setdefault("version", "1.0")
    candidate.setdefault("product", "ScopeGuard")
    candidate.setdefault(
        "currency", candidate.get("effort_table", {}).get("currency", "INR")
    )
    return candidate


# ---------------------------------------------------------------------------
# Text matching helpers
# ---------------------------------------------------------------------------


def _phrase_pattern(phrase: str) -> str:
    words = [re.escape(part) for part in phrase.strip().split() if part]
    if not words:
        return ""
    return r"(?<!\w)" + r"\s+".join(words) + r"(?!\w)"


def _find_phrase(text: str, phrase: str) -> Optional[re.Match[str]]:
    if not phrase or not phrase.strip():
        return None
    return re.search(_phrase_pattern(phrase), text, re.IGNORECASE)


def _find_phrase_any(text: str, phrases: Iterable[str]) -> Optional[Tuple[str, re.Match[str]]]:
    for phrase in phrases:
        match = _find_phrase(text, phrase)
        if match:
            return phrase, match
    return None


def _sentence_quote(text: str, start: int, end: int, limit: int = 220) -> str:
    """Return a verbatim substring around a match, preferring a full sentence."""
    left = start
    while left > 0 and text[left - 1] not in ".!?\n":
        left -= 1
        if start - left > limit:
            break
    right = end
    while right < len(text) and text[right] not in ".!?\n":
        right += 1
        if right - start > limit:
            break
    snippet = text[left:right].strip()
    if not snippet:
        snippet = text[start:end]
    return snippet


def _quote_safe(text: str, quote: Optional[str]) -> Optional[str]:
    if quote and quote in text:
        return quote
    return None


def _matches_vague_near(
    text: str,
    trigger: Mapping[str, Any],
    start: int,
    end: int,
    window: int = 45,
) -> Optional[re.Match[str]]:
    for match in re.finditer(_phrase_pattern(str(trigger["word"])), text, re.IGNORECASE):
        if match.end() >= start - window and match.start() <= end + window:
            return match
    return None


# ---------------------------------------------------------------------------
# Timeline parsing and realism check
# ---------------------------------------------------------------------------

_WEEKDAYS = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}


def parse_requested_timeline(
    text: str, *, today: Optional[date] = None
) -> Optional[Dict[str, Any]]:
    """Extract a simple target duration from free text, if present."""
    candidates: List[Tuple[int, int, str, int]] = []

    unit_pattern = re.compile(
        r"(?<!\w)(\d{1,4})\s*[- ]?\s*(day|days|week|weeks|month|months)(?!\w)",
        re.IGNORECASE,
    )
    for match in unit_pattern.finditer(text):
        raw = match.group(2).lower()
        count = int(match.group(1))
        if count <= 0:
            continue
        if raw.startswith("day"):
            days = count
        elif raw.startswith("week"):
            days = count * 7
        else:
            days = count * 30
        if days <= 3650:
            candidates.append((match.start(), 0, match.group(0).strip(), days))

    weekday_pattern = re.compile(
        r"(?<!\w)by\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?!\w)",
        re.IGNORECASE,
    )
    current = today or datetime.now(timezone.utc).date()
    for match in weekday_pattern.finditer(text):
        target = _WEEKDAYS[match.group(1).lower()]
        delta = (target - current.weekday()) % 7
        if delta == 0:
            delta = 7
        candidates.append((match.start(), 1, match.group(0).strip(), delta))

    next_pattern = re.compile(
        r"(?<!\w)next\s+(week|month)(?!\w)", re.IGNORECASE
    )
    for match in next_pattern.finditer(text):
        days = 7 if match.group(1).lower() == "week" else 30
        candidates.append((match.start(), 2, match.group(0).strip(), days))

    asap_pattern = re.compile(
        r"(?<!\w)(asap|urgent|urgently|immediately)(?!\w)", re.IGNORECASE
    )
    for match in asap_pattern.finditer(text):
        candidates.append((match.start(), 3, match.group(0).strip(), 3))

    month_end_pattern = re.compile(
        r"(?<!\w)(end of (?:this )?month|this month)(?!\w)", re.IGNORECASE
    )
    for match in month_end_pattern.finditer(text):
        candidates.append((match.start(), 4, match.group(0).strip(), 30))

    if not candidates:
        return None
    candidates.sort(key=lambda entry: (entry[0], entry[1]))
    _, _, label, days = candidates[0]
    return {"label": label, "days": days, "source": "text"}


def assess_timeline_realism(
    estimate_days: float, requested: Optional[Mapping[str, Any]]
) -> Dict[str, Any]:
    """Compare a requested duration with the effort-table day estimate."""
    estimate_days_rounded = int(round(estimate_days))
    if not requested or not requested.get("days"):
        return {
            "status": "unknown",
            "requested_days": None,
            "requested_label": None,
            "estimate_days": estimate_days_rounded,
            "shortfall_days": 0,
            "message": (
                "No launch deadline found in the brief. Confirm a target date "
                "before approving scope."
            ),
        }
    requested_days = int(requested["days"])
    label = str(requested.get("label") or f"{requested_days} days")
    if estimate_days_rounded <= 0:
        return {
            "status": "comfortable",
            "requested_days": requested_days,
            "requested_label": label,
            "estimate_days": 0,
            "shortfall_days": 0,
            "message": "No delivery effort is estimated yet.",
        }
    if requested_days >= estimate_days_rounded * 1.2:
        return {
            "status": "comfortable",
            "requested_days": requested_days,
            "requested_label": label,
            "estimate_days": estimate_days_rounded,
            "shortfall_days": 0,
            "message": (
                f"Requested timeline ({label}, {requested_days} days) allows "
                f"buffer over the {estimate_days_rounded}-day effort estimate."
            ),
        }
    if requested_days >= estimate_days_rounded:
        return {
            "status": "tight",
            "requested_days": requested_days,
            "requested_label": label,
            "estimate_days": estimate_days_rounded,
            "shortfall_days": 0,
            "message": (
                f"Requested timeline ({label}, {requested_days} days) is tight "
                f"against the {estimate_days_rounded}-day effort estimate; no "
                "buffer for reviews or content delays."
            ),
        }
    shortfall = estimate_days_rounded - requested_days
    return {
        "status": "unrealistic",
        "requested_days": requested_days,
        "requested_label": label,
        "estimate_days": estimate_days_rounded,
        "shortfall_days": shortfall,
        "message": (
            f"Requested timeline ({label}, {requested_days} days) is shorter "
            f"than the {estimate_days_rounded}-day effort estimate by "
            f"{shortfall} day(s). Renegotiate the deadline or reduce scope."
        ),
    }


# ---------------------------------------------------------------------------
# Scope review (deterministic analysis)
# ---------------------------------------------------------------------------


def _effort_line(effort_table: Mapping[str, Any], key: str, kind: str) -> Dict[str, Any]:
    source = (
        effort_table.get("baselines", {}).get(key)
        if kind == "baseline"
        else effort_table.get("items", {}).get(key)
    )
    if not isinstance(source, Mapping):
        return {}
    return {
        "key": key,
        "kind": kind,
        "label": str(source.get("label", key)),
        "hours": float(source.get("hours", 0)),
        "days": float(source.get("days", 0)),
        "inr_min": float(source.get("inr_min", 0)),
        "inr_max": float(source.get("inr_max", 0)),
    }


def _number_out(value: float) -> int | float:
    rounded = round(value, 1)
    return int(rounded) if float(rounded).is_integer() else rounded


def build_estimate(
    pack: Mapping[str, Any],
    project_type: str,
    findings: Sequence[Mapping[str, Any]],
    rulebook: Mapping[str, Any],
) -> Dict[str, Any]:
    effort_table = pack["effort_table"]
    baseline_key = str(rulebook.get("baseline_key") or project_type)
    lines: List[Dict[str, Any]] = []
    baseline = _effort_line(effort_table, baseline_key, "baseline")
    if baseline:
        baseline["source_item"] = "baseline"
        lines.append(baseline)

    included_keys = {baseline_key}
    for finding in findings:
        if finding.get("status") != "Confirmed":
            continue
        effort_item = finding.get("effort_item")
        if not effort_item or effort_item in included_keys:
            continue
        line = _effort_line(effort_table, str(effort_item), "rule")
        if not line:
            continue
        included_keys.add(str(effort_item))
        line["source_item"] = finding.get("rule_id")
        lines.append(line)

    hours = sum(line["hours"] for line in lines)
    days = sum(line["days"] for line in lines)
    inr_min = sum(line["inr_min"] for line in lines)
    inr_max = sum(line["inr_max"] for line in lines)
    return {
        "currency": effort_table.get("currency", "INR"),
        "currency_symbol": effort_table.get("currency_symbol", "₹"),
        "rate_basis": effort_table.get("rate_basis", ""),
        "blended_rate_inr_per_hour": effort_table.get("blended_rate_inr_per_hour"),
        "lines": lines,
        "totals": {
            "hours": _number_out(hours),
            "days": _number_out(days),
            "inr_min": _number_out(inr_min),
            "inr_max": _number_out(inr_max),
        },
        "disclaimer": ESTIMATE_DISCLAIMER,
    }


def analyze_scope(
    text: str,
    project_type: str,
    pack: Optional[Mapping[str, Any]] = None,
    *,
    timeline_days: Optional[int] = None,
    budget_inr: Optional[int] = None,
    today: Optional[date] = None,
) -> Dict[str, Any]:
    """Run deterministic rulebook matching, scoring and effort estimation."""
    resolved = resolve_pack(pack)
    rulebooks = resolved["rulebooks"]
    if project_type not in rulebooks:
        raise PackValidationError(f"Unknown project_type: {project_type}")
    rulebook = rulebooks[project_type]
    triggers = resolved["vague_triggers"]

    # Vague-word detection (verbatim quotes preserved from the original text).
    vague_details: List[Dict[str, Any]] = []
    vague_words: List[str] = []
    for trigger in triggers:
        match = _find_phrase(text, str(trigger["word"]))
        if not match:
            continue
        quote = _sentence_quote(text, match.start(), match.end())
        vague_words.append(str(trigger["word"]))
        vague_details.append(
            {
                "word": str(trigger["word"]),
                "quote": _quote_safe(text, quote),
                "why": str(trigger.get("why", "")),
                "question": str(trigger.get("question", "")),
                "risk_points": trigger.get("risk_points", 0),
            }
        )

    findings: List[Dict[str, Any]] = []
    for item in rulebook["items"]:
        matches: List[Tuple[int, int, str]] = []
        for keyword in item.get("keywords", []):
            match = _find_phrase(text, keyword)
            if match:
                matches.append((match.start(), match.end(), match.group(0)))
        for pattern in item.get("patterns", []):
            match = re.search(pattern, text, re.IGNORECASE | re.MULTILINE)
            if match:
                matches.append((match.start(), match.end(), match.group(0)))
        if not matches:
            findings.append(
                {
                    "rule_id": item["id"],
                    "label": item["label"],
                    "category": item["category"],
                    "status": "Missing",
                    "quote": None,
                    "reason": "No supporting detail found in the brief.",
                    "question": item["question"],
                    "effort_item": item.get("effort_item"),
                    "risk_weight": item.get("risk_weight", 0),
                }
            )
            continue

        matches.sort(key=lambda entry: (entry[0], -(entry[1] - entry[0])))
        start, end, _matched = matches[0]
        quote = _sentence_quote(text, start, end)
        near_trigger: Optional[Mapping[str, Any]] = None
        for trigger in triggers:
            allowed_categories = VAGUE_CATEGORIES.get(str(trigger["word"]).lower())
            if allowed_categories and item["category"] not in allowed_categories:
                continue
            if _matches_vague_near(text, trigger, start, end):
                near_trigger = trigger
                break
        if near_trigger is not None:
            findings.append(
                {
                    "rule_id": item["id"],
                    "label": item["label"],
                    "category": item["category"],
                    "status": "Unclear",
                    "quote": _quote_safe(text, quote),
                    "reason": (
                        f"Mentioned, but nearby wording '{near_trigger['word']}' "
                        "is subjective or unmeasurable."
                    ),
                    "question": near_trigger.get("question") or item["question"],
                    "effort_item": item.get("effort_item"),
                    "risk_weight": item.get("risk_weight", 0),
                }
            )
        else:
            findings.append(
                {
                    "rule_id": item["id"],
                    "label": item["label"],
                    "category": item["category"],
                    "status": "Confirmed",
                    "quote": _quote_safe(text, quote),
                    "reason": "Supported by a direct mention in the brief.",
                    "question": None,
                    "effort_item": item.get("effort_item"),
                    "risk_weight": item.get("risk_weight", 0),
                }
            )

    counts = {
        "confirmed": sum(1 for f in findings if f["status"] == "Confirmed"),
        "unclear": sum(1 for f in findings if f["status"] == "Unclear"),
        "missing": sum(1 for f in findings if f["status"] == "Missing"),
        "total": len(findings),
    }

    estimate = build_estimate(resolved, project_type, findings, rulebook)
    estimate_days = float(estimate["totals"]["days"])

    parsed_timeline = parse_requested_timeline(text, today=today)
    if timeline_days is not None:
        requested_timeline: Optional[Dict[str, Any]] = {
            "label": f"{timeline_days} days (manual target)",
            "days": int(timeline_days),
            "source": "manual",
        }
    else:
        requested_timeline = parsed_timeline
    timeline_realism = assess_timeline_realism(estimate_days, requested_timeline)

    total_weight = sum(float(f.get("risk_weight", 0)) for f in findings) or 1.0
    missing_weight = sum(
        float(f.get("risk_weight", 0)) for f in findings if f["status"] == "Missing"
    )
    unclear_weight = sum(
        float(f.get("risk_weight", 0)) for f in findings if f["status"] == "Unclear"
    )
    base_risk = 80.0 * (missing_weight + 0.6 * unclear_weight) / total_weight
    vague_points = sum(float(detail.get("risk_points", 0)) for detail in vague_details)
    vague_component = min(12.0, vague_points)
    timeline_component = 0.0
    if timeline_realism["status"] == "unrealistic":
        timeline_component = min(
            15.0,
            8.0
            + (
                7.0 * timeline_realism["shortfall_days"] / max(estimate_days, 1.0)
            ),
        )
    elif timeline_realism["status"] == "tight":
        timeline_component = 4.0
    risk_score = int(max(0, min(100, round(base_risk + vague_component + timeline_component))))
    if risk_score >= 65:
        risk_band = "High"
    elif risk_score >= 35:
        risk_band = "Moderate"
    else:
        risk_band = "Low"

    questions: List[str] = []
    seen_questions: set[str] = set()

    def add_question(question: Optional[str]) -> None:
        if not question:
            return
        cleaned = question.strip()
        if not cleaned:
            return
        if not cleaned.endswith("?"):
            cleaned += "?"
        key = cleaned.lower()
        if key not in seen_questions:
            seen_questions.add(key)
            questions.append(cleaned)

    for finding in findings:
        if finding["status"] == "Missing" and finding.get("question"):
            add_question(finding["question"])
    for finding in findings:
        if finding["status"] == "Unclear" and finding.get("question"):
            add_question(finding["question"])
    for detail in vague_details:
        add_question(detail.get("question"))

    return {
        "engine": "deterministic",
        "project_type": project_type,
        "rulebook": {
            "id": rulebook.get("id", project_type),
            "label": rulebook.get("label", project_type),
            "description": rulebook.get("description", ""),
        },
        "points": findings,
        "vague": vague_words,
        "vague_details": vague_details,
        "questions": questions[:12],
        "counts": counts,
        "risk_score": risk_score,
        "risk_band": risk_band,
        "risk_breakdown": {
            "rulebase_component": round(base_risk, 1),
            "vague_component": round(vague_component, 1),
            "timeline_component": round(timeline_component, 1),
        },
        "estimate": estimate,
        "timeline_realism": timeline_realism,
        "requested_timeline": requested_timeline,
        "budget_inr": budget_inr,
        "pack_version": resolved.get("version", "1.0"),
    }


# ---------------------------------------------------------------------------
# Scope-change guard
# ---------------------------------------------------------------------------


def _approved_context(
    approved_scope: Mapping[str, Any],
    pack: Mapping[str, Any],
    rulebook: Mapping[str, Any],
) -> Dict[str, Any]:
    """Normalize flexible client-supplied approved v1 snapshots."""
    effort_items = pack["effort_table"]["items"]
    rule_ids = {str(item["id"]) for item in rulebook["items"]}
    by_id = {str(item["id"]): item for item in rulebook["items"]}

    ids: set[str] = set()
    effort_ids: set[str] = set()
    lines: List[str] = []
    texts: List[str] = []
    excluded_ids: set[str] = set()
    excluded_texts: List[str] = []

    def add_text(value: Any) -> None:
        if isinstance(value, str) and value.strip():
            texts.append(value.strip())

    def register_identifier(identifier: str) -> None:
        if identifier in rule_ids:
            ids.add(identifier)
        if identifier in effort_items:
            effort_ids.add(identifier)
        rule_item = by_id.get(identifier)
        if rule_item:
            add_text(rule_item.get("label"))
            add_text(rule_item.get("category"))
            for keyword in rule_item.get("keywords", []):
                add_text(keyword)
            if rule_item.get("effort_item"):
                effort_ids.add(str(rule_item["effort_item"]))

    def add_confirmed_entry(entry: Any, implied_id: Optional[str] = None) -> None:
        if isinstance(entry, str):
            value = entry.strip()
            if not value:
                return
            register_identifier(value)
            if implied_id:
                register_identifier(implied_id)
            if value in rule_ids:
                rule_item = by_id[value]
                lines.append(str(rule_item.get("label", value)))
            else:
                lines.append(value)
            add_text(value)
            return
        if not isinstance(entry, Mapping):
            return
        status = entry.get("status")
        if isinstance(status, str) and status.strip().lower() not in {
            "confirmed",
            "approved",
            "included",
            "in_scope",
            "done",
        }:
            return
        identifier_raw = (
            entry.get("id")
            or entry.get("rule_id")
            or entry.get("key")
            or implied_id
        )
        identifier = str(identifier_raw) if identifier_raw is not None else ""
        if identifier:
            register_identifier(identifier)
        effort_item = entry.get("effort_item") or entry.get("effort")
        if isinstance(effort_item, str):
            if effort_item in effort_items:
                effort_ids.add(effort_item)
            add_text(effort_item)
        label = entry.get("label") or entry.get("name") or entry.get("title")
        if identifier and not label and identifier in by_id:
            label = by_id[identifier].get("label", identifier)
        if isinstance(label, str) and label.strip():
            add_text(label)
        quote = entry.get("quote") or entry.get("text")
        if isinstance(quote, str) and quote.strip():
            add_text(quote)
        category = entry.get("category")
        if isinstance(category, str):
            add_text(category)
        for keyword in entry.get("keywords", []) or []:
            add_text(keyword)
        if isinstance(label, str) and label.strip():
            line = (
                f"{label.strip()}: {quote.strip()}"
                if isinstance(quote, str) and quote.strip()
                else label.strip()
            )
            lines.append(line)
        elif isinstance(quote, str) and quote.strip():
            lines.append(quote.strip())

    def add_excluded(entry: Any) -> None:
        if isinstance(entry, str):
            excluded_texts.append(entry.strip())
            if entry.strip() in rule_ids:
                excluded_ids.add(entry.strip())
            return
        if isinstance(entry, Mapping):
            identifier = entry.get("id") or entry.get("rule_id") or entry.get("key")
            if identifier:
                excluded_ids.add(str(identifier))
            label = entry.get("label")
            if isinstance(label, str):
                excluded_texts.append(label)
            quote = entry.get("quote")
            if isinstance(quote, str):
                excluded_texts.append(quote)

    def add_collection(value: Any) -> None:
        if isinstance(value, list):
            for entry in value:
                add_confirmed_entry(entry)
        elif isinstance(value, Mapping):
            for key, entry in value.items():
                add_confirmed_entry(entry, implied_id=str(key))

    # Supported snapshot shapes: workspace v1 export plus looser API inputs.
    for key in ("confirmed_items", "confirmed", "scope_items"):
        if key in approved_scope:
            add_collection(approved_scope[key])
    if "items" in approved_scope:
        add_collection(approved_scope["items"])
    for key in ("scope_lines", "brief_lines", "included"):
        value = approved_scope.get(key)
        if isinstance(value, list):
            for entry in value:
                add_confirmed_entry(entry)
        elif isinstance(value, str):
            add_confirmed_entry(value)
    for key in ("findings", "points"):
        value = approved_scope.get(key)
        if isinstance(value, list):
            for entry in value:
                add_confirmed_entry(entry)
    for key in ("scope", "review"):
        nested = approved_scope.get(key)
        if isinstance(nested, Mapping):
            for subkey in ("confirmed_items", "scope_lines", "points", "findings"):
                value = nested.get(subkey)
                if isinstance(value, list):
                    for entry in value:
                        add_confirmed_entry(entry)
                elif isinstance(value, Mapping):
                    add_collection(value)
        elif isinstance(nested, list):
            for entry in nested:
                add_confirmed_entry(entry)

    for key in ("excluded_items", "out_of_scope", "missing_items"):
        value = approved_scope.get(key)
        if isinstance(value, list):
            for entry in value:
                add_excluded(entry)
        elif isinstance(value, Mapping):
            for identifier, entry in value.items():
                excluded_ids.add(str(identifier))
                if isinstance(entry, str):
                    excluded_texts.append(entry)
                elif isinstance(entry, Mapping):
                    add_excluded(entry)

    fallback_parts: List[str] = []
    for key in ("brief_text", "source_text", "text", "raw_text", "brief"):
        value = approved_scope.get(key)
        if isinstance(value, str) and value.strip():
            fallback_parts.append(value)
    meta = approved_scope.get("meta")
    if isinstance(meta, Mapping):
        for key in ("project_name", "client_name"):
            if isinstance(meta.get(key), str):
                approved_scope = {**approved_scope, key: meta[key]}

    client_name = approved_scope.get("client_name")
    project_name = approved_scope.get("project_name")
    rulebook_label = str(rulebook.get("label") or rulebook.get("id") or "Project")
    if not isinstance(project_name, str) or not project_name.strip():
        project_name = rulebook_label

    return {
        "ids": ids,
        "effort_ids": effort_ids,
        "lines": lines,
        "texts": texts,
        "excluded_ids": excluded_ids,
        "excluded_texts": excluded_texts,
        "fallback_text": "\n".join(fallback_parts),
        "client_name": client_name.strip() if isinstance(client_name, str) and client_name.strip() else "there",
        "project_name": project_name.strip(),
        "version": approved_scope.get("version", 1),
    }


def _approved_item_line(
    change_item: Mapping[str, Any], context: Mapping[str, Any]
) -> Optional[str]:
    keywords = [str(change_item["label"]), *[str(k) for k in change_item.get("keywords", [])]]
    lines = context["lines"]
    for line in lines:
        if _find_phrase(line, str(change_item["label"])):
            return line
        for keyword in keywords:
            if _find_phrase(line, keyword):
                return line
    if lines:
        return lines[0]
    return None


def _is_item_approved(
    change_item: Mapping[str, Any],
    context: Mapping[str, Any],
    rulebook: Mapping[str, Any],
) -> bool:
    item_id = str(change_item["id"])
    effort_item = str(change_item.get("effort_item", ""))
    if item_id in context["excluded_ids"] or effort_item in context["excluded_ids"]:
        return False
    excluded_blob = "\n".join(context["excluded_texts"])
    if excluded_blob and _find_phrase(excluded_blob, str(change_item["label"])):
        return False
    if item_id in context["ids"] or (effort_item and effort_item in context["effort_ids"]):
        return True

    search_pool = "\n".join([*context["texts"], *context["lines"]])
    keywords = [str(k) for k in change_item.get("keywords", [])]
    if search_pool:
        if _find_phrase(search_pool, str(change_item["label"])):
            return True
        if _find_phrase_any(search_pool, keywords):
            return True
    # If the client sent only raw brief text, fall back to matching it.
    if not context["ids"] and not context["effort_ids"] and not context["lines"]:
        fallback = context["fallback_text"]
        if fallback and (
            _find_phrase(fallback, str(change_item["label"]))
            or _find_phrase_any(fallback, keywords)
        ):
            return True

    # Match against approved rulebook items via overlapping keywords (e.g. an
    # approved "payment_gateway" rule covers a "payments" change item).
    if context["ids"]:
        for rule_item in rulebook["items"]:
            if str(rule_item["id"]) not in context["ids"]:
                continue
            approved_keywords = {str(k).lower() for k in rule_item.get("keywords", [])}
            change_keywords = {str(k).lower() for k in keywords}
            if rule_item.get("effort_item") == effort_item:
                return True
            if approved_keywords & change_keywords:
                if _find_phrase_any(search_pool, keywords):
                    return True
    return False


def _collect_markers(
    text: str, markers: Iterable[str]
) -> List[Tuple[str, re.Match[str]]]:
    found: List[Tuple[str, re.Match[str]]] = []
    for marker in markers:
        match = _find_phrase(text, marker)
        if match:
            found.append((marker, match))
    found.sort(key=lambda entry: entry[1].start())
    return found


def _effort_delta(
    item_keys: Iterable[str], effort_table: Mapping[str, Any], sign: int
) -> Dict[str, Any]:
    unique_keys: List[str] = []
    for key in item_keys:
        if key and key not in unique_keys:
            unique_keys.append(key)
    lines: List[Dict[str, Any]] = []
    hours = days = inr_min = inr_max = 0.0
    for key in unique_keys:
        source = effort_table.get("items", {}).get(key)
        if not isinstance(source, Mapping):
            continue
        hours += float(source.get("hours", 0))
        days += float(source.get("days", 0))
        inr_min += float(source.get("inr_min", 0))
        inr_max += float(source.get("inr_max", 0))
        lines.append(_effort_line(effort_table, key, "rule"))
    if sign < 0:
        # Removing work reduces the cost range: delta range is [-max, -min].
        delta_min, delta_max = -inr_max, -inr_min
    else:
        delta_min, delta_max = inr_min, inr_max
    return {
        "keys": unique_keys,
        "lines": lines,
        "hours": _number_out(sign * hours),
        "days": _number_out(sign * days),
        "inr_min": _number_out(delta_min),
        "inr_max": _number_out(delta_max),
        "direction": "none" if sign == 0 or not unique_keys else ("remove" if sign < 0 else "add"),
    }


def _format_inr(value: float) -> str:
    try:
        return f"₹{int(round(value)):,}"
    except (TypeError, ValueError):  # pragma: no cover - defensive
        return f"₹{value}"


def _labels(items: Sequence[Mapping[str, Any]]) -> str:
    return ", ".join(str(item["label"]) for item in items)


def _reply_drafts(
    *,
    classification: str,
    context: Mapping[str, Any],
    change_request: str,
    matched: Sequence[Mapping[str, Any]],
    approved_matched: Sequence[Mapping[str, Any]],
    unapproved: Sequence[Mapping[str, Any]],
    delta: Mapping[str, Any],
    removal: bool,
    reason: str,
) -> Dict[str, str]:
    client = context["client_name"]
    project = context["project_name"]
    greeting_whatsapp = "Hi" if client == "there" else f"Hi {client}"
    greeting_email = "Hello" if client == "there" else f"Dear {client}"
    hours = delta["hours"]
    days = delta["days"]
    inr_min = delta["inr_min"]
    inr_max = delta["inr_max"]
    direction = delta["direction"]

    if classification == "in_scope":
        detail = (
            f"Everything in this request is already covered by the approved v1 "
            f"scope for {project}. No extra effort or cost is needed, and the "
            "timeline stays as agreed."
        )
        if approved_matched:
            detail = (
                f"{_labels(approved_matched)} is already included in the approved "
                f"v1 scope for {project}. No extra effort or cost is needed, and "
                "the timeline stays as agreed."
            )
        wa_body = f"{detail} I'll proceed within the agreed plan."
        email_body = f"{detail}\n\nI will proceed within the agreed v1 plan. If anything changes from your side, please reply in writing so we can keep the scope clear."
        subject = f"Re: Scope check for {project} — already in approved v1"
    elif classification == "out_of_scope" and removal:
        detail = (
            f"Removing {_labels(approved_matched) or _labels(matched)} changes the "
            f"approved v1 scope for {project}."
        )
        wa_body = (
            f"{detail} This is a scope change rather than part of v1. It could "
            f"reduce the estimate by about {_format_inr(-inr_max)}–"
            f"{_format_inr(-inr_min)} and {abs(hours)} hours (~{abs(days)} working "
            "days). Please confirm in writing and I'll share a revised v1 before "
            "anything changes."
        )
        email_body = (
            f"{detail}\n\nBecause it changes the approved v1 baseline, I have not "
            "made any changes yet. The indicative reduction would be about "
            f"{_format_inr(-inr_max)}–{_format_inr(-inr_min)} and {abs(hours)} "
            f"hours (~{abs(days)} working days). Please confirm in writing and I "
            "will send a revised scope and estimate for approval."
        )
        subject = f"Re: Scope change request for {project} — removal from v1"
    elif classification == "out_of_scope":
        detail = (
            f"{_labels(unapproved) or _labels(matched)} is not included in the "
            f"approved v1 scope for {project}."
        )
        wa_body = (
            f"{detail} It would be a scope change adding about {hours} hours "
            f"(~{days} working days) and an indicative {_format_inr(inr_min)}–"
            f"{_format_inr(inr_max)} (plus GST) to the estimate. I'd be glad to "
            "take it on once you approve it as a change request; until then v1 "
            "and its timeline stay as agreed."
        )
        email_body = (
            f"Thank you for the follow-up about {project}.\n\n{detail} Adding it "
            "is outside the approved v1 baseline, so I have not started any work "
            "on it yet. The indicative impact is:\n\n"
            f"  • Extra effort: {hours} hours (~{days} working days)\n"
            f"  • Estimate delta: {_format_inr(inr_min)}–{_format_inr(inr_max)} "
            "(plus GST, subject to final requirements)\n\n"
            "If you would like to proceed, please reply approving this as a "
            "change request so I can update the scope and timeline in writing. "
            "Until then, the approved v1 scope and timeline remain unchanged."
        )
        subject = f"Re: Scope check for {project} — outside approved v1"
    else:
        detail = (
            "To check this properly against the approved v1 scope, I need one "
            "clarification before confirming whether it is included or needs a "
            "change request."
        )
        wa_body = (
            f"{detail} Could you share the exact feature or screens you mean for "
            f"{project}? I'll confirm whether it sits inside v1, or send the extra "
            "effort and cost for approval before doing any work."
        )
        email_body = (
            f"Thank you for the note about {project}.\n\n{detail}\n\n"
            f"Your message: \"{change_request.strip()}\"\n\n"
            f"Why clarification is needed: {reason}\n\n"
            "Could you share the exact screens, workflow, or example you have in "
            "mind? Once I understand the details, I will confirm whether it is "
            "already inside the approved v1 scope, or send a change request with "
            "the extra effort, cost and timeline impact for your approval before "
            "any work starts."
        )
        subject = f"Re: Quick clarification on scope for {project}"

    whatsapp = (
        f"{greeting_whatsapp}, thanks for your message about {project}. {wa_body}"
    )
    email = f"{greeting_email},\n\n{email_body}\n\nBest regards,\n{project} team"
    return {"whatsapp": whatsapp, "email_subject": subject, "email": email}


def check_scope_change(
    change_request: str,
    approved_scope: Mapping[str, Any],
    *,
    project_type: Optional[str] = None,
    pack: Optional[Mapping[str, Any]] = None,
    today: Optional[date] = None,
) -> Dict[str, Any]:
    """Classify a follow-up change request against a client-supplied v1 scope."""
    del today  # reserved for future date-aware change checks
    resolved = resolve_pack(pack)
    resolved_type = project_type
    if resolved_type is None:
        candidate_type = approved_scope.get("project_type")
        resolved_type = (
            str(candidate_type) if isinstance(candidate_type, str) else "ecommerce"
        )
    if resolved_type not in resolved["rulebooks"]:
        raise PackValidationError(f"Unknown project_type: {resolved_type}")
    rulebook = resolved["rulebooks"][resolved_type]
    effort_table = resolved["effort_table"]
    scope_check = resolved["scope_check"]
    context = _approved_context(approved_scope, resolved, rulebook)

    # Match known change items in the follow-up request.
    matched_items: List[Dict[str, Any]] = []
    for change_item in scope_check["change_items"]:
        placement = _find_phrase_any(change_request, change_item["keywords"])
        if placement is None:
            continue
        keyword, match = placement
        approved = _is_item_approved(change_item, context, rulebook)
        matched_items.append(
            {
                "id": str(change_item["id"]),
                "label": str(change_item["label"]),
                "category": str(change_item["category"]),
                "effort_item": str(change_item["effort_item"]),
                "approved": approved,
                "keyword": keyword,
                "quote": _quote_safe(
                    change_request,
                    _sentence_quote(change_request, match.start(), match.end()),
                ),
                "match_start": match.start(),
            }
        )

    in_markers = _collect_markers(change_request, scope_check["in_scope_markers"])
    out_markers = _collect_markers(change_request, scope_check["out_of_scope_markers"])
    ambiguous = _collect_markers(change_request, scope_check["ambiguous_markers"])
    removals = _collect_markers(change_request, scope_check["removal_markers"])
    # "without" is often part of "without extra cost"; only treat it as a
    # removal request when it directly precedes a matched change item.
    filtered_removals: List[Tuple[str, re.Match[str]]] = []
    for marker, match in removals:
        if marker.strip().lower() != "without":
            filtered_removals.append((marker, match))
            continue
        if any(
            0 <= int(item["match_start"]) - match.end() <= 20 for item in matched_items
        ):
            filtered_removals.append((marker, match))
    removals = filtered_removals

    approved_matched = [item for item in matched_items if item["approved"]]
    unapproved = [item for item in matched_items if not item["approved"]]
    removal = bool(removals)

    classification: str
    reason: str
    quote: Optional[str] = None
    if removals:
        marker, match = removals[0]
        quote = _quote_safe(
            change_request, _sentence_quote(change_request, match.start(), match.end())
        )
    elif out_markers and not matched_items:
        _marker, match = out_markers[0]
        quote = _quote_safe(
            change_request, _sentence_quote(change_request, match.start(), match.end())
        )
    elif ambiguous:
        _marker, match = ambiguous[0]
        quote = _quote_safe(
            change_request, _sentence_quote(change_request, match.start(), match.end())
        )
    elif matched_items:
        quote = matched_items[0]["quote"]
    elif in_markers:
        _marker, match = in_markers[0]
        quote = _quote_safe(
            change_request, _sentence_quote(change_request, match.start(), match.end())
        )

    delta_items: Sequence[Mapping[str, Any]] = []
    sign = 0

    if removal and approved_matched:
        classification = "out_of_scope"
        delta_items = approved_matched
        sign = -1
        reason = (
            "This asks to remove or drop something from the approved v1 scope, "
            "which changes the baseline and needs written approval."
        )
    elif removal and not approved_matched and matched_items:
        classification = "in_scope"
        reason = (
            "The items being dropped are not part of the approved v1 scope, so "
            "no change to the baseline is needed."
        )
    elif matched_items and unapproved:
        classification = "out_of_scope"
        delta_items = unapproved
        sign = 1
        reason = (
            f"{_labels(unapproved)} is not covered by the approved v1 scope and "
            "needs a change request with extra effort and cost."
        )
        if ambiguous:
            reason += " The wording is also tentative, so confirm before starting."
    elif out_markers and not matched_items:
        classification = "out_of_scope"
        reason = (
            "The message explicitly refers to work that is not part of the "
            "approved v1 scope."
        )
    elif ambiguous:
        classification = "unclear"
        reason = (
            "The request uses tentative or subjective wording and does not map to "
            "an approved v1 line item, so it needs clarification before any work."
        )
    elif matched_items and approved_matched:
        classification = "in_scope"
        reason = (
            f"{_labels(approved_matched)} is already covered by the approved v1 "
            "scope."
        )
        if in_markers:
            reason += " The client also confirms it was previously agreed."
    elif in_markers:
        classification = "in_scope"
        reason = (
            "The message states the request is already agreed or included in the "
            "approved v1 scope."
        )
    else:
        classification = "unclear"
        reason = (
            "No approved v1 line item clearly matches this request and there is "
            "not enough detail to classify it."
        )

    delta = _effort_delta(
        [item["effort_item"] for item in delta_items], effort_table, sign
    )
    if classification == "out_of_scope" and sign > 0 and not delta["keys"]:
        # Defensive fallback; change-items are validated to have effort items.
        reason += " Effort data was unavailable for one or more items."

    # Matching brief line.
    matching_brief_line: str
    if classification == "in_scope" and approved_matched:
        matching_brief_line = _approved_item_line(approved_matched[0], context) or (
            f"Approved v1 scope includes {_labels(approved_matched)}."
        )
    elif classification == "out_of_scope" and removal and approved_matched:
        matching_brief_line = _approved_item_line(approved_matched[0], context) or (
            f"Approved v1 scope includes {_labels(approved_matched)}."
        )
    elif classification == "out_of_scope":
        excluded_labels = _labels(unapproved) or _labels(matched_items)
        matching_brief_line = (
            f"Not in approved v1 scope: {excluded_labels}."
            if excluded_labels
            else "Not in approved v1 scope."
        )
    elif classification == "in_scope":
        matching_brief_line = (
            (context["lines"][0] if context["lines"] else None)
            or "Already covered by the approved v1 agreement."
        )
    else:
        matching_brief_line = (
            "No matching line in approved v1 scope; clarify before adding work."
        )

    reply = _reply_drafts(
        classification=classification,
        context=context,
        change_request=change_request,
        matched=matched_items,
        approved_matched=approved_matched,
        unapproved=unapproved,
        delta=delta,
        removal=removal,
        reason=reason,
    )

    public_matched = [
        {
            "id": item["id"],
            "label": item["label"],
            "category": item["category"],
            "effort_item": item["effort_item"],
            "approved": item["approved"],
            "quote": item["quote"],
        }
        for item in matched_items
    ]
    return {
        "classification": classification,
        "label": {
            "in_scope": "In scope",
            "out_of_scope": "Out of scope",
            "unclear": "Needs clarification",
        }[classification],
        "reason": reason,
        "matching_brief_line": matching_brief_line,
        "quote": quote,
        "approved_scope_version": context["version"],
        "project_type": resolved_type,
        "matched_items": public_matched,
        "extra_hours": delta["hours"],
        "extra_days": delta["days"],
        "extra_inr_min": delta["inr_min"],
        "extra_inr_max": delta["inr_max"],
        "estimate_delta": {
            "hours": delta["hours"],
            "days": delta["days"],
            "inr_min": delta["inr_min"],
            "inr_max": delta["inr_max"],
            "direction": delta["direction"],
            "currency": effort_table.get("currency", "INR"),
            "lines": delta["lines"],
        },
        "reply": reply,
        "reply_whatsapp": reply["whatsapp"],
        "reply_email": reply["email"],
    }
