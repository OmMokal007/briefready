"""Requesty.ai LLM integration for the BriefReady backend.

Calls the Requesty.ai OpenAI-compatible Chat Completions API
(``REQUESTY_BASE_URL`` / ``REQUESTY_MODEL`` / ``REQUESTY_API_KEY``) with low
temperature and JSON output, validates the model output, retries once on
invalid JSON/schema, and raises clean HTTP 502/503 errors.

The main scope-review and scope-check endpoints are deterministic and do not
use this client. It powers the legacy LLM-assisted extraction routes
(``POST /api/analyze`` and ``POST /api/review``).
"""
from __future__ import annotations

import asyncio
import inspect
import json
import os
from typing import Any, Dict, Optional, Type

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, ValidationError

from app.config import (
    ENABLE_FALLBACK as CONFIG_ENABLE_FALLBACK,
    LLM_TIMEOUT_SECONDS,
    REQUESTY_APP_TITLE,
    REQUESTY_HTTP_REFERER,
)
from app.config import requesty_api_key, requesty_base_url, requesty_model
from app.fallback import handle_fallback
from app.schemas import BriefResponse

TEMPERATURE = 0.1  # Must stay <= 0.2 for deterministic JSON extraction.

# Module-level defaults (read at import time; runtime helpers read env fresh).
REQUESTY_BASE_URL = requesty_base_url()
REQUESTY_MODEL = requesty_model()


DEFAULT_SYSTEM_PROMPT = (
    "You are a helpful AI assistant that generates valid JSON responses. "
    "Always output ONLY a valid JSON object or array with no markdown "
    "formatting, code blocks, or explanatory text."
)


class LLMConfigurationError(HTTPException):
    """Raised with HTTP 503 when the Requesty.ai API key is missing."""

    def __init__(
        self,
        detail: str = (
            "LLM API key is not configured. Set REQUESTY_API_KEY to a valid "
            "Requesty.ai key (free keys: https://app.requesty.ai)."
        ),
    ):
        super().__init__(status_code=503, detail=detail)


class LLMUnavailableError(HTTPException):
    """Raised with HTTP 503 when the LLM provider is unreachable or errors."""

    def __init__(self, detail: str = "LLM service is unavailable."):
        super().__init__(status_code=503, detail=detail)


class LLMOutputError(HTTPException):
    """Raised with HTTP 502 when the model returns invalid JSON/schema."""

    def __init__(self, detail: str = "LLM returned invalid output."):
        super().__init__(status_code=502, detail=detail)




class _RequestsShim:
    """Small synchronous HTTP shim (the `requests` package may not be installed).

    Kept as a module attribute named ``requests`` so callers/tests can patch
    ``app.llm.requests.post`` while the implementation still uses httpx.
    """

    @staticmethod
    def post(
        url: str,
        *,
        headers: Optional[dict] = None,
        json: Any = None,
        timeout: float = 60.0,
    ):
        with httpx.Client(timeout=timeout) as client:
            return client.post(url, headers=headers, json=json)


requests = _RequestsShim()


def _base_url() -> str:
    return requesty_base_url()


def _model_name() -> str:
    return requesty_model()


def _fallback_enabled() -> bool:
    raw = os.environ.get("ENABLE_FALLBACK")
    if raw is None:
        return bool(CONFIG_ENABLE_FALLBACK)
    return raw.strip().lower() in {"true", "1", "yes", "on"}


def _headers() -> Dict[str, str]:
    headers: Dict[str, str] = {
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    key = requesty_api_key()
    if key:
        headers["Authorization"] = f"Bearer {key}"

    referer = (
        os.environ.get("REQUESTY_HTTP_REFERER") or REQUESTY_HTTP_REFERER or ""
    ).strip()
    if referer:
        headers["HTTP-Referer"] = referer

    title = (
        os.environ.get("REQUESTY_APP_TITLE") or REQUESTY_APP_TITLE or "BriefReady"
    ).strip()
    if title:
        headers["X-Title"] = title
    return headers


def _build_payload(
    prompt: str,
    system: Optional[str],
    model: str,
    *,
    retry: bool = False,
) -> Dict[str, Any]:
    system_prompt = system or DEFAULT_SYSTEM_PROMPT
    if retry:
        system_prompt = (
            system_prompt
            + "\nYour previous response was not valid JSON matching the required "
            "schema. Return ONLY valid JSON with no extra text."
        )

    # OpenAI-compatible Chat Completions payload for Requesty.ai.
    return {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt},
        ],
        "temperature": TEMPERATURE,
        "stream": False,
    }


def _strip_code_fences(text: str) -> str:
    cleaned = text.strip()
    if not cleaned.startswith("```"):
        return cleaned

    lines = cleaned.splitlines()
    if lines and lines[0].startswith("```"):
        lines = lines[1:]
    if lines and lines[-1].strip() == "```":
        lines = lines[:-1]
    return "\n".join(lines).strip()


def _content_text(content: Any) -> Optional[str]:
    """Normalize chat-completions message content (string or content parts)."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = []
        for part in content:
            if isinstance(part, str):
                parts.append(part)
            elif isinstance(part, dict) and isinstance(part.get("text"), str):
                parts.append(part["text"])
        return "".join(parts)
    return None


def _extract_raw_output(data: Any) -> str:
    if not isinstance(data, dict):
        raise ValueError("LLM response envelope is not a JSON object")

    raw: Optional[str] = None

    # Primary shape: Requesty.ai / OpenAI chat completion.
    choices = data.get("choices")
    if isinstance(choices, list) and choices:
        first = choices[0]
        if isinstance(first, dict):
            message = first.get("message")
            if isinstance(message, dict):
                raw = _content_text(message.get("content"))
                if not (isinstance(raw, str) and raw.strip()):
                    for key in ("reasoning_content", "reasoning", "thinking"):
                        alternative = message.get(key)
                        if isinstance(alternative, str) and alternative.strip():
                            raw = alternative
                            break
            if not (isinstance(raw, str) and raw.strip()):
                text = first.get("text")
                if isinstance(text, str) and text.strip():
                    raw = text

    # Tolerate simple/legacy envelopes ({"response": ...} / {"thinking": ...}).
    if not (isinstance(raw, str) and raw.strip()):
        legacy = data.get("response")
        if isinstance(legacy, str) and legacy.strip():
            raw = legacy
        else:
            thinking = data.get("thinking")
            if isinstance(thinking, str) and thinking.strip():
                raw = thinking
            else:
                message = data.get("message")
                if isinstance(message, dict):
                    raw = _content_text(message.get("content"))

    if not (isinstance(raw, str) and raw.strip()):
        raise ValueError("LLM returned an empty response")

    return raw


def _parse_and_validate(raw: str, schema: Optional[Type[BaseModel]] = None) -> Any:
    cleaned = _strip_code_fences(raw)
    try:
        parsed = json.loads(cleaned)
    except (json.JSONDecodeError, TypeError):
        # Last resort: pull the outermost JSON object/array out of prose.
        try:
            starts = [i for i in (cleaned.find("{"), cleaned.find("[")) if i >= 0]
            if not starts:
                raise json.JSONDecodeError("No JSON value found", cleaned, 0)
            start = min(starts)
            closer = "}" if cleaned[start] == "{" else "]"
            end = cleaned.rfind(closer)
            if end <= start:
                raise json.JSONDecodeError("Unterminated JSON value", cleaned, start)
            parsed = json.loads(cleaned[start : end + 1])
        except (json.JSONDecodeError, TypeError) as exc:
            raise ValueError(f"invalid JSON: {exc}") from exc

    if schema is not None:
        if not (isinstance(schema, type) and issubclass(schema, BaseModel)):
            raise ValueError("schema must be a pydantic BaseModel subclass")
        try:
            return schema.model_validate(parsed).model_dump()
        except ValidationError as exc:
            raise ValueError(f"schema validation failed: {exc}") from exc

    if not isinstance(parsed, (dict, list)):
        raise ValueError("JSON output must be an object or array")

    # Enforce BriefResponse when the model returns a brief-shaped object.
    if isinstance(parsed, dict) and ("quotes" in parsed or "questions" in parsed):
        try:
            BriefResponse.model_validate(parsed)
        except ValidationError as exc:
            raise ValueError(f"schema validation failed: {exc}") from exc

    return parsed


def _fallback_result(reason: str, base_url: str, model: str) -> Dict[str, Any]:
    message = f"We're having trouble connecting to {model}. Try again in a moment."
    suggested_actions = [
        "Check that REQUESTY_API_KEY is set and valid (https://app.requesty.ai)",
        f"Check that the model id is available: {model}",
        f"Check that the backend can reach {base_url}",
    ]

    # Reuse app/fallback.py's messaging when it can be produced cleanly.
    try:
        fallback_info = handle_fallback(reason, enable_fallback=True)
        if fallback_info.get("code") == 503:
            message = fallback_info.get("message", message)
            suggested_actions = fallback_info.get("suggested_actions", suggested_actions)
    except Exception:
        pass

    payload = {
        "fallback_used": True,
        "message": message,
        "suggested_actions": suggested_actions,
    }
    return {
        "fallback_used": True,
        "error": "LLM unavailable",
        "message": message,
        "suggested_actions": suggested_actions,
        # Included so app.main's process_analyze can surface the fallback payload.
        "response": payload,
    }


def _unavailable(
    exc: Exception,
    base_url: str,
    model: str,
) -> Dict[str, Any]:
    if _fallback_enabled():
        return _fallback_result(str(exc), base_url, model)

    raise LLMUnavailableError(
        f"LLM provider is unavailable at {base_url} (model: {model}). {exc}"
    ) from exc


def _provider_error_message(status: Any, response: Any) -> str:
    """Explain common Requesty.ai error statuses in plain language."""
    hint = ""
    body_text = ""
    try:
        parsed = response.json()
        if isinstance(parsed, dict):
            error = parsed.get("error")
            if isinstance(error, dict):
                body_text = str(error.get("message") or "")
            elif isinstance(error, str):
                body_text = error
            elif isinstance(parsed.get("message"), str):
                body_text = str(parsed["message"])
    except Exception:
        body_text = ""
    suffix = f" {body_text.strip()[:200]}" if body_text.strip() else ""

    if status in (401, 403):
        hint = "Requesty rejected the API key; check REQUESTY_API_KEY."
    elif status == 402:
        hint = "The selected model needs credits; use a free model or top up."
    elif status == 404:
        hint = "The model id was not found; check REQUESTY_MODEL."
    elif status == 429:
        hint = "Requesty rate limit reached; wait for the window to reset."
    elif status == 503:
        hint = "Requesty is temporarily unreachable or the service is down."

    base = f"Requesty API error ({status})"
    return f"{base} {hint}{suffix}".strip()


class LLMClient:
    """Async wrapper around the Requesty.ai Chat Completions API."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
    ):
        self.base_url = (base_url or REQUESTY_BASE_URL).rstrip("/")
        self.model = model or REQUESTY_MODEL

    async def post(
        self,
        url: str,
        *,
        headers: Optional[dict] = None,
        json: Any = None,
        timeout: float = 60.0,
    ):
        """POST to the LLM provider without blocking the event loop."""
        return await asyncio.to_thread(
            requests.post, url, headers=headers, json=json, timeout=timeout
        )

    async def generate(
        self,
        prompt: str,
        *,
        system: Optional[str] = None,
        schema: Optional[Type[BaseModel]] = None,
    ) -> Any:
        if not requesty_api_key():
            raise LLMConfigurationError()

        base_url = _base_url()
        model = _model_name()
        url = f"{base_url}/chat/completions"
        last_error: Optional[Exception] = None

        # Two attempts total: initial call + one retry on invalid JSON/schema.
        for attempt in range(2):
            payload = _build_payload(prompt, system, model, retry=attempt == 1)
            try:
                response = self.post(
                    url,
                    headers=_headers(),
                    json=payload,
                    timeout=LLM_TIMEOUT_SECONDS,
                )
                if inspect.isawaitable(response):
                    response = await response
            except Exception as exc:
                return _unavailable(exc, base_url, model)

            status = getattr(response, "status_code", None)
            if status != 200:
                message = _provider_error_message(status, response)
                return _unavailable(RuntimeError(message), base_url, model)

            try:
                data = response.json()
                if inspect.isawaitable(data):
                    data = await data
                raw_output = _extract_raw_output(data)
                return _parse_and_validate(raw_output, schema)
            except Exception as exc:
                last_error = exc
                continue

        raise LLMOutputError(
            f"LLM returned invalid JSON/schema after retry: {last_error}"
        )

    async def __call__(
        self,
        prompt: str,
        *,
        system: Optional[str] = None,
        schema: Optional[Type[BaseModel]] = None,
    ) -> Dict[str, Any]:
        result = await self.generate(prompt, system=system, schema=schema)
        if isinstance(result, dict):
            if "response" in result:
                return result
            return {"response": result}
        return {"response": result}


def generate_response(
    prompt: str,
    *,
    system: Optional[str] = None,
    schema: Optional[Type[BaseModel]] = None,
) -> Any:
    """Synchronously call Requesty.ai and return parsed, validated JSON."""
    if not requesty_api_key():
        raise LLMConfigurationError()

    base_url = _base_url()
    model = _model_name()
    url = f"{base_url}/chat/completions"
    last_error: Optional[Exception] = None

    for attempt in range(2):
        payload = _build_payload(prompt, system, model, retry=attempt == 1)
        try:
            response = requests.post(
                url,
                headers=_headers(),
                json=payload,
                timeout=LLM_TIMEOUT_SECONDS,
            )
        except Exception as exc:
            return _unavailable(exc, base_url, model)

        status = getattr(response, "status_code", None)
        if status != 200:
            message = _provider_error_message(status, response)
            return _unavailable(RuntimeError(message), base_url, model)

        try:
            data = response.json()
            if inspect.isawaitable(data):
                raise ValueError("async response is not supported in sync mode")
            raw_output = _extract_raw_output(data)
            return _parse_and_validate(raw_output, schema)
        except Exception as exc:
            last_error = exc
            continue

    raise LLMOutputError(
        f"LLM returned invalid JSON/schema after retry: {last_error}"
    )


async def generate_response_async(
    prompt: str,
    *,
    system: Optional[str] = None,
    schema: Optional[Type[BaseModel]] = None,
) -> Any:
    """Asynchronously call Requesty.ai and return parsed, validated JSON."""
    return await llm_client.generate(prompt, system=system, schema=schema)


# Singleton client used by app.main (and patchable as app.main.llm_client).
llm_client = LLMClient()

