from pathlib import Path

from fastapi import APIRouter, File, Form, Header, HTTPException, Query, UploadFile, WebSocket, WebSocketDisconnect

from backend.app.models.schemas import (
    AnswerRequest,
    AnswerResponse,
    PreviousQuestionRequest,
    NextQuestionRequest,
    AdminLoginRequest,
    AdminLoginResponse,
    InterviewProjectOption,
    QuestionAdminResponse,
    ProjectImportResponse,
    QuestionUpdatePayload,
    QuestionUpsertPayload,
    InterviewStateResponse,
    LoginRequest,
    LoginResponse,
    RegisterRequest,
    RegisterResponse,
    RunE2EFlowRequest,
    RunResult,
    ClientLogRequest,
)
from backend.app.services.interview_engine import interview_engine
from backend.app.services.aliyun_realtime_asr import aliyun_realtime_asr_service
from backend.app.testing.scenario_runner import scenario_runner

router = APIRouter()


@router.get("/health")
def healthcheck() -> dict[str, str]:
    return {"status": "ok"}


@router.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest) -> LoginResponse:
    return interview_engine.create_session(payload)


@router.post("/auth/register", response_model=RegisterResponse)
def register(payload: RegisterRequest) -> RegisterResponse:
    return interview_engine.register(payload)


@router.post("/admin/login", response_model=AdminLoginResponse)
def admin_login(payload: AdminLoginRequest) -> AdminLoginResponse:
    return interview_engine.admin_login(payload)


@router.get("/interview-projects", response_model=list[InterviewProjectOption])
def get_interview_projects() -> list[InterviewProjectOption]:
    return [InterviewProjectOption(project_name=name) for name in interview_engine.list_projects()]


@router.get("/admin/questions", response_model=list[QuestionAdminResponse])
def list_questions(project_name: str | None = Query(default=None)) -> list[QuestionAdminResponse]:
    return interview_engine.list_questions(project_name)


@router.post("/admin/questions", response_model=QuestionAdminResponse)
def create_question(
    payload: QuestionUpsertPayload,
    x_admin_token: str = Header(default=""),
) -> QuestionAdminResponse:
    return interview_engine.create_question(payload, x_admin_token)


@router.put("/admin/questions/{question_id}", response_model=QuestionAdminResponse)
def update_question_api(
    question_id: int,
    payload: QuestionUpdatePayload,
    x_admin_token: str = Header(default=""),
) -> QuestionAdminResponse:
    return interview_engine.update_question_api(question_id, payload, x_admin_token)


@router.delete("/admin/questions/{question_id}")
def delete_question_api(
    question_id: int,
    x_admin_token: str = Header(default=""),
) -> dict[str, bool]:
    interview_engine.delete_question_api(question_id, x_admin_token)
    return {"success": True}


@router.post("/admin/projects/import", response_model=ProjectImportResponse)
async def import_project_questions(
    file: UploadFile = File(...),
    project_name: str | None = Form(default=None),
    x_admin_token: str = Header(default=""),
) -> ProjectImportResponse:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix != ".csv":
        raise HTTPException(status_code=400, detail="当前仅支持 CSV 导入。")
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="上传文件为空。")
    project, count = interview_engine.import_project_questions_from_csv(
        filename=file.filename or "",
        file_bytes=content,
        admin_token=x_admin_token,
        project_name_override=project_name,
    )
    return ProjectImportResponse(project_name=project, imported_count=count)


@router.post("/interview/answer", response_model=AnswerResponse)
def submit_answer(payload: AnswerRequest) -> AnswerResponse:
    return interview_engine.answer(payload.session_id, payload.answer)


@router.post("/interview/previous", response_model=AnswerResponse)
def go_previous_question(payload: PreviousQuestionRequest) -> AnswerResponse:
    return interview_engine.go_previous_question(payload.session_id)


@router.post("/interview/next", response_model=AnswerResponse)
def go_next_question(payload: NextQuestionRequest) -> AnswerResponse:
    return interview_engine.go_next_question(payload.session_id)


@router.get("/interview/{session_id}", response_model=InterviewStateResponse)
def get_interview_state(session_id: str) -> InterviewStateResponse:
    return interview_engine.get_state(session_id)


@router.post("/testing/run-e2e-flow", response_model=RunResult)
def run_e2e_flow(payload: RunE2EFlowRequest) -> RunResult:
    return scenario_runner.run(payload)


@router.post("/client-log")
def client_log(payload: ClientLogRequest) -> dict[str, bool]:
    print(f"[client-log][{payload.page}] {payload.event} | {payload.detail}", flush=True)
    return {"success": True}


@router.websocket("/asr/realtime/ws")
async def asr_realtime_ws(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        await aliyun_realtime_asr_service.run_proxy(websocket)
    except WebSocketDisconnect:
        return
    except Exception as exc:
        try:
            await websocket.send_json({"type": "error", "detail": f"实时转写异常: {exc}"})
        except Exception:
            pass
    finally:
        try:
            await websocket.close()
        except Exception:
            pass

