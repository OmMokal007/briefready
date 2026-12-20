# Configuration defaults for briefready backend
import os

# Model configuration
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen3.5:9b")
OLLAMA_HOST = os.environ.get("OLLAMA_HOST", "localhost")
OLLAMA_PORT = int(os.environ.get("OLLAMA_PORT", 11434))

# Fallback toggle - returns 503 when Ollama is down unless this is true
ENABLE_FALLBACK = os.environ.get("ENABLE_FALLBACK", "").lower() == "true"

# Rate limiting: 10 requests per minute per IP address
RATE_LIMIT_REQUESTS = 10
RATE_LIMIT_WINDOW = 60  # seconds

# API configuration
DEFAULT_API_VERSION = "v2"
