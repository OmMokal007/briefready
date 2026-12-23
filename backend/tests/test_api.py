"""API tests for the BriefReady backend."""
import json
import os
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.main import app, rate_limiter
from app.review_fallback import fallback_questions_for_points

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    """Keep rate-limit state isolated between tests."""
    rate_limiter.request_counts.clear()
    yield
    rate_limiter.request_counts.clear()


def _llm_json_response(payload):
    """Build a mocked Requesty.ai chat-completions response for a JSON payload."""
    return MagicMock(
        status_code=200,
        json=lambda: {
            "choices": [
                {
                    "index": 0,
                    "message": {
                        "role": "assistant",
                        "content": json.dumps(payload),
                    },
                    "finish_reason": "stop",
                }
            ]
        },
    )


class TestHealthEndpoint:
    """Tests for the /health endpoint."""

    def test_health_check(self):
        response = client.get("/health")
        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "healthy"
        assert "timestamp" in data
        assert "version" in data


class TestInputValidation:
    """Tests for JSON body validation on POST /api/analyze."""

    @pytest.mark.parametrize(
        "body",
        [
            {},
            {"prompt": ""},
            {"prompt": "   "},
            {"prompt": "a" * 5001},
            {"prompt": 123},
            {"prompt": "Build a modern website quickly.", "extra_field": "bad"},
        ],
    )
    def test_invalid_payloads_return_422(self, body):
        response = client.post("/api/analyze", json=body)
        assert response.status_code == 422
        data = response.json()
        assert "error" in data
        assert "message" in data
        assert "detail" in data

    def test_non_json_body_returns_422(self):
        response = client.post(
            "/api/analyze",
            content="not json",
            headers={"Content-Type": "application/json"},
        )
        assert response.status_code == 422


class TestAnalyzeSuccess:
    """Tests for successful analysis and quote verification."""

    @patch("app.main.llm_client.post")
    def test_analyze_modern_website(self, mock_post):
        llm_payload = {
            "quotes": [
                {
                    "type": "confirm",
                    "status": "confirmed",
                    "note": "Modern website requested",
                },
                {
                    "type": None,
                    "status": "unclear",
                    "note": "No deadline provided",
                },
            ],
            "questions": [
                {"text": "What is the deadline?", "priority": 8}
            ],
            "confirmed_count": 1,
            "unclear_count": 1,
        }
        mock_post.return_value = _llm_json_response(llm_payload)

        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )

        assert response.status_code == 200
        data = response.json()
        assert len(data["quotes"]) == 2
        assert data["questions"] == [
            {"text": "What is the deadline?", "priority": 8}
        ]
        # The input has no confirm/reject indicator, so verbatim verification
        # counts both quote items as unclear.
        assert data["confirmed_count"] == 0
        assert data["unclear_count"] == 2
        assert "tasks" in data
        assert data["quotes"][0]["status"] == "unclear"

    @patch("app.main.llm_client.post")
    def test_verbatim_quote_verification_confirmed(self, mock_post):
        llm_payload = {
            "quotes": [
                {
                    "type": "confirm",
                    "status": "confirmed",
                    "note": "Client confirmed the website work",
                }
            ],
            "questions": [],
            "confirmed_count": 1,
            "unclear_count": 0,
        }
        mock_post.return_value = _llm_json_response(llm_payload)

        response = client.post(
            "/api/analyze",
            json={"prompt": "Yes, I confirm we need a modern website."},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["confirmed_count"] == 1
        assert data["unclear_count"] == 0
        assert data["quotes"][0]["status"] == "confirmed"


class TestLLMErrors:
    """Tests for LLM provider error mapping."""

    @patch("app.main.llm_client.post")
    def test_malformed_json_raises_502_and_retries_once(self, mock_post):
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {"response": "invalid json syntax"},
        )

        response = client.post("/api/analyze", json={"prompt": "Test prompt"})

        assert response.status_code == 502
        assert mock_post.call_count == 2

    @patch("app.main.llm_client.post")
    def test_invalid_schema_raises_502(self, mock_post):
        llm_payload = {
            "quotes": [
                {
                    "type": "confirm",
                    "status": "confirmed",
                    "note": "Has forbidden extra field",
                    "unexpected": "bad",
                }
            ],
            "questions": [],
        }
        mock_post.return_value = _llm_json_response(llm_payload)

        response = client.post("/api/analyze", json={"prompt": "Test prompt"})

        assert response.status_code == 502
        assert mock_post.call_count == 2

    @patch("app.main.llm_client.post")
    def test_llm_unreachable_raises_503_when_fallback_off(self, mock_post):
        with patch.dict(os.environ, {"ENABLE_FALLBACK": "false"}):
            mock_post.side_effect = RuntimeError(
                "Requesty API error (503): Unreachable"
            )
            response = client.post(
                "/api/analyze", json={"prompt": "Test prompt"}
            )

        assert response.status_code == 503


class TestFallbackMode:
    """Tests for optional fallback behavior."""

    @patch("app.main.llm_client.post")
    def test_fallback_disabled_returns_503(self, mock_post):
        with patch.dict(os.environ, {"ENABLE_FALLBACK": "false"}):
            mock_post.side_effect = RuntimeError(
                "Requesty API error (503): Unreachable"
            )
            response = client.post(
                "/api/analyze", json={"prompt": "Test prompt"}
            )

        assert response.status_code == 503

    @patch("app.main.llm_client.post")
    def test_fallback_enabled_returns_graceful_payload(self, mock_post):
        with patch.dict(os.environ, {"ENABLE_FALLBACK": "true"}):
            mock_post.side_effect = RuntimeError(
                "Requesty API error (503): Unreachable"
            )
            response = client.post(
                "/api/analyze", json={"prompt": "Test prompt"}
            )

        assert response.status_code == 200
        data = response.json()
        assert data["fallback_used"] is True
        assert data["quotes"] == []
        assert data["questions"] == []
        assert "message" in data
        assert "suggested_actions" in data


class TestRateLimit:
    """Tests for the 10 requests/minute per-IP rate limit."""

    @patch("app.main.llm_client.post")
    def test_eleventh_request_returns_429(self, mock_post):
        llm_payload = {
            "quotes": [],
            "questions": [],
            "confirmed_count": 0,
            "unclear_count": 0,
        }
        mock_post.return_value = _llm_json_response(llm_payload)

        for _ in range(10):
            response = client.post(
                "/api/analyze",
                json={"prompt": "Build a modern website quickly."},
            )
            assert response.status_code == 200

        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )
        assert response.status_code == 429
        assert response.json()["detail"]["error"] == "Rate limit exceeded"
        assert "Retry-After" in response.headers


def test_llm_http_call_with_requesty_envelope():
    """End-to-end endpoint test with the Requesty.ai HTTP call mocked (sync)."""
    llm_payload = {
        "quotes": [
            {
                "type": "confirm",
                "status": "confirmed",
                "note": "Build a modern website quickly.",
            }
        ],
        "questions": [
            {"text": "What is the deadline?", "priority": 5}
        ],
        "confirmed_count": 1,
        "unclear_count": 0,
    }
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "choices": [
            {
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": json.dumps(llm_payload),
                },
                "finish_reason": "stop",
            }
        ]
    }

    with patch("app.llm.requests.post", return_value=mock_response) as mock_post:
        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )

    assert response.status_code == 200
    data = response.json()
    assert "tasks" in data
    assert "quotes" in data
    assert mock_post.called

    called_url = mock_post.call_args.args[0]
    assert called_url == "https://router.requesty.ai/v1/chat/completions"
    called_headers = mock_post.call_args.kwargs["headers"]
    assert called_headers["Authorization"] == "Bearer test-requesty-key"
    assert called_headers["X-Title"] == "BriefReady"
    called_payload = mock_post.call_args.kwargs["json"]
    assert called_payload["model"] == "google/gemma-4-31b-it"
    assert called_payload["stream"] is False
    assert called_payload["temperature"] <= 0.2
    assert [m["role"] for m in called_payload["messages"]] == ["system", "user"]


class TestRequestyPayloadAndExtraction:
    """Requesty.ai chat-completions payload and response extraction."""

    @patch("app.main.llm_client.post")
    def test_generate_payload_uses_chat_completions_low_temp(self, mock_post):
        mock_post.return_value = _llm_json_response(
            {"quotes": [], "questions": []}
        )

        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )

        assert response.status_code == 200
        call = mock_post.call_args
        assert call.args[0].endswith("/chat/completions")
        payload = call.kwargs["json"]
        assert payload["stream"] is False
        assert payload["temperature"] <= 0.2
        assert [m["role"] for m in payload["messages"]] == ["system", "user"]
        assert payload["messages"][1]["content"].endswith(
            "Build a modern website quickly."
        )
        assert call.kwargs["headers"]["Authorization"] == (
            "Bearer test-requesty-key"
        )

    @patch("app.main.llm_client.post")
    def test_empty_content_uses_reasoning_content(self, mock_post):
        llm_payload = {
            "quotes": [
                {
                    "type": "confirm",
                    "status": "confirmed",
                    "note": "Modern website requested",
                }
            ],
            "questions": [{"text": "What is the deadline?", "priority": 8}],
        }
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {
                "choices": [
                    {
                        "message": {
                            "content": "",
                            "reasoning_content": "  "
                            + json.dumps(llm_payload)
                            + "\n",
                        }
                    }
                ]
            },
        )

        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["questions"] == [
            {"text": "What is the deadline?", "priority": 8}
        ]
        assert len(data["quotes"]) == 1

    @patch("app.main.llm_client.post")
    def test_fenced_json_content_is_parsed(self, mock_post):
        llm_payload = {
            "quotes": [
                {
                    "type": None,
                    "status": "unclear",
                    "note": "No deadline provided",
                }
            ],
            "questions": [],
        }
        fenced = "```json\n" + json.dumps(llm_payload) + "\n```"
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {
                "choices": [{"message": {"content": "   " + fenced}}]
            },
        )

        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )

        assert response.status_code == 200
        assert len(response.json()["quotes"]) == 1
        assert mock_post.call_count == 1

    @patch("app.main.llm_client.post")
    def test_review_endpoint_uses_reasoning_content(self, mock_post):
        text = "Build a modern website quickly."
        llm_payload = {
            "quotes": [
                {
                    "type": "confirm",
                    "status": "confirmed",
                    "note": "Modern website requested",
                }
            ],
            "questions": [{"text": "What is the deadline?", "priority": 8}],
        }
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {
                "choices": [
                    {
                        "message": {
                            "content": "",
                            "reasoning_content": json.dumps(llm_payload),
                        }
                    }
                ]
            },
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )

        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        # The confirmed quote has no confirm indicator in the source, so the
        # existing validation marks Design as Unclear; the one model question
        # is then topped up by the deterministic fallback.
        assert data["questions"] == [
            "What is the deadline?",
            "Which design style or references should guide the look?",
        ]

    @patch("app.main.llm_client.post")
    def test_content_takes_precedence_over_reasoning(self, mock_post):
        llm_payload = {"quotes": [], "questions": []}
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(llm_payload),
                            "reasoning_content": "not valid json at all",
                        }
                    }
                ]
            },
        )

        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )

        assert response.status_code == 200
        assert response.json()["quotes"] == []
        assert mock_post.call_count == 1

    @patch("app.main.llm_client.post")
    def test_empty_content_and_empty_reasoning_still_returns_502(
        self, mock_post
    ):
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {
                "choices": [
                    {"message": {"content": "", "reasoning_content": "   "}}
                ]
            },
        )

        response = client.post(
            "/api/analyze",
            json={"prompt": "Build a modern website quickly."},
        )

        assert response.status_code == 502
        assert mock_post.call_count == 2

    @patch("app.main.llm_client.post")
    def test_rejected_api_key_mentions_requesty_key(self, mock_post, monkeypatch):
        monkeypatch.delenv("ENABLE_FALLBACK", raising=False)
        mock_post.return_value = MagicMock(
            status_code=401,
            json=lambda: {"error": {"message": "Invalid API key"}},
        )

        response = client.post(
            "/api/analyze", json={"prompt": "Build a modern website quickly."}
        )

        assert response.status_code == 503
        assert "REQUESTY_API_KEY" in response.json()["detail"]

    def test_missing_api_key_returns_503_before_calling_provider(
        self, monkeypatch
    ):
        monkeypatch.delenv("REQUESTY_API_KEY", raising=False)

        response = client.post(
            "/api/analyze", json={"prompt": "Build a modern website quickly."}
        )

        assert response.status_code == 503
        assert "REQUESTY_API_KEY" in response.json()["detail"]


CATEGORIES = {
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
}
STATUSES = {"Confirmed", "Unclear", "Missing"}


def _assert_matches_frontend_guard(data, source, mode):
    """Mirror the frontend `isReview` guard from frontend/src/main.tsx."""
    assert set(data.keys()) == {"points", "vague", "questions", "mode"}
    assert data["mode"] == mode
    assert isinstance(data["points"], list) and len(data["points"]) > 0
    for point in data["points"]:
        assert set(point.keys()) == {"category", "status", "quote"}
        assert point["category"] in CATEGORIES
        assert point["status"] in STATUSES
        if point["status"] == "Missing":
            assert point["quote"] is None
        else:
            assert isinstance(point["quote"], str)
            assert point["quote"].strip()
            assert point["quote"] in source
    assert isinstance(data["vague"], list)
    for term in data["vague"]:
        assert isinstance(term, str) and term.strip()
        assert term in source
    assert isinstance(data["questions"], list) and len(data["questions"]) <= 5
    for question in data["questions"]:
        assert isinstance(question, str) and question.strip().endswith("?")


class TestStatusEndpoint:
    """Tests for GET /api/status."""

    def test_status_defaults_to_local_demo_and_is_no_store(self, monkeypatch):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        response = client.get("/api/status")
        assert response.status_code == 200
        assert response.json() == {"mode": "Local demo"}
        assert "no-store" in response.headers.get("cache-control", "")

    def test_status_reflects_groq_mode(self, monkeypatch):
        monkeypatch.setenv("REVIEW_MODE", "Groq")
        response = client.get("/api/status")
        assert response.status_code == 200
        assert response.json() == {"mode": "Groq"}
        assert "no-store" in response.headers.get("cache-control", "")

    def test_status_unknown_mode_falls_back_to_local_demo(self, monkeypatch):
        monkeypatch.setenv("REVIEW_MODE", "something-else")
        response = client.get("/api/status")
        assert response.status_code == 200
        assert response.json() == {"mode": "Local demo"}


class TestReviewValidation:
    """Request body validation for POST /api/review."""

    @pytest.mark.parametrize(
        "body",
        [
            {},
            {"text": "Build a modern website quickly."},
            {"mode": "Local demo"},
            {"text": "", "mode": "Local demo"},
            {"text": "   \n\t", "mode": "Local demo"},
            {"text": "a" * 8001, "mode": "Local demo"},
            {"text": 123, "mode": "Local demo"},
            {"text": "Build a website.", "mode": "Requesty"},
            {"text": "Build a website.", "mode": "local demo"},
            {"text": "Build a website.", "mode": "Local demo", "extra": "bad"},
        ],
    )
    def test_invalid_review_payloads_return_422(self, body):
        response = client.post("/api/review", json=body)
        assert response.status_code == 422
        data = response.json()
        assert "error" in data
        assert "message" in data
        assert "detail" in data

    def test_non_json_body_returns_422(self):
        response = client.post(
            "/api/review",
            content="not json",
            headers={"Content-Type": "application/json"},
        )
        assert response.status_code == 422


class TestReviewModeAndLimits:
    """Mode mismatch (409) and rate limiting (429) for POST /api/review."""

    @patch("app.main.llm_client.post")
    def test_mode_mismatch_returns_409_without_calling_llm(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        response = client.post(
            "/api/review",
            json={"text": "Build a modern website quickly.", "mode": "Groq"},
        )
        assert response.status_code == 409
        assert "Local demo" in response.json()["detail"]
        assert mock_post.call_count == 0

    @patch("app.main.llm_client.post")
    def test_groq_mode_succeeds_when_server_configured_for_groq(
        self, mock_post, monkeypatch
    ):
        monkeypatch.setenv("REVIEW_MODE", "Groq")
        mock_post.return_value = _llm_json_response(
            {"quotes": [], "questions": []}
        )
        response = client.post(
            "/api/review",
            json={"text": "Build a modern website quickly.", "mode": "Groq"},
        )
        assert response.status_code == 200
        _assert_matches_frontend_guard(
            response.json(), "Build a modern website quickly.", "Groq"
        )

    @patch("app.main.llm_client.post")
    def test_groq_request_rejected_when_server_is_local_demo(
        self, mock_post, monkeypatch
    ):
        monkeypatch.setenv("REVIEW_MODE", "Groq")
        response = client.post(
            "/api/review",
            json={"text": "Build a modern website quickly.", "mode": "Local demo"},
        )
        assert response.status_code == 409
        assert "Groq" in response.json()["detail"]
        assert mock_post.call_count == 0

    @patch("app.main.llm_client.post")
    def test_eleventh_review_request_returns_429(self, mock_post, monkeypatch):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        mock_post.return_value = _llm_json_response(
            {"quotes": [], "questions": []}
        )
        for _ in range(10):
            response = client.post(
                "/api/review",
                json={"text": "Build a modern website quickly.", "mode": "Local demo"},
            )
            assert response.status_code == 200

        response = client.post(
            "/api/review",
            json={"text": "Build a modern website quickly.", "mode": "Local demo"},
        )
        assert response.status_code == 429
        assert response.json()["detail"]["error"] == "Rate limit exceeded"
        retry_after = response.headers["Retry-After"]
        assert retry_after.isdigit() and int(retry_after) >= 1


class TestReviewSuccess:
    """Response mapping and validation for POST /api/review."""

    @patch("app.main.llm_client.post")
    def test_review_maps_legacy_payload_and_passes_frontend_guard(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Build a modern website quickly."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": "confirm",
                        "status": "confirmed",
                        "note": "Modern website requested",
                    },
                    {
                        "type": None,
                        "status": "unclear",
                        "note": "No deadline provided",
                    },
                    {
                        "type": None,
                        "status": "missing",
                        "note": "Pages and features not specified",
                    },
                ],
                "questions": [
                    {"text": "What is the deadline?", "priority": 8},
                    {"text": "Which pages do you need", "priority": 5},
                    {"text": "Who provides the content?", "priority": 9},
                ],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")

        assert data["vague"] == ["modern", "quickly"]
        assert data["questions"] == [
            "Who provides the content?",
            "What is the deadline?",
            "Which pages do you need?",
        ]
        points = {
            (point["category"], point["status"], point["quote"])
            for point in data["points"]
        }
        # Existing flow flips a "confirmed" quote with no confirm indicator.
        assert ("Design", "Unclear", "modern") in points
        # Unclear item without any verbatim wording degrades to Missing.
        assert ("Deadline", "Missing", None) in points
        assert ("Pages", "Missing", None) in points

    @patch("app.main.llm_client.post")
    def test_confirmed_indicator_sentence_is_returned_verbatim(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Yes, I confirm we need a modern website."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": "confirm",
                        "status": "confirmed",
                        "note": "Client confirmed the website work",
                    }
                ],
                "questions": [],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["points"] == [
            {"category": "Deliverables", "status": "Confirmed", "quote": text}
        ]
        assert data["questions"] == []

    @patch("app.main.llm_client.post")
    def test_verbatim_note_is_used_directly_as_quote(self, mock_post, monkeypatch):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Please deliver the product copy by Friday."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": None,
                        "status": "unclear",
                        "note": "product copy",
                    }
                ],
                "questions": [],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["points"] == [
            {"category": "Content", "status": "Unclear", "quote": "product copy"}
        ]

    @patch("app.main.llm_client.post")
    def test_non_verbatim_note_never_leaks_into_quotes(self, mock_post, monkeypatch):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Build a modern website quickly."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": None,
                        "status": "unclear",
                        "note": "Completely absent wording",
                    }
                ],
                "questions": [],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["points"] == [
            {"category": "Deliverables", "status": "Missing", "quote": None}
        ]

    @patch("app.main.llm_client.post")
    def test_questions_capped_at_five_ranked_and_normalised(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Build a modern website quickly."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [],
                "questions": [
                    {"text": f"Question number {i}", "priority": i}
                    for i in range(1, 9)
                ],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert len(data["questions"]) == 5
        # Priority 10 is the most important in the existing prompt contract.
        assert data["questions"][0] == "Question number 8?"
        assert data["questions"][-1] == "Question number 4?"
        # Empty extraction still yields a valid, non-empty points list.
        assert data["points"] == [
            {"category": "Deliverables", "status": "Missing", "quote": None}
        ]

    @patch("app.main.llm_client.post")
    def test_vague_terms_preserve_source_case_and_drop_overlaps(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "We need a user-friendly, modern site ASAP."
        mock_post.return_value = _llm_json_response(
            {"quotes": [], "questions": []}
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["vague"] == ["user-friendly", "modern", "ASAP"]

    @patch("app.main.llm_client.post")
    def test_review_accepts_one_and_eight_thousand_character_texts(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        mock_post.return_value = _llm_json_response(
            {"quotes": [], "questions": []}
        )
        for text in ("a", "b" * 8000):
            response = client.post(
                "/api/review", json={"text": text, "mode": "Local demo"}
            )
            assert response.status_code == 200
            _assert_matches_frontend_guard(response.json(), text, "Local demo")


class TestFallbackQuestions:
    """Deterministic Missing/Unclear category question fallback."""

    def test_helper_returns_ordered_questions_for_open_categories(self):
        points = [
            {"category": "Pages", "status": "Confirmed", "quote": "Home page"},
            {"category": "Constraints", "status": "Unclear", "quote": "cheap"},
            {"category": "Deadline", "status": "Missing", "quote": None},
            {"category": "Features", "status": "Missing", "quote": None},
            {"category": "Content", "status": "Unclear", "quote": "copy"},
            {"category": "Design", "status": "Missing", "quote": None},
        ]

        questions = fallback_questions_for_points(points)

        assert len(questions) == 5
        assert questions[0].startswith("Which features must work at launch")
        assert "payments or checkout" in questions[0]
        assert questions[1] == "When is the final deadline or launch date?"
        assert questions[2].startswith("What budget or technical constraints")
        assert questions[3].startswith("Who will provide the text")
        assert questions[4].startswith("Which design style or references")
        assert all(question.endswith("?") for question in questions)

    def test_helper_is_deterministic_and_respects_limit(self):
        points = [
            {"category": "Deadline", "status": "Missing", "quote": None},
            {"category": "Pages", "status": "Missing", "quote": None},
            {"category": "Constraints", "status": "Unclear", "quote": "soon"},
        ]

        first = fallback_questions_for_points(points, limit=2)
        second = fallback_questions_for_points(points, limit=2)

        assert first == second
        assert first == [
            "Which pages and sections should the site include?",
            "When is the final deadline or launch date?",
        ]
        assert fallback_questions_for_points(points, limit=0) == []

    def test_helper_returns_empty_without_open_points_or_valid_entries(self):
        assert fallback_questions_for_points([]) == []
        assert fallback_questions_for_points(
            [{"category": "Pages", "status": "Confirmed", "quote": "Home"}]
        ) == []
        assert fallback_questions_for_points(
            [
                None,
                "bad",
                {"category": 123, "status": "Missing"},
                {"category": "Unknown", "status": "Missing"},
                {"category": "Pages", "status": "Confirmed", "quote": "Home"},
            ]
        ) == []

    @patch("app.main.llm_client.post")
    def test_review_adds_fallback_questions_when_model_returns_none(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Build a modern website quickly."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": None,
                        "status": "missing",
                        "note": "Pages not specified",
                    },
                    {
                        "type": None,
                        "status": "missing",
                        "note": "Feature list and payments not specified",
                    },
                    {
                        "type": None,
                        "status": "missing",
                        "note": "No deadline provided",
                    },
                    {
                        "type": None,
                        "status": "missing",
                        "note": "No budget or constraints provided",
                    },
                ],
                "questions": [],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )

        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["questions"] == [
            "Which pages and sections should the site include?",
            "Which features must work at launch, including any payments or checkout?",
            "When is the final deadline or launch date?",
            "What budget or technical constraints should we plan around?",
        ]
        assert all(q.endswith("?") for q in data["questions"])

    @patch("app.main.llm_client.post")
    def test_review_merges_fallback_only_below_three_questions(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Build a modern website quickly."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": None,
                        "status": "missing",
                        "note": "Pages not specified",
                    },
                    {
                        "type": None,
                        "status": "missing",
                        "note": "Feature list and payments not specified",
                    },
                    {
                        "type": None,
                        "status": "missing",
                        "note": "No deadline provided",
                    },
                    {
                        "type": None,
                        "status": "missing",
                        "note": "No budget or constraints provided",
                    },
                ],
                "questions": [
                    {"text": "What is the launch date?", "priority": 9},
                    {"text": "Who approves the design?", "priority": 7},
                ],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )

        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert len(data["questions"]) == 5
        assert data["questions"][:2] == [
            "What is the launch date?",
            "Who approves the design?",
        ]
        assert data["questions"][2:] == [
            "Which pages and sections should the site include?",
            "Which features must work at launch, including any payments or checkout?",
            "When is the final deadline or launch date?",
        ]

    @patch("app.main.llm_client.post")
    def test_review_does_not_add_fallback_when_three_questions_returned(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Build a modern website quickly."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": None,
                        "status": "missing",
                        "note": "Pages and features not specified",
                    }
                ],
                "questions": [
                    {"text": "What is the deadline?", "priority": 8},
                    {"text": "Which pages do you need?", "priority": 7},
                    {"text": "What is the budget?", "priority": 6},
                ],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )

        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["questions"] == [
            "What is the deadline?",
            "Which pages do you need?",
            "What is the budget?",
        ]

    @patch("app.main.llm_client.post")
    def test_review_fallback_dedupes_existing_question_and_skips_confirmed(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        text = "Yes, I confirm we need a modern website."
        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": "confirm",
                        "status": "confirmed",
                        "note": "Client confirmed the website work",
                    }
                ],
                "questions": [],
            }
        )

        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["questions"] == []

        mock_post.return_value = _llm_json_response(
            {
                "quotes": [
                    {
                        "type": None,
                        "status": "missing",
                        "note": "Pages not specified",
                    }
                ],
                "questions": [
                    {
                        "text": "Which pages and sections should the site include?",
                        "priority": 8,
                    }
                ],
            }
        )
        response = client.post(
            "/api/review", json={"text": text, "mode": "Local demo"}
        )
        assert response.status_code == 200
        data = response.json()
        _assert_matches_frontend_guard(data, text, "Local demo")
        assert data["questions"] == [
            "Which pages and sections should the site include?"
        ]


class TestReviewErrors:
    """LLM provider failure mapping for POST /api/review."""

    @patch("app.main.llm_client.post")
    def test_malformed_json_returns_502_and_retries_once(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        mock_post.return_value = MagicMock(
            status_code=200,
            json=lambda: {"response": "invalid json syntax"},
        )

        response = client.post(
            "/api/review",
            json={"text": "Build a modern website quickly.", "mode": "Local demo"},
        )
        assert response.status_code == 502
        assert mock_post.call_count == 2

    @patch("app.main.llm_client.post")
    def test_llm_unreachable_returns_503_by_default(self, mock_post, monkeypatch):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        monkeypatch.delenv("ENABLE_FALLBACK", raising=False)
        mock_post.side_effect = RuntimeError("Requesty API error (503): Unreachable")

        response = client.post(
            "/api/review",
            json={"text": "Build a modern website quickly.", "mode": "Local demo"},
        )
        assert response.status_code == 503

    @patch("app.main.llm_client.post")
    def test_llm_unreachable_still_503_when_fallback_enabled(
        self, mock_post, monkeypatch
    ):
        monkeypatch.delenv("REVIEW_MODE", raising=False)
        monkeypatch.setenv("ENABLE_FALLBACK", "true")
        mock_post.side_effect = RuntimeError("Requesty API error (503): Unreachable")

        response = client.post(
            "/api/review",
            json={"text": "Build a modern website quickly.", "mode": "Local demo"},
        )
        assert response.status_code == 503


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
