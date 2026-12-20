"""Pydantic v2 schema models for brief API."""
from typing import Optional, Literal, List
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class BriefItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    
    type: Optional[Literal["confirm", "reject", None]] = None  # confirm | reject | None (unclear)
    status: Literal["confirmed", "unclear", "missing"] = "pending"
    note: Optional[str] = None


class QuestionItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    
    text: str = Field(min_length=1)
    priority: int = Field(ge=1, le=10, default=5)


class BriefResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    
    quotes: List[BriefItem] = Field(default_factory=list)
    questions: List[QuestionItem] = Field(default_factory=list)
    confirmed_count: int = 0
    unclear_count: int = 0


# Validation error handling - use pydantic.ValidationError, not a model
