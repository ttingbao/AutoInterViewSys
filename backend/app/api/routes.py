from fastapi import APIRouter

from backend.app.models.schemas import (
    AnswerRequest,
    AnswerResponse,
    InterviewStateResponse,
    LoginRequest,
    LoginResponse,
    RunE2EFlowRequest,
    RunResult,
)
from backend.app.services.interview_engine import interview_engine
from backend.app.testing.scenario_runner import scenario_runner

router = APIRouter()


@router.get("/health")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@router.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest) -> LoginResponse:
    return interview_engine.create_session(payload)


@router.get("/interview/{session_id}", response_model=InterviewStateResponse)
def get_interview_state(session_id: str) -> InterviewStateResponse:
    return interview_engine.get_state(session_id)


@router.post("/interview/answer", response_model=AnswerResponse)
def submit_answer(payload: AnswerRequest) -> AnswerResponse:
    return interview_engine.answer(payload.session_id, payload.answer)


@router.post("/testing/run-e2e-flow", response_model=RunResult)
def run_e2e_flow(payload: RunE2EFlowRequest) -> RunResult:
    return scenario_runner.run(payload)
