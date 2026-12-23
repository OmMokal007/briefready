"""Fallback handler for when the LLM provider (Requesty.ai) is unavailable.

The BriefReady scope-review and scope-check endpoints are deterministic and
never call an LLM. Only the legacy ``/api/review`` and ``/api/analyze`` routes
use the LLM, and they surface this fallback message when Requesty is down.
"""
import os


class FallbackError(Exception):
    """Raised when the LLM provider connection fails."""

    pass


def handle_fallback(user_message: str, enable_fallback: bool = True) -> dict:
    """Return a friendly fallback payload when the LLM provider is unreachable.

    Args:
        user_message: The original message that failed
        enable_fallback: Whether to attempt a graceful fallback response

    Returns:
        Dictionary with code, message and suggested actions
    """
    model = (
        os.environ.get("REQUESTY_MODEL") or "google/gemma-4-31b-it"
    ).strip()
    if not enable_fallback:
        return {
            "code": 503,
            "message": "LLM service unavailable. Please try again in a moment.",
            "fallback_enabled": False,
        }

    return {
        "code": 503,
        "message": f"We're having trouble connecting to {model}. Try again in a moment.",
        "fallback_enabled": True,
        "suggested_actions": [
            "Check that REQUESTY_API_KEY is set and valid (https://app.requesty.ai)",
            "Check that REQUESTY_MODEL is an available model id",
            "Check that the backend can reach https://router.requesty.ai",
        ],
    }
