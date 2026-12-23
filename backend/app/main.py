"""BriefReady - FastAPI application for brief analysis and task extraction."""
from __future__ import annotations

import os
import re
import sys
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Dict, List, Literal, Optional, Tuple

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app import config as app_config
from app import prompts as app_prompts
from app import validation as app_validation

# app/ratelimit.py and app/fallback.py import "config"/"prompts" as top-level
# modules. Alias the package modules so those files work unchanged.
sys.modules.setdefault("config", app_config)
sys.modules.setdefault("prompts", app_prompts)

from app.config import ENABLE_FALLBACK as CONFIG_ENABLE_FALLBACK
from app.config import (
    RATE_LIMIT_REQUESTS,
    RATE_LIMIT_WINDOW,
    requesty_api_key,
    requesty_base_url,
    requesty_model,
)
from app.fallback import handle_fallback
from app.llm import LLMOutputError, LLMUnavailableError, llm_client
from app.ratelimit import RateLimiter
from app.review_fallback import fallback_questions_for_points
from app.briefready import (
    PackValidationError,
    analyze_scope,
    check_scope_change,
    load_default_pack,
)

@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Fail fast when the required Requesty.ai API key is missing."""
    if not requesty_api_key():
        raise RuntimeError(
            "REQUESTY_API_KEY is required to start BriefReady. "
            "Create a free key at https://app.requesty.ai, then set "
            "REQUESTY_API_KEY in the backend environment "
            "(or in backend/.env for local development)."
        )
    yield


# Initialize FastAPI application
app = FastAPI(
    title="BriefReady API",
    description=(
        "API for deterministic scope review, scope-creep checks and "
        "LLM-assisted brief analysis"
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# Rate limiter: 10 requests per minute per IP (from app.config / app.ratelimit).
rate_limiter = RateLimiter(RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW)
app.state.rate_limiter = rate_limiter


# Strict CORS configuration (no wildcard origins with credentials).
_default_cors_origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
_configured_origins = [
    origin.strip()
    for origin in os.environ.get("CORS_ORIGINS", "").split(",")
    if origin.strip()
]
# Optional regex for preview deployments (e.g. https://.*\.vercel\.app).
_configured_origin_regex = os.environ.get("CORS_ORIGIN_REGEX", "").strip() or None
app.add_middleware(
    CORSMiddleware,
    allow_origins=_configured_origins or _default_cors_origins,
    allow_origin_regex=_configured_origin_regex,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization"],
)


class AnalyzeRequest(BaseModel):
    """Request body for POST /api/analyze (Pydantic v2, no extra fields)."""

    model_config = ConfigDict(extra="forbid")

    prompt: str = Field(min_length=1, max_length=5000)

    @field_validator("prompt")
    @classmethod
    def prompt_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Prompt cannot be empty or contain only whitespace.")
        return value


class ReviewRequest(BaseModel):
    """Request body for POST /api/review (Pydantic v2, no extra fields)."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=8000)
    mode: Literal["Groq", "Local demo"]

    @field_validator("text")
    @classmethod
    def text_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Text cannot be empty or contain only whitespace.")
        return value


class ScopeReviewRequest(BaseModel):
    """Request body for POST /api/scope-review (deterministic engine)."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=8000)
    project_type: Literal["ecommerce", "landing_page", "mobile_app"]
    pack: Optional[Dict[str, Any]] = None
    timeline_days: Optional[int] = Field(default=None, ge=1, le=3650)
    budget_inr: Optional[int] = Field(default=None, ge=0)

    @field_validator("text")
    @classmethod
    def text_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Text cannot be empty or contain only whitespace.")
        return value


class ScopeCheckRequest(BaseModel):
    """Request body for stateless POST /api/scope-check."""

    model_config = ConfigDict(extra="forbid")

    project_type: Literal["ecommerce", "landing_page", "mobile_app"]
    approved_scope: Dict[str, Any]
    change_request: str = Field(min_length=1, max_length=8000)
    pack: Optional[Dict[str, Any]] = None

    @field_validator("change_request")
    @classmethod
    def change_request_must_not_be_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError(
                "Change request cannot be empty or contain only whitespace."
            )
        return value


@app.exception_handler(RequestValidationError)
async def request_validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Return 422 with both a friendly error and standard detail entries."""
    return JSONResponse(
        status_code=422,
        content={
            "error": "Invalid request",
            "message": "Request validation failed.",
            "detail": jsonable_encoder(exc.errors()),
        },
    )


def _fallback_enabled() -> bool:
    raw = os.environ.get("ENABLE_FALLBACK")
    if raw is None:
        return bool(CONFIG_ENABLE_FALLBACK)
    return raw.strip().lower() in {"true", "1", "yes", "on"}


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _fallback_payload(
    message: Optional[str] = None,
    suggested_actions: Optional[List[str]] = None,
) -> Dict[str, Any]:
    model = requesty_model()
    fallback_message = message or (
        f"We're having trouble connecting to {model}. Try again in a moment."
    )
    actions = suggested_actions or [
        "Check that REQUESTY_API_KEY is set and valid (https://app.requesty.ai)",
        f"Check that the model id is available: {model}",
        f"Check that the backend can reach {requesty_base_url()}",
    ]
    return {
        "quotes": [],
        "questions": [],
        "confirmed_count": 0,
        "unclear_count": 0,
        "tasks": {},
        "fallback_used": True,
        "message": fallback_message,
        "suggested_actions": actions,
    }


def _make_fallback_response(prompt_text: str) -> Dict[str, Any]:
    try:
        info = handle_fallback(prompt_text, enable_fallback=True)
        if info.get("code") == 503:
            return _fallback_payload(
                info.get("message"),
                info.get("suggested_actions"),
            )
    except Exception:
        pass
    return _fallback_payload()


def _build_analysis_prompt(text: str) -> str:
    return (
        f"{app_prompts.SYSTEM_INSTRUCTION}\n\n"
        "Analyze the brief below and return ONLY a JSON object with keys "
        '"quotes" and "questions".\n'
        '- "quotes": array of objects with "type" ("confirm", "reject", or null), '
        '"status" ("confirmed", "unclear", or "missing"), and "note".\n'
        '- "questions": array of objects with "text" and "priority" (1-10).\n\n'
        f"Input text: {text}"
    )


def _as_dict(item: Any) -> Any:
    if hasattr(item, "model_dump"):
        return item.model_dump()
    return item


def _normalize_quotes(raw_quotes: Any) -> List[Dict[str, Any]]:
    quotes: List[Dict[str, Any]] = []
    if not isinstance(raw_quotes, list):
        return quotes

    for raw in raw_quotes:
        item = _as_dict(raw)
        if not isinstance(item, dict):
            continue
        quote_type = item.get("type")
        if quote_type not in ("confirm", "reject", None):
            quote_type = None
        status = item.get("status")
        if status not in ("confirmed", "unclear", "missing"):
            status = "unclear"
        note = item.get("note")
        if note is not None and not isinstance(note, str):
            note = str(note)
        quotes.append({"type": quote_type, "status": status, "note": note})
    return quotes


def _normalize_questions(raw_questions: Any) -> List[Dict[str, Any]]:
    questions: List[Dict[str, Any]] = []
    if not isinstance(raw_questions, list):
        return questions

    for raw in raw_questions:
        item = _as_dict(raw)
        if not isinstance(item, dict):
            continue
        text = item.get("text")
        if not isinstance(text, str) or not text.strip():
            continue
        priority = item.get("priority", 5)
        try:
            priority = int(priority)
        except (TypeError, ValueError):
            priority = 5
        priority = max(1, min(10, priority))
        questions.append({"text": text, "priority": priority})
    return questions


def _extract_payload(
    data: Any,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    if isinstance(data, list):
        return _normalize_quotes(data), []
    if not isinstance(data, dict):
        return [], []

    raw_quotes = data.get("quotes")
    if raw_quotes is None and isinstance(data.get("tasks"), list):
        raw_quotes = data.get("tasks")
    raw_questions = data.get("questions", [])
    return _normalize_quotes(raw_quotes), _normalize_questions(raw_questions)


# ---------------------------------------------------------------------------
# Review compatibility layer (GET /api/status, POST /api/review)
# ---------------------------------------------------------------------------

REVIEW_MODES = ("Local demo", "Groq")
DEFAULT_REVIEW_MODE = "Local demo"

# Mirrors the frontend `categories` set in frontend/src/main.tsx.
_REVIEW_CATEGORIES = (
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

_CONFIRM_INDICATORS = (
    "agree",
    "yes",
    "accept",
    "confirm",
    "approve",
    "thats correct",
    "absolutely",
    "definitely",
)
_REJECT_INDICATORS = (
    "disagree",
    "no",
    "reject",
    "decline",
    "refuse",
    "incorrect",
    "wrong",
    "false",
)

# Ordered so more specific brief elements win over the broad "Deliverables" bucket.
_CATEGORY_KEYWORDS: Tuple[Tuple[str, Tuple[str, ...]], ...] = (
    (
        "Deadline",
        (
            "deadline",
            "due",
            "timeline",
            "schedule",
            "launch",
            "asap",
            "quickly",
            "soon",
            "urgent",
            "timeframe",
            "date",
            "week",
            "month",
            "today",
            "tomorrow",
            "when",
        ),
    ),
    (
        "Design",
        (
            "design",
            "style",
            "modern",
            "look",
            "brand",
            "logo",
            "color",
            "colour",
            "visual",
            "beautiful",
            "clean",
            "sleek",
            "aesthetic",
            "theme",
            "reference",
            "typography",
            "font",
            "layout",
            "mockup",
            "wireframe",
            "creative",
        ),
    ),
    (
        "Pages",
        (
            "page",
            "pages",
            "screen",
            "screens",
            "homepage",
            "landing",
            "about",
            "contact",
            "blog",
            "checkout",
            "dashboard",
            "navigation",
            "menu",
        ),
    ),
    (
        "Features",
        (
            "feature",
            "features",
            "functionality",
            "login",
            "signup",
            "search",
            "booking",
            "cart",
            "payment",
            "form",
            "integration",
            "api",
            "cms",
            "filter",
            "notification",
            "chat",
            "ecommerce",
            "e-commerce",
            "authentication",
            "interactive",
        ),
    ),
    (
        "Content",
        (
            "content",
            "copy",
            "text",
            "image",
            "images",
            "photo",
            "photos",
            "video",
            "videos",
            "assets",
            "media",
            "writing",
            "files",
        ),
    ),
    (
        "Acceptance",
        (
            "accept",
            "acceptance",
            "approve",
            "approval",
            "sign off",
            "sign-off",
            "definition of done",
            "revision",
            "revisions",
            "feedback",
            "criteria",
            "success",
            "testing",
            "qa",
            "how will",
        ),
    ),
    (
        "Responsibilities",
        (
            "responsible",
            "responsibility",
            "who",
            "owner",
            "provide",
            "supply",
            "hosting",
            "maintain",
            "maintenance",
            "update",
            "manages",
            "managing",
        ),
    ),
    (
        "Constraints",
        (
            "budget",
            "cost",
            "price",
            "cheap",
            "affordable",
            "limit",
            "technical",
            "platform",
            "technology",
            "stack",
            "seo",
            "accessibility",
            "compliance",
            "legal",
            "gdpr",
            "constraint",
            "restriction",
        ),
    ),
    (
        "Exclusions",
        (
            "exclusion",
            "exclude",
            "excluded",
            "out of scope",
            "not included",
            "except",
            "without",
            "avoid",
            "do not include",
            "don't include",
        ),
    ),
    (
        "Deliverables",
        (
            "deliverable",
            "deliverables",
            "handover",
            "hand over",
            "source code",
            "documentation",
            "website",
            "site",
            "app",
            "application",
            "build",
            "redesign",
            "product",
            "prototype",
        ),
    ),
)

_VAGUE_TERMS = (
    "a few",
    "a lot",
    "affordable",
    "amazing",
    "as soon as possible",
    "asap",
    "attractive",
    "beautiful",
    "best",
    "better",
    "cheap",
    "clean",
    "clear",
    "creative",
    "cutting-edge",
    "easy",
    "easy to use",
    "effective",
    "efficient",
    "engaging",
    "etc",
    "exciting",
    "fast",
    "flexible",
    "good",
    "great",
    "high-quality",
    "innovative",
    "intuitive",
    "minimal",
    "modern",
    "nice",
    "on time",
    "optimized",
    "polished",
    "professional",
    "quick",
    "quickly",
    "robust",
    "scalable",
    "seamless",
    "simple",
    "sleek",
    "some",
    "soon",
    "state-of-the-art",
    "stunning",
    "user friendly",
    "user-friendly",
    "various",
    "within budget",
    "world-class",
)

_STOPWORDS = frozenset(
    {
        "about",
        "after",
        "again",
        "also",
        "and",
        "any",
        "are",
        "because",
        "been",
        "before",
        "being",
        "between",
        "both",
        "but",
        "can",
        "could",
        "did",
        "does",
        "doing",
        "done",
        "down",
        "during",
        "each",
        "few",
        "for",
        "from",
        "further",
        "had",
        "has",
        "have",
        "having",
        "her",
        "here",
        "hers",
        "herself",
        "him",
        "himself",
        "his",
        "how",
        "into",
        "its",
        "itself",
        "just",
        "more",
        "most",
        "not",
        "now",
        "off",
        "once",
        "only",
        "other",
        "our",
        "ours",
        "ourselves",
        "out",
        "over",
        "own",
        "same",
        "she",
        "should",
        "some",
        "such",
        "than",
        "that",
        "the",
        "their",
        "theirs",
        "them",
        "themselves",
        "then",
        "there",
        "these",
        "they",
        "this",
        "those",
        "through",
        "too",
        "under",
        "until",
        "very",
        "was",
        "were",
        "what",
        "when",
        "where",
        "which",
        "while",
        "who",
        "whom",
        "why",
        "will",
        "with",
        "would",
        "you",
        "your",
        "yours",
        "yourself",
        "yourselves",
    }
)


def _review_mode() -> str:
    """Return the configured processing mode.

    This backend runs against the Requesty.ai LLM router, so the default is
    "Local demo". Set REVIEW_MODE=Groq to advertise Groq mode instead.
    """
    raw = os.environ.get("REVIEW_MODE")
    if raw is not None and raw.strip().lower() == "groq":
        return "Groq"
    return DEFAULT_REVIEW_MODE


def _check_rate_limit(request: Request) -> None:
    allowed, retry_after = rate_limiter.is_allowed(_client_ip(request))
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail={
                "error": "Rate limit exceeded",
                "message": "Too many requests. Please slow down.",
            },
            headers={"Retry-After": str(max(1, int(retry_after) + 1))},
        )


def _contains_keyword(haystack: str, keyword: str) -> bool:
    pattern = rf"(?<![a-z0-9]){re.escape(keyword)}(?![a-z0-9])"
    return re.search(pattern, haystack, re.IGNORECASE) is not None


def _category_for(item: Dict[str, Any], quote: Optional[str]) -> str:
    """Pick the closest brief category from the item's note and quote."""
    haystacks: List[str] = []
    note = item.get("note")
    if isinstance(note, str) and note.strip():
        haystacks.append(note)
    if quote:
        haystacks.append(quote)

    for haystack in haystacks:
        for category, keywords in _CATEGORY_KEYWORDS:
            if any(_contains_keyword(haystack, keyword) for keyword in keywords):
                return category
    return "Deliverables"


def _sentence_quote(text: str, index: int) -> str:
    """Return the sentence around ``index`` as a verbatim slice of ``text``."""
    start = index
    while start > 0 and text[start - 1] not in ".!?\n":
        start -= 1
    end = index
    while end < len(text) and text[end] not in ".!?\n":
        end += 1
    if end < len(text) and text[end] in ".!?":
        end += 1

    # Keep the evidence short while remaining a contiguous, verbatim substring.
    if end - start > 240:
        start = max(start, index - 80)
        end = min(end, index + 160)

    while start < end and text[start].isspace():
        start += 1
    while end > start and text[end - 1].isspace():
        end -= 1
    return text[start:end]


def _quote_for_item(item: Dict[str, Any], text: str) -> Optional[str]:
    """Resolve a verbatim quote for an extracted quote item, if possible."""
    quote_type = item.get("type")
    if quote_type in ("confirm", "reject"):
        indicators = (
            _CONFIRM_INDICATORS if quote_type == "confirm" else _REJECT_INDICATORS
        )
        for indicator in indicators:
            pattern = rf"(?<![A-Za-z0-9]){re.escape(indicator)}(?![A-Za-z0-9])"
            match = re.search(pattern, text, re.IGNORECASE)
            if match:
                sentence = _sentence_quote(text, match.start())
                if sentence:
                    return sentence

    note = item.get("note")
    if not isinstance(note, str):
        return None

    candidate = note.strip()
    if candidate and candidate in text:
        return candidate

    # Fall back to the first meaningful word from the note that appears verbatim.
    for token in re.findall(r"[A-Za-z][A-Za-z'-]{3,}", candidate):
        if token.lower() in _STOPWORDS:
            continue
        pattern = rf"(?<![A-Za-z0-9]){re.escape(token)}(?![A-Za-z0-9])"
        match = re.search(pattern, text, re.IGNORECASE)
        if match:
            return match.group(0)
    return None


def _review_points(quotes: List[Dict[str, Any]], text: str) -> List[Dict[str, Any]]:
    """Map legacy quote items onto the frontend's Point shape."""
    points: List[Dict[str, Any]] = []
    seen = set()

    for item in quotes:
        raw_status = item.get("status")
        if raw_status == "confirmed":
            status = "Confirmed"
        elif raw_status == "missing":
            status = "Missing"
        else:
            status = "Unclear"

        quote = None if status == "Missing" else _quote_for_item(item, text)
        if not quote:
            # A confirmed/unclear point without a verbatim quote cannot be shown.
            status = "Missing"
            quote = None

        category = _category_for(item, quote)
        key = (category, status, quote)
        if key in seen:
            continue
        seen.add(key)
        points.append({"category": category, "status": status, "quote": quote})

    # The frontend guard requires at least one point; never return an empty list.
    if not points:
        points.append({"category": "Deliverables", "status": "Missing", "quote": None})
    return points


def _review_questions(questions: List[Dict[str, Any]]) -> List[str]:
    """Rank extracted questions, normalise them to "?" strings and cap at 5."""
    ranked = sorted(
        enumerate(questions),
        key=lambda pair: (-int(pair[1].get("priority", 5)), pair[0]),
    )
    out: List[str] = []
    seen = set()
    for _, item in ranked:
        value = item.get("text")
        if not isinstance(value, str):
            continue
        cleaned = " ".join(value.split()).strip()
        if not cleaned:
            continue
        if not cleaned.endswith("?"):
            cleaned = cleaned.rstrip(".!;:,") + "?"
        key = cleaned.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(cleaned)
        if len(out) == 5:
            break
    return out


def _merge_fallback_questions(
    primary: List[str], fallback: List[str], *, limit: int = 5
) -> List[str]:
    """Append deterministic fallback questions, de-duplicated and capped."""
    out = list(primary[:limit])
    seen = {question.strip().lower() for question in out}
    for question in fallback:
        if len(out) >= limit:
            break
        cleaned = " ".join(question.split()).strip()
        if not cleaned:
            continue
        if not cleaned.endswith("?"):
            cleaned = cleaned.rstrip(".!;:,") + "?"
        key = cleaned.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(cleaned)
    return out


def _vague_terms(text: str) -> List[str]:
    """Find vague wording in ``text``, returning exact substrings of the source."""
    matches: List[Tuple[int, int, str]] = []
    for term in _VAGUE_TERMS:
        pattern = rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])"
        for match in re.finditer(pattern, text, re.IGNORECASE):
            matches.append((match.start(), match.end(), match.group(0)))

    # Prefer the longest term at a position and drop overlapping shorter hits.
    matches.sort(key=lambda entry: (entry[0], -(entry[1] - entry[0])))
    kept: List[str] = []
    seen = set()
    last_end = -1
    for start, end, value in matches:
        if start < last_end:
            continue
        key = value.lower()
        if key in seen:
            continue
        seen.add(key)
        kept.append(value)
        last_end = end
    return kept


async def _run_extraction(
    prompt_text: str, *, allow_fallback: bool
) -> Tuple[
    Optional[Dict[str, Any]],
    List[Dict[str, Any]],
    List[Dict[str, Any]],
    Dict[str, Any],
    Any,
]:
    """Run the LLM-assisted extraction and quote-validation flow.

    Returns ``(fallback_payload, quotes, questions, verification, data)``.
    When the LLM provider is unavailable and ``allow_fallback`` is true, the graceful
    fallback payload is returned in the first slot; otherwise HTTP 502/503 is
    raised exactly as before.
    """
    analysis_prompt = _build_analysis_prompt(prompt_text)

    try:
        result = await llm_client(analysis_prompt)
    except LLMOutputError as exc:
        raise HTTPException(status_code=502, detail=exc.detail) from exc
    except LLMUnavailableError as exc:
        if allow_fallback:
            return _make_fallback_response(prompt_text), [], [], {}, None
        raise HTTPException(status_code=503, detail=exc.detail) from exc
    except HTTPException:
        raise
    except Exception as exc:
        if allow_fallback:
            return _make_fallback_response(prompt_text), [], [], {}, None
        raise HTTPException(
            status_code=503,
            detail=f"The LLM service is unavailable: {exc}",
        ) from exc

    if isinstance(result, dict) and result.get("fallback_used"):
        if allow_fallback:
            return (
                _fallback_payload(
                    result.get("message"),
                    result.get("suggested_actions"),
                ),
                [],
                [],
                {},
                None,
            )
        raise HTTPException(
            status_code=503,
            detail=result.get("message") or "LLM service is unavailable.",
        )

    data = result.get("response", {}) if isinstance(result, dict) else result
    quotes, questions = _extract_payload(data)

    # Verbatim quote verification against the original input text.
    verification = app_validation.verify_quotes_against_text(quotes, prompt_text)
    missing_items = app_validation.validate_quotes_for_missing_items(
        quotes, prompt_text
    )
    for missing in missing_items:
        flagged = missing.get("item")
        for quote in quotes:
            if quote == flagged and quote.get("status") == "confirmed":
                quote["status"] = "unclear"

    return None, quotes, questions, verification, data


@app.get("/health")
async def health_check() -> Dict[str, Any]:
    """Health check endpoint."""
    return {
        "status": "healthy",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "version": "1.0.0",
        "llm_provider": "requesty",
        "llm_configured": bool(requesty_api_key()),
    }


@app.post("/api/analyze")
async def analyze_prompt(payload: AnalyzeRequest, request: Request) -> Dict[str, Any]:
    """Analyze a brief and return extracted quotes/questions.

    Raises:
        HTTPException: 429 rate limit, 502 invalid LLM output,
            503 LLM unavailable (when fallback is disabled).
    """
    _check_rate_limit(request)

    prompt_text = payload.prompt
    fallback, quotes, questions, verification, data = await _run_extraction(
        prompt_text, allow_fallback=_fallback_enabled()
    )
    if fallback is not None:
        return fallback

    return {
        "quotes": quotes,
        "questions": questions,
        "confirmed_count": verification.get("confirmed", 0),
        "unclear_count": verification.get("unclear", 0),
        "tasks": data,
    }


@app.get("/api/status")
async def review_status() -> JSONResponse:
    """Return the active processing mode with no-store caching semantics."""
    return JSONResponse(
        content={"mode": _review_mode()},
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/rulebooks")
async def scope_rulebooks() -> Dict[str, Any]:
    """Return the built-in BriefReady rulebooks, vague triggers and effort table."""
    return load_default_pack()


@app.post("/api/scope-review")
async def scope_review(
    payload: ScopeReviewRequest, request: Request
) -> Dict[str, Any]:
    """Deterministic rulebook review with risk scoring and effort estimates."""
    _check_rate_limit(request)
    try:
        return analyze_scope(
            payload.text,
            payload.project_type,
            pack=payload.pack,
            timeline_days=payload.timeline_days,
            budget_inr=payload.budget_inr,
        )
    except PackValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/scope-check")
async def scope_check(
    payload: ScopeCheckRequest, request: Request
) -> Dict[str, Any]:
    """Stateless comparison of a follow-up request against approved v1 scope."""
    _check_rate_limit(request)
    try:
        return check_scope_change(
            payload.change_request,
            payload.approved_scope,
            project_type=payload.project_type,
            pack=payload.pack,
        )
    except PackValidationError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@app.post("/api/review")
async def review_request(payload: ReviewRequest, request: Request) -> Dict[str, Any]:
    """Compatibility endpoint returning the frontend's ``Review`` shape.

    Raises:
        HTTPException: 429 rate limit, 409 mode mismatch, 502 invalid LLM
            output, 503 LLM unavailable.
    """
    _check_rate_limit(request)

    server_mode = _review_mode()
    if payload.mode != server_mode:
        raise HTTPException(
            status_code=409,
            detail=(
                f"Mode mismatch: the server is running in {server_mode} mode. "
                "Refresh the processing mode and try again."
            ),
        )

    fallback, quotes, questions, _verification, _data = await _run_extraction(
        payload.text, allow_fallback=False
    )
    if fallback is not None:  # pragma: no cover - allow_fallback is False
        raise HTTPException(status_code=503, detail="LLM service is unavailable.")

    points = _review_points(quotes, payload.text)
    review_questions = _review_questions(questions)
    if len(review_questions) < 3:
        review_questions = _merge_fallback_questions(
            review_questions,
            fallback_questions_for_points(points),
        )

    return {
        "points": points,
        "vague": _vague_terms(payload.text),
        "questions": review_questions,
        "mode": server_mode,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
    )
