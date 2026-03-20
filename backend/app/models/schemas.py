from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field


QuestionType = Literal["direct", "probe"]
HistoryRole = Literal["interviewer", "candidate", "analyst"]


class CandidateProfile(BaseModel):
    name: str = Field(min_length=1, max_length=30)
    major: str = Field(min_length=1, max_length=50)
    age: int = Field(ge=16, le=80)
    student_id: str = Field(min_length=4, max_length=20)


class QuestionConfig(BaseModel):
    id: str
    type: QuestionType
    prompt: str
    focus: str


class InterviewHistoryEntry(BaseModel):
    role: HistoryRole
    content: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)
    kind: str


class InterviewSession(BaseModel):
    session_id: str = Field(default_factory=lambda: str(uuid4()))
    candidate: CandidateProfile
    current_question_index: int = 0
    current_prompt: str
    active_followup_count: int = 0
    completed: bool = False
    history: list[InterviewHistoryEntry] = Field(default_factory=list)


class LoginRequest(CandidateProfile):
    pass


class LoginResponse(BaseModel):
    session_id: str
    candidate: CandidateProfile
    next_route: str


class InterviewStateResponse(BaseModel):
    session_id: str
    candidate: CandidateProfile
    current_prompt: str
    current_question_type: QuestionType
    current_question_index: int
    total_questions: int
    active_followup_count: int
    completed: bool
    history: list[InterviewHistoryEntry]


class AnswerRequest(BaseModel):
    session_id: str
    answer: str = Field(min_length=1, max_length=5000)


class AnswerResponse(BaseModel):
    session: InterviewStateResponse
    analysis: str | None = None
    status_message: str


class RunE2EFlowRequest(BaseModel):
    frontend_url: str | None = None
    candidate: CandidateProfile | None = None
    answers: list[str] = Field(default_factory=list)


class DebugInfo(BaseModel):
    started_at: datetime
    finished_at: datetime
    duration_ms: int
    steps: list[str] = Field(default_factory=list)
    console: list[str] = Field(default_factory=list)
    page_errors: list[str] = Field(default_factory=list)
    network_failures: list[str] = Field(default_factory=list)
    stdout: str | None = None
    stderr: str | None = None
    artifact_paths: list[str] = Field(default_factory=list)


class RunResult(BaseModel):
    success: bool
    summary: str
    debug: DebugInfo
