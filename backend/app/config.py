# Configuration defaults for the BriefReady backend
import os
from pathlib import Path

try:  # Load backend/.env automatically when python-dotenv is installed.
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
except Exception:  # pragma: no cover - dotenv is optional at runtime
    pass

# LLM provider: Requesty.ai (OpenAI-compatible router, free models available).
# REQUESTY_API_KEY is required to start the server. Get a free key at
# https://app.requesty.ai and set it in the environment (or backend/.env).
DEFAULT_REQUESTY_BASE_URL = "https://router.requesty.ai/v1"
DEFAULT_REQUESTY_MODEL = "google/gemma-4-31b-it"

REQUESTY_HTTP_REFERER = os.environ.get("REQUESTY_HTTP_REFERER", "")
REQUESTY_APP_TITLE = os.environ.get("REQUESTY_APP_TITLE", "BriefReady")
LLM_TIMEOUT_SECONDS = float(os.environ.get("LLM_TIMEOUT_SECONDS", "60"))


def requesty_api_key() -> str:
    """Return the Requesty.ai API key from the environment (empty if unset)."""
    return os.environ.get("REQUESTY_API_KEY", "").strip()


def requesty_base_url() -> str:
    """Return the Requesty router base URL without a trailing slash."""
    value = (
        os.environ.get("REQUESTY_BASE_URL") or DEFAULT_REQUESTY_BASE_URL
    ).strip().rstrip("/")
    return value or DEFAULT_REQUESTY_BASE_URL


def requesty_model() -> str:
    """Return the Requesty model id used for LLM-assisted extraction."""
    value = (os.environ.get("REQUESTY_MODEL") or DEFAULT_REQUESTY_MODEL).strip()
    return value or DEFAULT_REQUESTY_MODEL


# Fallback toggle - return a graceful payload instead of 503 when the LLM is down
ENABLE_FALLBACK = os.environ.get("ENABLE_FALLBACK", "").lower() == "true"

# Rate limiting: 10 requests per minute per IP address
RATE_LIMIT_REQUESTS = 10
RATE_LIMIT_WINDOW = 60  # seconds

# API configuration
DEFAULT_API_VERSION = "v2"
