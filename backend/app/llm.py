"""Ollama LLM integration for the briefready backend.

Calls the local Ollama HTTP API (``OLLAMA_BASE_URL`` / ``OLLAMA_MODEL``) with
low temperature and JSON output, validates the model output, retries once on
invalid JSON/schema, and raises clean HTTP 502/503 errors.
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

from app.config import ENABLE_FALLBACK as CONFIG_ENABLE_FALLBACK
from app.config import OLLAMA_HOST, OLLAMA_PORT
from app.config import OLLAMA_MODEL as CONFIG_OLLAMA_MODEL
from app.fallback import handle_fallback
from app.schemas import BriefResponse

# Public configuration (environment overrides config defaults).
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen3.5:9b")
OLLAMA_BASE_URL = os.environ.get(
    "OLLAMA_BASE_URL", f"http://{OLLAMA_HOST}:{OLLAMA_PORT}"
).rstrip("/")
TEMPERATURE = 0.1  # Must stay <= 0.2 for deterministic JSON extraction.

DEFAULT_SYSTEM_PROMPT = (
    "You are a helpful AI assistant that generates valid JSON responses. "
    "Always output ONLY a valid JSON object or array with no markdown "
    "formatting, code blocks, or explanatory text."
)


class OllamaUnavailableError(HTTPException):
    """Raised with HTTP 503 when Ollama is unreachable or down."""

    def __init__(self, detail: str = "Ollama service is unavailable."):
        super().__init__(status_code=503, detail=detail)


class OllamaOutputError(HTTPException):
    """Raised with HTTP 502 when Ollama returns invalid JSON/schema."""

    def __init__(self, detail: str = "Ollama returned invalid output."):
        super().__init__(status_code=502, detail=detail)


class _RequestsShim:
    """Small synchronous HTTP shim (the `requests` package may not be installed).

    Kept as a module attribute named ``requests`` so callers/tests can patch
    ``app.llm.requests.post`` while the implementation still uses httpx.
    """

    @staticmethod
    def post(url: str, *, headers: Optional[dict] = None, json: Any = None, timeout: float = 60.0):
        with httpx.Client(timeout=timeout) as client:
            return client.post(url, headers=headers, json=json)


requests = _RequestsShim()


def _base_url() -> str:
    return (os.environ.get("OLLAMA_BASE_URL") or OLLAMA_BASE_URL).rstrip("/")


def _model_name() -> str:
    return os.environ.get("OLLAMA_MODEL") or OLLAMA_MODEL or CONFIG_OLLAMA_MODEL


def _fallback_enabled() -> bool:
    raw = os.environ.get("ENABLE_FALLBACK")
    if raw is None:
        return bool(CONFIG_ENABLE_FALLBACK)
    return raw.strip().lower() in {"true", "1", "yes", "on"}


def _headers() -> Dict[str, str]:
    return {
        "Content-Type": "application/json",
        "Accept": "application/json",
    }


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

    return {
        "model": model,
        "prompt": prompt,
        "system": system_prompt,
        "options": {"temperature": TEMPERATURE},
        "format": "json",
        "stream": False,
        # qwen3.5:9b may otherwise emit JSON in `thinking` with an empty
        # `response`; ask Ollama to disable thinking while still tolerating it.
        "think": False,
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


def _extract_raw_output(data: Any) -> str:
    if not isinstance(data, dict):
        raise ValueError("Ollama response envelope is not a JSON object")

    raw = data.get("response")
    if not isinstance(raw, str) or not raw.strip():
        thinking = data.get("thinking")
        if isinstance(thinking, str) and thinking.strip():
            raw = thinking.strip()
        else:
            message = data.get("message")
            if isinstance(message, dict):
                raw = message.get("content")

    if not isinstance(raw, str) or not raw.strip():
        raise ValueError("Ollama returned an empty response")

    return raw


def _parse_and_validate(raw: str, schema: Optional[Type[BaseModel]] = None) -> Any:
    try:
        parsed = json.loads(_strip_code_fences(raw))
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
        "Check that Ollama is running: `ollama serve`",
        f"Verify the model is available: `ollama pull {model}`",
        f"Check that Ollama is reachable at {base_url}",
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
        "error": "Ollama unavailable",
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

    raise OllamaUnavailableError(
        f"Ollama is unavailable at {base_url} (model: {model}). {exc}"
    ) from exc


class OllamaClient:
    """Async wrapper around the Ollama HTTP API."""

    def __init__(
        self,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
    ):
        self.base_url = (base_url or OLLAMA_BASE_URL).rstrip("/")
        self.model = model or OLLAMA_MODEL

    async def post(
        self,
        url: str,
        *,
        headers: Optional[dict] = None,
        json: Any = None,
        timeout: float = 60.0,
    ):
        """POST to Ollama without blocking the event loop."""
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
        base_url = _base_url()
        model = _model_name()
        url = f"{base_url}/api/generate"
        last_error: Optional[Exception] = None

        # Two attempts total: initial call + one retry on invalid JSON/schema.
        for attempt in range(2):
            payload = _build_payload(prompt, system, model, retry=attempt == 1)
            try:
                response = self.post(
                    url,
                    headers=_headers(),
                    json=payload,
                    timeout=60.0,
                )
                if inspect.isawaitable(response):
                    response = await response
            except Exception as exc:
                return _unavailable(exc, base_url, model)

            status = getattr(response, "status_code", None)
            if status != 200:
                return _unavailable(
                    RuntimeError(f"Ollama API error ({status})"), base_url, model
                )

            try:
                data = response.json()
                if inspect.isawaitable(data):
                    data = await data
                raw_output = _extract_raw_output(data)
                return _parse_and_validate(raw_output, schema)
            except Exception as exc:
                last_error = exc
                continue

        raise OllamaOutputError(
            f"Ollama returned invalid JSON/schema after retry: {last_error}"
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
    """Synchronously call Ollama and return parsed, validated JSON."""
    base_url = _base_url()
    model = _model_name()
    url = f"{base_url}/api/generate"
    last_error: Optional[Exception] = None

    for attempt in range(2):
        payload = _build_payload(prompt, system, model, retry=attempt == 1)
        try:
            response = requests.post(
                url,
                headers=_headers(),
                json=payload,
                timeout=60.0,
            )
        except Exception as exc:
            return _unavailable(exc, base_url, model)

        status = getattr(response, "status_code", None)
        if status != 200:
            return _unavailable(
                RuntimeError(f"Ollama API error ({status})"), base_url, model
            )

        try:
            data = response.json()
            if inspect.isawaitable(data):
                raise ValueError("async response is not supported in sync mode")
            raw_output = _extract_raw_output(data)
            return _parse_and_validate(raw_output, schema)
        except Exception as exc:
            last_error = exc
            continue

    raise OllamaOutputError(
        f"Ollama returned invalid JSON/schema after retry: {last_error}"
    )


async def generate_response_async(
    prompt: str,
    *,
    system: Optional[str] = None,
    schema: Optional[Type[BaseModel]] = None,
) -> Any:
    """Asynchronously call Ollama and return parsed, validated JSON."""
    return await ollama_client.generate(prompt, system=system, schema=schema)


# Singleton client used by app.main (and patchable as app.main.ollama_client).
ollama_client = OllamaClient()
