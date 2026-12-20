"""Fallback handler for when Ollama is unavailable.

When OLLAMA_MODEL is configured, attempts to connect to the model endpoint.
If that fails and ENABLE_FALLBACK is true, returns a 503 response with helpful message.
If ENABLE_FALLBACK is false, returns immediate 503 without attempting fallback.
"""


class FallbackError(Exception):
    """Raised when Ollama connection fails."""
    pass


def check_ollama_health(host: str = "localhost", port: int = 11434) -> bool:
    """Check if Ollama is reachable and healthy.
    
    Returns True if connection succeeds, False otherwise.
    Uses a simple HTTP HEAD/GET request to the health endpoint.
    """
    import urllib.request
    import json
    
    try:
        url = f"http://{host}:{port}/api/tags"
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=5) as response:
            return response.status == 200
    except (urllib.error.URLError, ConnectionRefusedError, TimeoutError):
        return False


def handle_fallback(user_message: str, enable_fallback: bool = True) -> dict:
    """Handle fallback when Ollama is down.
    
    Args:
        user_message: The original message that failed
        enable_fallback: Whether to attempt a graceful fallback response
        
    Returns:
        Dictionary with error code and message
        
    Raises:
        FallbackError: If Ollama is down and fallback is disabled
    """
    if not check_ollama_health():
        if not enable_fallback:
            return {
                "code": 503,
                "message": "Ollama API unavailable. Please restart the backend service.",
                "fallback_enabled": False
            }
        
        # Return helpful fallback response
        from prompts import FALLBACK_PROMPT
        from config import OLLAMA_MODEL
        
        return {
            "code": 503,
            "message": f"We're having trouble connecting to {OLLAMA_MODEL}. Try again in a moment.",
            "fallback_enabled": True,
            "suggested_actions": [
                "Check that Ollama is running: `ollama serve`",
                "Verify network connectivity to localhost:11434",
                "Review logs at ~/.ollama/logs/"
            ]
        }
    
    return {
        "code": 200,
        "message": "Ollama is available and responding.",
        "fallback_enabled": False
    }
