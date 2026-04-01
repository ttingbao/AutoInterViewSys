from __future__ import annotations

import csv
import io
import secrets
from pathlib import Path
from typing import Iterable

from fastapi import HTTPException

from backend.app.core.config import get_settings
from backend.app.models.schemas import (
    AdminLoginRequest,
    AdminLoginResponse,
    AnswerResponse,
    CandidateProfile,
    InterviewHistoryEntry,
    InterviewSession,
    InterviewStateResponse,
    LoginRequest,
    LoginResponse,
    RegisterRequest,
    RegisterResponse,
    QuestionAdminResponse,
    QuestionConfig,
    QuestionRuntimeRecord,
    QuestionUpdatePayload,
    QuestionUpsertPayload,
)
from backend.app.services.fuli_openai_client import FuliOpenAIClient
from backend.app.services.mysql_store import (
    authenticate_interview_user,
    clear_session_state,
    create_interview_user,
    create_or_update_question,
    create_question,
    delete_question,
    ensure_demo_project_questions,
    ensure_seed_questions,
    initialize_database,
    load_latest_completed_record,
    list_interview_projects,
    load_all_questions,
    load_active_session_state,
    load_questions,
    save_interview_record,
    save_session_state,
    update_question,
    verify_admin_user,
)


class InterviewEngine:
    def __init__(self) -> None:
        self._settings = get_settings()
        initialize_database()
        ensure_seed_questions(self._settings.interview_project_name)
        ensure_demo_project_questions()
        self._sessions: dict[str, InterviewSession] = {}
        self._session_questions: dict[str, list[QuestionConfig]] = {}
        self._admin_tokens: set[str] = set()
        self._fuli_client = FuliOpenAIClient.from_settings()

    def list_projects(self) -> list[str]:
        return list_interview_projects()

    def admin_login(self, payload: AdminLoginRequest) -> AdminLoginResponse:
        if not verify_admin_user(payload.username, payload.password):
            raise HTTPException(status_code=401, detail="管理员账号或密码错误。")
        token = secrets.token_urlsafe(24)
        self._admin_tokens.add(token)
        return AdminLoginResponse(token=token)

    def register(self, payload: RegisterRequest) -> RegisterResponse:
        created = create_interview_user(
            candidate=CandidateProfile(**payload.model_dump(exclude={"password"})),
            password=payload.password,
        )
        if not created:
            raise HTTPException(status_code=409, detail="用户名已存在。")
        return RegisterResponse(success=True, message="注册成功，请登录。")

    def _require_admin(self, token: str) -> None:
        if token not in self._admin_tokens:
            raise HTTPException(status_code=401, detail="管理员未登录或登录已失效。")

    def list_questions(self, project_name: str | None = None) -> list[QuestionAdminResponse]:
        return load_all_questions(project_name)

    def create_question(self, payload: QuestionUpsertPayload, admin_token: str) -> QuestionAdminResponse:
        self._require_admin(admin_token)
        question_id = create_question(
            project_name=payload.project_name,
            question_order=payload.question_order,
            question_content=payload.question_content,
            question_type=payload.question_type,
            followup_count=payload.followup_count,
            question_focus=payload.question_focus,
        )
        created = [q for q in load_all_questions(payload.project_name) if q.id == question_id]
        if not created:
            raise HTTPException(status_code=500, detail="题目创建成功但读取失败。")
        self._invalidate_project_sessions(payload.project_name)
        return created[0]

    def import_project_questions_from_csv(
        self,
        *,
        filename: str,
        file_bytes: bytes,
        admin_token: str,
        project_name_override: str | None = None,
    ) -> tuple[str, int]:
        self._require_admin(admin_token)
        text = file_bytes.decode("utf-8-sig")
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise HTTPException(status_code=400, detail="CSV 缺少表头。")

        header_map = {
            "question_order": "question_order",
            "问题序号": "question_order",
            "question_content": "question_content",
            "问题内容": "question_content",
            "question_type": "question_type",
            "问题类型": "question_type",
            "followup_count": "followup_count",
            "追问次数": "followup_count",
            "question_focus": "question_focus",
            "问题焦点": "question_focus",
        }
        normalized_headers = {header_map.get(h.strip(), h.strip()): h for h in reader.fieldnames if h}
        required = {"question_order", "question_content", "question_type", "followup_count"}
        missing = sorted(required - set(normalized_headers.keys()))
        if missing:
            raise HTTPException(status_code=400, detail=f"CSV 缺少必要列: {', '.join(missing)}")

        project_name = (project_name_override or "").strip()
        if not project_name:
            project_name = Path(filename).stem.strip()
        if not project_name:
            raise HTTPException(status_code=400, detail="无法识别项目名，请提供文件名或 project_name。")

        imported_count = 0
        for row_idx, row in enumerate(reader, start=2):
            try:
                order_raw = (row.get(normalized_headers["question_order"]) or "").strip()
                content_raw = (row.get(normalized_headers["question_content"]) or "").strip()
                type_raw = (row.get(normalized_headers["question_type"]) or "").strip().lower()
                followup_raw = (row.get(normalized_headers["followup_count"]) or "0").strip()
                focus_raw = (
                    (row.get(normalized_headers.get("question_focus", "")) or "").strip()
                    if "question_focus" in normalized_headers
                    else ""
                )

                if not order_raw or not content_raw or not type_raw:
                    continue
                question_order = int(order_raw)
                if type_raw in {"直接型", "直接题", "direct"}:
                    question_type = "direct"
                elif type_raw in {"追问型", "追问题", "probe"}:
                    question_type = "probe"
                else:
                    raise ValueError(f"问题类型不合法: {type_raw}")
                followup_count = int(followup_raw or 0)
                if question_type == "direct":
                    followup_count = 0
                if followup_count < 0 or followup_count > 5:
                    raise ValueError("追问次数范围必须在 0-5")

                create_or_update_question(
                    project_name=project_name,
                    question_order=question_order,
                    question_content=content_raw,
                    question_type=question_type,
                    followup_count=followup_count,
                    question_focus=focus_raw,
                )
                imported_count += 1
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"第 {row_idx} 行解析失败: {exc}") from exc

        if imported_count == 0:
            raise HTTPException(status_code=400, detail="未导入任何题目，请检查 CSV 内容。")
        self._invalidate_project_sessions(project_name)
        return project_name, imported_count

    def update_question_api(
        self,
        question_id: int,
        payload: QuestionUpdatePayload,
        admin_token: str,
    ) -> QuestionAdminResponse:
        self._require_admin(admin_token)
        updated = update_question(
            question_id,
            project_name=payload.project_name,
            question_order=payload.question_order,
            question_content=payload.question_content,
            question_type=payload.question_type,
            followup_count=payload.followup_count,
            question_focus=payload.question_focus,
        )
        if not updated:
            raise HTTPException(status_code=404, detail="题目不存在或没有可更新字段。")
        refreshed = [q for q in load_all_questions() if q.id == question_id]
        if not refreshed:
            raise HTTPException(status_code=404, detail="更新后未找到题目。")
        self._invalidate_project_sessions(refreshed[0].project_name)
        return refreshed[0]

    def delete_question_api(self, question_id: int, admin_token: str) -> None:
        self._require_admin(admin_token)
        all_questions = load_all_questions()
        target = next((q for q in all_questions if q.id == question_id), None)
        if target is None:
            raise HTTPException(status_code=404, detail="题目不存在。")
        deleted = delete_question(question_id)
        if not deleted:
            raise HTTPException(status_code=404, detail="题目不存在。")
        self._invalidate_project_sessions(target.project_name)

    def create_session(self, payload: LoginRequest) -> LoginResponse:
        candidate = authenticate_interview_user(payload.username, payload.password)
        if candidate is None:
            raise HTTPException(status_code=401, detail="用户名或密码错误。")

        questions = load_questions(payload.project_name)
        if not questions:
            raise HTTPException(status_code=400, detail="所选访谈项目没有可用题目。")

        resumed_session = load_active_session_state(candidate.username, payload.project_name)
        if resumed_session is not None and not resumed_session.completed:
            self._sessions[resumed_session.session_id] = resumed_session
            self._session_questions[resumed_session.session_id] = questions
            return LoginResponse(
                session_id=resumed_session.session_id,
                candidate=resumed_session.candidate,
                project_name=resumed_session.project_name,
                next_route="/microphone",
            )

        opening_question = questions[0]
        previous_answers = self._load_previous_answers(candidate.username, payload.project_name, questions)
        session = InterviewSession(
            candidate=candidate,
            project_name=opening_question.project_name,
            current_prompt=opening_question.prompt,
            previous_answers=previous_answers,
            history=[
                InterviewHistoryEntry(
                    role="interviewer",
                    content=opening_question.prompt,
                    kind="question",
                )
            ],
        )
        self._sessions[session.session_id] = session
        self._session_questions[session.session_id] = questions
        save_session_state(
            username=session.candidate.username,
            project_name=session.project_name,
            session=session,
        )
        return LoginResponse(
            session_id=session.session_id,
            candidate=session.candidate,
            project_name=session.project_name,
            next_route="/microphone",
        )

    def get_session(self, session_id: str) -> InterviewSession:
        session = self._sessions.get(session_id)
        if session is None:
            raise HTTPException(status_code=404, detail="未找到访谈会话，请重新登录。")
        return session

    def get_state(self, session_id: str) -> InterviewStateResponse:
        return self._build_state(self.get_session(session_id))

    def answer(self, session_id: str, answer: str) -> AnswerResponse:
        session = self.get_session(session_id)
        questions = self._get_session_questions(session)
        if session.completed:
            return AnswerResponse(session=self._build_state(session), analysis=None, status_message="访谈已经结束。")

        clean_answer = answer.strip()
        session.history.append(InterviewHistoryEntry(role="candidate", content=clean_answer, kind="answer"))
        question = questions[session.current_question_index]
        runtime = session.question_runtime.setdefault(question.id, QuestionRuntimeRecord())
        had_main_answer = bool((runtime.main_answer or "").strip())
        analysis = None

        if question.type == "direct":
            runtime.main_answer = clean_answer
            self._persist_question_record(session, question)
            self._advance_to_next_question(session)
            status_message = "已更新你的回答，进入下一题。" if had_main_answer else "已记录你的回答，进入下一题。"
        else:
            editing_completed_probe = (
                session.active_followup_count == 0
                and had_main_answer
                and len(runtime.followup_answers) >= question.followup_count
            )
            if editing_completed_probe:
                runtime.main_answer = clean_answer
                self._persist_question_record(session, question)
                self._advance_to_next_question(session)
                status_message = "已更新该题回答，进入下一题。"
                if session.completed:
                    save_interview_record(
                        session=session,
                        questions=questions,
                    )
                    clear_session_state(session.candidate.username, session.project_name)
                else:
                    save_session_state(
                        username=session.candidate.username,
                        project_name=session.project_name,
                        session=session,
                    )
                return AnswerResponse(session=self._build_state(session), analysis=None, status_message=status_message)

            if session.active_followup_count == 0:
                runtime.main_answer = clean_answer
            else:
                runtime.followup_answers.append(clean_answer)

            analysis = self._analyze_answer(question, clean_answer, session.active_followup_count)
            session.history.append(InterviewHistoryEntry(role="analyst", content=analysis, kind="analysis"))

            if session.active_followup_count < question.followup_count:
                session.active_followup_count += 1
                followup_prompt = self._build_followup_prompt(
                    question=question,
                    runtime=runtime,
                    followup_round=session.active_followup_count,
                )
                runtime.followup_prompts.append(followup_prompt)
                session.current_prompt = followup_prompt
                session.history.append(InterviewHistoryEntry(role="interviewer", content=followup_prompt, kind="followup"))
                status_message = f"已完成回答分析，开始第 {session.active_followup_count} 轮追问。"
            else:
                self._persist_question_record(session, question)
                self._advance_to_next_question(session)
                status_message = "追问已完成，进入下一题。"

        if session.completed:
            save_interview_record(
                session=session,
                questions=questions,
            )
            clear_session_state(session.candidate.username, session.project_name)
        else:
            save_session_state(
                username=session.candidate.username,
                project_name=session.project_name,
                session=session,
            )

        return AnswerResponse(session=self._build_state(session), analysis=analysis, status_message=status_message)

    def go_previous_question(self, session_id: str) -> AnswerResponse:
        session = self.get_session(session_id)
        questions = self._get_session_questions(session)
        if not questions:
            raise HTTPException(status_code=400, detail="当前项目没有题目。")

        if session.completed:
            target_index = max(0, self._max_answered_index(session, questions))
            session.completed = False
        else:
            target_index = session.current_question_index - 1

        if target_index < 0:
            raise HTTPException(status_code=400, detail="当前已经是第一题，无法回退。")
        if not self._is_answered_question(session, questions[target_index].id):
            raise HTTPException(status_code=400, detail="只能跳转到已回答过的题目。")

        target_question = questions[target_index]
        session.current_question_index = target_index
        session.active_followup_count = 0
        session.current_prompt = target_question.prompt

        session.history.append(
            InterviewHistoryEntry(
                role="interviewer",
                content=f"已返回上一题：{target_question.prompt}",
                kind="system",
            )
        )

        save_session_state(
            username=session.candidate.username,
            project_name=session.project_name,
            session=session,
        )
        return AnswerResponse(session=self._build_state(session), analysis=None, status_message="已返回上一题，可修改并重新提交。")

    def go_next_question(self, session_id: str) -> AnswerResponse:
        session = self.get_session(session_id)
        questions = self._get_session_questions(session)
        if session.completed:
            raise HTTPException(status_code=400, detail="访谈已结束，无法前进。")

        target_index = session.current_question_index + 1
        if target_index >= len(questions):
            raise HTTPException(status_code=400, detail="当前已经是最后一题。")
        current_question = questions[session.current_question_index]
        if not self._is_answered_question(session, current_question.id):
            raise HTTPException(status_code=400, detail="当前题尚未回答，不能前进到下一题。")

        target_question = questions[target_index]
        session.current_question_index = target_index
        session.active_followup_count = 0
        session.current_prompt = target_question.prompt
        session.history.append(
            InterviewHistoryEntry(
                role="interviewer",
                content=f"已前进到下一题：{target_question.prompt}",
                kind="system",
            )
        )
        save_session_state(
            username=session.candidate.username,
            project_name=session.project_name,
            session=session,
        )
        return AnswerResponse(session=self._build_state(session), analysis=None, status_message="已前进到下一题。")

    def _advance_to_next_question(self, session: InterviewSession) -> None:
        questions = self._get_session_questions(session)
        session.active_followup_count = 0
        session.current_question_index += 1
        if session.current_question_index >= len(questions):
            session.completed = True
            session.current_prompt = "访谈已完成，感谢你的参与。"
            session.history.append(
                InterviewHistoryEntry(role="interviewer", content=session.current_prompt, kind="completion")
            )
            return
        next_question = questions[session.current_question_index]
        session.current_prompt = next_question.prompt
        session.history.append(InterviewHistoryEntry(role="interviewer", content=next_question.prompt, kind="question"))

    def _build_state(self, session: InterviewSession) -> InterviewStateResponse:
        questions = self._get_session_questions(session)
        question_type = "direct"
        current_answer = ""
        can_go_previous = False
        can_go_next = False
        question_completion = [self._is_answered_question(session, q.id) for q in questions]
        if not session.completed:
            current_question = questions[session.current_question_index]
            question_type = current_question.type
            runtime = session.question_runtime.get(current_question.id)
            if session.active_followup_count > 0:
                if runtime and len(runtime.followup_answers) >= session.active_followup_count:
                    current_answer = runtime.followup_answers[session.active_followup_count - 1]
                else:
                    current_answer = ""
            elif runtime and runtime.main_answer:
                current_answer = runtime.main_answer
            else:
                current_answer = session.previous_answers.get(current_question.id, "")
            can_go_previous = session.current_question_index > 0 and self._is_answered_question(
                session,
                questions[session.current_question_index - 1].id,
            )
            can_go_next = (
                session.current_question_index < len(questions) - 1
                and self._is_answered_question(session, current_question.id)
            )
        return InterviewStateResponse(
            session_id=session.session_id,
            candidate=session.candidate,
            current_prompt=session.current_prompt,
            current_question_type=question_type,
            current_question_index=min(session.current_question_index + 1, len(questions)),
            total_questions=len(questions),
            active_followup_count=session.active_followup_count,
            current_answer=current_answer,
            can_go_previous=can_go_previous,
            can_go_next=can_go_next,
            question_completion=question_completion,
            completed=session.completed,
            history=session.history,
            project_name=session.project_name,
        )

    def _is_answered_question(self, session: InterviewSession, question_id: int) -> bool:
        runtime = session.question_runtime.get(question_id)
        if runtime and (runtime.main_answer or "").strip():
            return True
        return bool((session.previous_answers.get(question_id) or "").strip())

    def _max_answered_index(self, session: InterviewSession, questions: list[QuestionConfig]) -> int:
        max_index = -1
        for idx, question in enumerate(questions):
            if self._is_answered_question(session, question.id):
                max_index = idx
        return max_index

    def _analyze_answer(self, question: QuestionConfig, answer: str, followup_round: int) -> str:
        char_count = len(answer)
        detail_level = "信息充分"
        if char_count < 40:
            detail_level = "信息偏少，需要补充更多细节"
        elif char_count < 100:
            detail_level = "基础信息具备，但可以补充过程和结果"
        evidence_score = self._score_evidence(answer)
        round_hint_map = {
            0: "优先追问背景与目标。",
            1: "优先追问具体动作与判断。",
            2: "优先追问结果、指标与复盘。",
            3: "优先检查可迁移能力与反思深度。",
            4: "优先追问权衡逻辑与风险处理。",
            5: "优先追问迁移能力与后续改进计划。",
        }
        round_hint = round_hint_map.get(followup_round, "优先追问关键事实、结果和可复用经验。")
        return (
            f"分析主题：{question.focus}；回答长度：{char_count} 字；"
            f"细节判断：{detail_level}；证据强度：{evidence_score}；下一步建议：{round_hint}"
        )

    def _score_evidence(self, answer: str) -> str:
        tokens: Iterable[str] = (
            "led", "built", "result", "metric", "team", "risk", "improved", "design",
            "负责", "结果", "数据", "团队", "优化",
        )
        lowered_answer = answer.lower()
        hit_count = sum(1 for token in tokens if token in lowered_answer or token in answer)
        if hit_count >= 5:
            return "高"
        if hit_count >= 2:
            return "中"
        return "低"

    def _build_followup_prompt(
        self,
        *,
        question: QuestionConfig,
        runtime: QuestionRuntimeRecord,
        followup_round: int,
    ) -> str:
        transcript_lines = [f"原始问题：{question.prompt}", f"主回答：{runtime.main_answer or ''}"]
        for idx, prompt_text in enumerate(runtime.followup_prompts, start=1):
            transcript_lines.append(f"第{idx}次追问：{prompt_text}")
            if len(runtime.followup_answers) >= idx:
                transcript_lines.append(f"第{idx}次追问回答：{runtime.followup_answers[idx - 1]}")

        messages = [
            {
                "role": "system",
                "content": (
                    "你是中文访谈员。请基于上下文生成一条自然、具体、简短的下一轮追问。"
                    "输出仅包含追问句本身，不要解释。"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"访谈主题：{question.focus}\n"
                    f"问题类型：{question.type}\n"
                    f"当前是第{followup_round}轮追问\n"
                    f"{chr(10).join(transcript_lines)}\n"
                    "请给出下一条追问。"
                ),
            },
        ]
        print(
            f"[followup][request] project={question.project_name} qid={question.id} "
            f"round={followup_round} main_answer_len={len(runtime.main_answer or '')} "
            f"history_followups={len(runtime.followup_prompts)}",
            flush=True,
        )
        print(f"[followup][request_messages] {messages}", flush=True)
        try:
            result = self._fuli_client.chat(
                model=self._settings.deepseek_model,
                messages=messages,
                temperature=0.7,
                max_tokens=120,
            )
            print(f"[followup][model_raw] {result}", flush=True)
            content = self._extract_model_content(result)
            if content:
                print(f"[followup][model_prompt] {content}", flush=True)
                return content
        except Exception as exc:
            print(f"[followup][model_error] {exc}", flush=True)

        fallback_prompts = {
            1: "请补充这个经历发生时的具体背景、目标以及你承担的关键职责。",
            2: "请继续说明你当时如何做决策、推进执行并处理阻力。",
            3: "请补充结果数据和复盘结论，以及你会怎样优化。",
            4: "请进一步说明你在关键取舍时的判断依据。",
            5: "请最后总结这段经历沉淀出的可迁移能力。",
        }
        fallback = fallback_prompts.get(followup_round, "请进一步补充关键细节和你的判断依据。")
        print(f"[followup][fallback_prompt] {fallback}", flush=True)
        return fallback

    def _extract_model_content(self, result: dict) -> str:
        choices = result.get("choices")
        if not isinstance(choices, list) or not choices:
            return ""
        message = choices[0].get("message", {})
        content = message.get("content", "")
        if isinstance(content, str):
            return content.strip()
        if isinstance(content, list):
            parts: list[str] = []
            for part in content:
                if isinstance(part, dict):
                    text = part.get("text")
                    if isinstance(text, str):
                        parts.append(text)
            return "".join(parts).strip()
        return ""

    def _persist_question_record(self, session: InterviewSession, question: QuestionConfig) -> None:
        save_interview_record(
            session=session,
            questions=self._get_session_questions(session),
        )

    def _load_previous_answers(
        self,
        username: str,
        project_name: str,
        questions: list[QuestionConfig],
    ) -> dict[int, str]:
        payload = load_latest_completed_record(username, project_name)
        if not payload:
            return {}

        question_id_by_order = {q.order: q.id for q in questions}
        previous_answers: dict[int, str] = {}
        rows = payload.get("questions")
        if not isinstance(rows, list):
            return previous_answers
        for row in rows:
            if not isinstance(row, dict):
                continue
            try:
                question_order = int(row.get("question_order", 0))
            except Exception:
                continue
            mapped_question_id = question_id_by_order.get(question_order)
            if mapped_question_id is None:
                continue
            answer_text = str(row.get("answer", "") or "").strip()
            if answer_text:
                previous_answers[mapped_question_id] = answer_text
        return previous_answers

    def _get_session_questions(self, session: InterviewSession) -> list[QuestionConfig]:
        questions = self._session_questions.get(session.session_id)
        if not questions:
            questions = load_questions(session.project_name)
            if not questions:
                raise HTTPException(status_code=500, detail="会话题库已丢失，请重新登录。")
            self._session_questions[session.session_id] = questions
        return questions

    def _invalidate_project_sessions(self, project_name: str) -> None:
        stale_ids = [sid for sid, session in self._sessions.items() if session.project_name == project_name]
        for sid in stale_ids:
            self._sessions.pop(sid, None)
            self._session_questions.pop(sid, None)


interview_engine = InterviewEngine()
