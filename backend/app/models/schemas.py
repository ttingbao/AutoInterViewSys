from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field


QuestionType = Literal["direct", "probe"]
HistoryRole = Literal["interviewer", "candidate", "analyst"]
Gender = Literal["male", "female", "other"]
EducationLevel = Literal["undergraduate", "graduate"]


class CandidateProfile(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    name: str = Field(min_length=1, max_length=30)
    major: str = Field(min_length=1, max_length=50)
    age: int = Field(ge=16, le=80)
    student_id: str = Field(min_length=4, max_length=20)
    gender: Gender
    education_level: EducationLevel


class QuestionConfig(BaseModel):
    id: int
    project_name: str
    order: int
    type: QuestionType
    prompt: str
    focus: str
    followup_count: int = Field(ge=0, le=5, default=0)


class QuestionRuntimeRecord(BaseModel):
    main_answer: str | None = None
    followup_prompts: list[str] = Field(default_factory=list)
    followup_answers: list[str] = Field(default_factory=list)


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
    project_name: str
    question_runtime: dict[int, QuestionRuntimeRecord] = Field(default_factory=dict)
    previous_answers: dict[int, str] = Field(default_factory=dict)


class LoginRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=1, max_length=128)
    project_name: str = Field(min_length=1, max_length=120)


class RegisterRequest(CandidateProfile):
    password: str = Field(min_length=1, max_length=128)


class RegisterResponse(BaseModel):
    success: bool
    message: str


class LoginResponse(BaseModel):
    session_id: str
    candidate: CandidateProfile
    project_name: str
    next_route: str


class InterviewProjectOption(BaseModel):
    project_name: str


class QuestionUpsertPayload(BaseModel):
    project_name: str = Field(min_length=1, max_length=120)
    question_order: int = Field(ge=1)
    question_content: str = Field(min_length=1, max_length=5000)
    question_type: QuestionType
    followup_count: int = Field(ge=0, le=5, default=0)
    question_focus: str = Field(default="", max_length=255)


class QuestionUpdatePayload(BaseModel):
    project_name: str | None = Field(default=None, min_length=1, max_length=120)
    question_order: int | None = Field(default=None, ge=1)
    question_content: str | None = Field(default=None, min_length=1, max_length=5000)
    question_type: QuestionType | None = None
    followup_count: int | None = Field(default=None, ge=0, le=5)
    question_focus: str | None = Field(default=None, max_length=255)


class QuestionAdminResponse(BaseModel):
    id: int
    project_name: str
    question_order: int
    question_content: str
    question_type: QuestionType
    followup_count: int
    question_focus: str


class ProjectImportResponse(BaseModel):
    project_name: str
    imported_count: int


class AdminLoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class AdminLoginResponse(BaseModel):
    token: str


class InterviewStateResponse(BaseModel):
    session_id: str
    candidate: CandidateProfile
    current_prompt: str
    current_question_type: QuestionType
    current_question_index: int
    total_questions: int
    active_followup_count: int
    current_answer: str = ""
    can_go_previous: bool = False
    can_go_next: bool = False
    question_completion: list[bool] = Field(default_factory=list)
    completed: bool
    history: list[InterviewHistoryEntry]
    project_name: str


class AnswerRequest(BaseModel):
    session_id: str
    answer: str = Field(min_length=1, max_length=5000)


class PreviousQuestionRequest(BaseModel):
    session_id: str


class NextQuestionRequest(BaseModel):
    session_id: str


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


class ClientLogRequest(BaseModel):
    page: str
    event: str
    detail: str = ""


AsrTaskStatus = Literal["queued", "running", "succeeded", "failed"]


class AsrTaskResponse(BaseModel):
    task_id: str
    status: AsrTaskStatus
    text: str = ""
    error: str = ""
