"""Tests for app/schemas.py using Pydantic v2 with pydantic.ValidationError."""

import pytest
from pydantic import ValidationError
from app.schemas import BriefResponse, BriefItem, QuestionItem


class TestBriefItem:
    """Test BriefItem model validation."""

    def test_valid_confirm_item(self):
        """Test a valid confirm item."""
        item = BriefItem(type="confirm", status="confirmed", note="Verified content")
        assert item.type == "confirm"
        assert item.status == "confirmed"
        assert item.note == "Verified content"

    def test_valid_unclear_item(self):
        """Test a valid unclear item with default values."""
        item = BriefItem(type=None, status="unclear")
        assert item.type is None
        assert item.status == "unclear"
        assert item.note is None

    def test_valid_missing_item(self):
        """Test a valid missing item."""
        item = BriefItem(type=None, status="missing", note="Content not found")
        assert item.type is None
        assert item.status == "missing"
        assert item.note == "Content not found"

    def test_extra_field_forbidden(self):
        """Test that extra fields are forbidden."""
        with pytest.raises(ValidationError) as exc_info:
            BriefItem(type="confirm", status="confirmed", note="Good", extra_field="bad")
        # Should raise ValidationError due to extra="forbid"
        assert "extra_forbidden" in str(exc_info.value).lower() or "extra inputs are not permitted" in str(exc_info.value).lower()


class TestQuestionItem:
    """Test QuestionItem model validation."""

    def test_valid_question(self):
        """Test a valid question with default priority."""
        question = QuestionItem(text="What is the meaning of life?")
        assert question.text == "What is the meaning of life?"
        assert question.priority == 5  # Default priority

    def test_question_with_priority(self):
        """Test a question with explicit priority."""
        question = QuestionItem(
            text="How does pydantic work?",
            priority=8
        )
        assert question.priority == 8

    def test_priority_too_low(self):
        """Test that priority < 1 raises ValidationError."""
        with pytest.raises(ValidationError) as exc_info:
            QuestionItem(text="Invalid", priority=0)
        # Should raise because priority must be >= 1
        assert "priority" in str(exc_info.value).lower()

    def test_priority_too_high(self):
        """Test that priority > 10 raises ValidationError."""
        with pytest.raises(ValidationError) as exc_info:
            QuestionItem(text="Invalid", priority=11)
        # Should raise because priority must be <= 10
        assert "priority" in str(exc_info.value).lower()

    def test_empty_text_forbidden(self):
        """Test that empty text raises ValidationError."""
        with pytest.raises(ValidationError) as exc_info:
            QuestionItem(text="")
        # Should raise for invalid field value
        assert "text" in str(exc_info.value).lower()


class TestBriefResponse:
    """Test BriefResponse model validation."""

    def test_valid_empty_response(self):
        """Test a valid empty response with default counts."""
        response = BriefResponse()
        assert response.quotes == []
        assert response.questions == []
        assert response.confirmed_count == 0
        assert response.unclear_count == 0

    def test_valid_populated_response(self):
        """Test a valid response with content."""
        response = BriefResponse(
            quotes=[BriefItem(type="confirm", status="confirmed")],
            questions=[QuestionItem(text="Hello?")],
            confirmed_count=1,
            unclear_count=0
        )
        assert len(response.quotes) == 1
        assert len(response.questions) == 1
        assert response.confirmed_count == 1

    def test_extra_field_forbidden(self):
        """Test that extra fields are forbidden on BriefResponse."""
        with pytest.raises(ValidationError) as exc_info:
            BriefResponse(quotes=[], questions=[], extra_data="bad")
        # Should raise ValidationError due to extra="forbid"
        assert "extra_forbidden" in str(exc_info.value).lower() or "extra inputs are not permitted" in str(exc_info.value).lower()


class TestMixedWorkflow:
    """Test combined validation workflows."""

    def test_mixed_valid_items(self):
        """Test a response with mixed item types."""
        response = BriefResponse(
            quotes=[
                BriefItem(type="confirm", status="confirmed"),
                BriefItem(type=None, status="unclear", note="Awaiting review")
            ],
            questions=[
                QuestionItem(text="First question?"),
                QuestionItem(text="Second?", priority=3)
            ]
        )
        # Note: confirmed_count is not auto-calculated; it must be set explicitly
        assert len(response.quotes) == 2
        assert len(response.questions) == 2

    def test_invalid_item_in_list(self):
        """Test that an invalid item in the list raises ValidationError."""
        with pytest.raises(ValidationError):
            BriefResponse(
                quotes=[BriefItem(type="invalid_type")],  # Invalid type value
                questions=[]
            )


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
