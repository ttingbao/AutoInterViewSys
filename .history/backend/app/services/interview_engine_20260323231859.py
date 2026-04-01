from __future__ import annotations

from typing import Iterable

from fastapi import HTTPException

from backend.app.core.config import get_settings
from backend.app.models.schemas import (
    AnswerResponse,
    CandidateProfile,
    InterviewHistoryEntry,
    InterviewSession,
    InterviewStateResponse,
    LoginRequest,
    LoginResponse,
    QuestionConfig,
    QuestionRuntimeRecord,
)
from backend.app.services.fuli_openai_client import FuliOpenAIClient
from backend.app.services.mysql_store import (
    ensure_demo_project_questions,
    ensure_seed_questions,
    initialize_database,
    list_interview_projects,
    load_questions,
    save_interview_record,
)


class InterviewEngine:
    def __init__(self) -> None:
        self._settings = get_settings()
        initialize_database()
        ensure_seed_questions(self._settings.interview_project_name)
        ensure_demo_project_questions()
        self._sessions: dict[str, InterviewSession] = {}
        self._session_questions: dict[str, list[QuestionConfig]] = {}
        self._fuli_client = FuliOpenAIClient.from_settings()

    def list_projects(self) -> list[str]:
        return list_interview_projects()

    def create_session(self, payload: LoginRequest) -> LoginResponse:
        questions = load_questions(payload.project_name)
        if not questions:
            raise HTTPException(status_code=400, detail="所选访谈项目没有可用题目。")

        opening_question = questions[0]
        session = InterviewSession(
            candidate=CandidateProfile(**payload.model_dump(exclude={"project_name"})),
            project_name=opening_question.project_name,
            current_prompt=opening_question.prompt,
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
        return LoginResponse(
            session_id=session.session_id,
            candidate=session.candidate,
            project_name=session.project_name,
            next_route="/microphone",
        )

    def get_session(self, session_id: str) -> InterviewSession:
        session = self._sessions.get(session_id)
        if session is None:
            raise HTTPException(
                status_code=404,
                detail="未找到访谈会话，请重新登录。",
            )
        return session

    def get_state(self, session_id: str) -> InterviewStateResponse:
        return self._build_state(self.get_session(session_id))

    def answer(self, session_id: str, answer: str) -> AnswerResponse:
        session = self.get_session(session_id)
        questions = self._get_session_questions(session)
        if session.completed:
            return AnswerResponse(
                session=self._build_state(session),
                analysis=None,
                status_message="访谈已经结束。",
            )

        session.history.append(
            InterviewHistoryEntry(
                role="candidate",
                content=answer.strip(),
                kind="answer",
            )
        )

        question = questions[session.current_question_index]
        runtime = session.question_runtime.setdefault(question.id, QuestionRuntimeRecord())
        analysis = None

        if question.type == "direct":
            runtime.main_answer = answer.strip()
            self._persist_question_record(session, question)
            self._advance_to_next_question(session)
            status_message = "已记录你的回答，进入下一题。"
        else:
            if session.active_followup_count == 0:
                runtime.main_answer = answer.strip()
            else:
                runtime.followup_answers.append(answer.strip())

            analysis = self._analyze_answer(question, answer, session.active_followup_count)
            session.history.append(
                InterviewHistoryEntry(
                    role="analyst",
                    content=analysis,
                    kind="analysis",
                )
            )

            if session.active_followup_count < question.followup_count:
                session.active_followup_count += 1
                followup_prompt = self._build_followup_prompt(
                    question=question,
                    answer=answer,
                    followup_round=session.active_followup_count,
                )
                runtime.followup_prompts.append(followup_prompt)
                session.current_prompt = followup_prompt
                session.history.append(
                    InterviewHistoryEntry(
                        role="interviewer",
                        content=followup_prompt,
                        kind="followup",
                    )
                )
                status_message = f"已完成回答分析，开始第 {session.active_followup_count} 轮追问。"
            else:
                self._persist_question_record(session, question)
                self._advance_to_next_question(session)
                status_message = "追问已完成，进入下一题。"

        return AnswerResponse(
            session=self._build_state(session),
            analysis=analysis,
            status_message=status_message,
        )

    def _advance_to_next_question(self, session: InterviewSession) -> None:
        questions = self._get_session_questions(session)
        session.active_followup_count = 0
        session.current_question_index += 1

        if session.current_question_index >= len(questions):
            session.completed = True
            session.current_prompt = "访谈已完成，感谢你的参与。"
            session.history.append(
                InterviewHistoryEntry(
                    role="interviewer",
                    content=session.current_prompt,
                    kind="completion",
                )
            )
            return

        next_question = questions[session.current_question_index]
        session.current_prompt = next_question.prompt
        session.history.append(
            InterviewHistoryEntry(
                role="interviewer",
                content=next_question.prompt,
                kind="question",
            )
        )

    def _build_state(self, session: InterviewSession) -> InterviewStateResponse:
        questions = self._get_session_questions(session)
        question_type = "direct"
        if not session.completed:
            question_type = questions[session.current_question_index].type

        return InterviewStateResponse(
            session_id=session.session_id,
            candidate=session.candidate,
            current_prompt=session.current_prompt,
            current_question_type=question_type,
            current_question_index=min(session.current_question_index + 1, len(questions)),
            total_questions=len(questions),
            active_followup_count=session.active_followup_count,
            completed=session.completed,
            history=session.history,
            project_name=session.project_name,
        )

    def _analyze_answer(self, question: QuestionConfig, answer: str, followup_round: int) -> str:
        clean_answer = answer.strip()
        char_count = len(clean_answer)
        detail_level = "信息充分"

        if char_count < 40:
            detail_level = "信息偏少，需要补充更多细节"
        elif char_count < 100:
            detail_level = "基础信息具备，但可以补充过程和结果"

        evidence_score = self._score_evidence(clean_answer)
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
            f"分析主题：{question.focus}；"
            f"回答长度：{char_count} 字；"
            f"细节判断：{detail_level}；"
            f"证据强度：{evidence_score}；"
            f"下一步建议：{round_hint}"
        )

    def _score_evidence(self, answer: str) -> str:
        tokens: Iterable[str] = (
            "led",
            "built",
            "result",
            "metric",
            "team",
            "risk",
            "improved",
            "design",
            "负责",
            "结果",
            "数据",
            "团队",
            "优化",
        )
        lowered_answer = answer.lower()
        hit_count = sum(1 for token in tokens if token in lowered_answer or token in answer)
        if hit_count >= 5:
            return "高"
        if hit_count >= 2:
            return "中"
        return "低"

    def _build_followup_prompt(self, *, question: QuestionConfig, answer: str, followup_round: int) -> str:
        messages = [
            {
                "role": "system",
                "content": (
                    "你是中文访谈员。请基于原问题与候选人当前回答，"
                    "生成一条自然、具体、简短的追问。"
                    "输出仅包含追问句本身，不要解释。"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"原问题：{question.prompt}\n"
                    f"问题类型：{question.type}\n"
                    f"当前是第{followup_round}轮追问\n"
                    f"候选人回答：{answer.strip()}\n"
                    "请给出下一条追问。"
                ),
            },
        ]
        try:
            result = self._fuli_client.chat(
                model=self._settings.fuli_model,
                messages=messages,
                temperature=0.7,
                max_tokens=120,
            )
            content = (
                result.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
            )
            if content:
                return content
        except Exception:
            pass

        fallback_prompts = {
            1: "请补充这个经历发生时的具体背景、目标以及你承担的关键职责。",
            2: "请继续说明你当时如何做决策、推进执行并处理阻力。",
            3: "请补充结果数据和复盘结论，以及你会怎样优化。",
            4: "请进一步说明你在关键取舍时的判断依据。",
            5: "请最后总结这段经历沉淀出的可迁移能力。",
        }
        return fallback_prompts.get(followup_round, "请进一步补充关键细节和你的判断依据。")

    def _persist_question_record(self, session: InterviewSession, question: QuestionConfig) -> None:
        runtime = session.question_runtime.get(question.id)
        if runtime is None:
            return

        answer_chunks = []
        if runtime.main_answer:
            answer_chunks.append(f"主回答：{runtime.main_answer}")
        for idx, followup_answer in enumerate(runtime.followup_answers, start=1):
            answer_chunks.append(f"第{idx}次追问回答：{followup_answer}")
        combined_answer = "\n".join(answer_chunks).strip()
        if not combined_answer:
            combined_answer = "未提供有效回答"

        save_interview_record(
            session_id=session.session_id,
            candidate=session.candidate,
            project_name=session.project_name,
            question_order=question.order,
            question_type=question.type,
            question_content=question.prompt,
            answer=combined_answer,
            followup_prompts=runtime.followup_prompts,
        )

    def _get_session_questions(self, session: InterviewSession) -> list[QuestionConfig]:
        questions = self._session_questions.get(session.session_id)
        if not questions:
            questions = load_questions(session.project_name)
            if not questions:
                raise HTTPException(status_code=500, detail="会话题库已丢失，请重新登录。")
            self._session_questions[session.session_id] = questions
        return questions


interview_engine = InterviewEngine()
