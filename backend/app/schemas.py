from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator


class StudentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=128)
    grade: int = Field(default=9, ge=6, le=12)
    language: Literal["en", "or"] = "or"
    home_language: str = Field(default="Kui", min_length=1, max_length=32)
    region: str = Field(default="Odisha", min_length=1, max_length=64)
    learning_goal: str = Field(default="Build confidence with core science and mathematics concepts.", min_length=1, max_length=1000)

    @field_validator("name", "home_language", "region", "learning_goal", mode="before")
    @classmethod
    def trim_profile_text(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class StudentLanguageUpdate(BaseModel):
    language: Literal["en", "or"]


class CredentialLoginRequest(BaseModel):
    user_id: str = Field(..., min_length=1, max_length=128)
    password: str = Field(..., min_length=1, max_length=256)
    portal: Literal["student", "teacher"]

    @field_validator("user_id", mode="before")
    @classmethod
    def trim_user_id(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class AssessRequest(BaseModel):
    attempt_id: UUID
    student_id: str
    topic: str
    language: Literal["en", "or"] = "or"
    answers: dict[str, str] = Field(..., max_length=20)


class SyncRequest(BaseModel):
    event_id: UUID
    student_id: str
    event_type: Literal["offline_checkpoint", "assessment_completed", "save_progress"]
    topic: str = Field(..., min_length=1, max_length=128)
    score: int | None = Field(default=None, ge=0, le=100)
    detail: str | None = Field(default=None, max_length=1000)
    language: Literal["en", "or"] = "or"
    answers: dict[str, str] | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def require_answers_for_assessment(self) -> "SyncRequest":
        if self.event_type == "assessment_completed" and self.answers is None:
            raise ValueError("Assessment sync requires the submitted answers.")
        return self


class NotesRequest(BaseModel):
    student_id: str
    topic: str
    language: Literal["en", "or"] = "or"


class SpeechRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1500)
    language: Literal["en", "or"] = "or"


class AgentContextMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=1000)

    @field_validator("content", mode="before")
    @classmethod
    def trim_context_content(cls, value: object) -> object:
        return value.strip()[-1000:] if isinstance(value, str) else value


class AgentAskRequest(BaseModel):
    student_id: str
    request_id: UUID | None = None
    question: str = Field(..., min_length=1, max_length=1000)
    language: Literal["en", "or"] = "or"
    history: list[AgentContextMessage] = Field(default_factory=list, max_length=8)

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value
