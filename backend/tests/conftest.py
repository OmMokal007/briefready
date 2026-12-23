"""Shared pytest configuration for the BriefReady backend tests."""
import os

# The Requesty.ai API key is required at runtime; tests mock the HTTP layer, so
# a dummy key keeps the configuration checks satisfied.
os.environ.setdefault("REQUESTY_API_KEY", "test-requesty-key")
