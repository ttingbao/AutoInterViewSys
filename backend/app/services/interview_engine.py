from __future__ import annotations

from typing import Iterable

from fastapi import HTTPException

from backend.app.models.schemas import (
    AnswerResponse,
    CandidateProfile,
    InterviewHistoryEntry,
    InterviewSession,
    InterviewStateResponse,
    LoginResponse,
    QuestionConfig,
)


class InterviewEngine:
    def __init__(self) -> None:
        self._questions = self._build_question_bank()
        self._sessions: dict[str, InterviewSession] = {}

    def create_session(self, candidate: CandidateProfile) -> LoginResponse:
        opening_question = self._questions[0]
        session = InterviewSession(
            candidate=candidate,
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
        return LoginResponse(
            session_id=session.session_id,
            candidate=candidate,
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

        question = self._questions[session.current_question_index]
        analysis = None

        if question.type == "direct":
            self._advance_to_next_question(session)
            status_message = "已记录你的回答，进入下一题。"
        else:
            analysis = self._analyze_answer(question, answer, session.active_followup_count)
            session.history.append(
                InterviewHistoryEntry(
                    role="analyst",
                    content=analysis,
                    kind="analysis",
                )
            )

            if session.active_followup_count < 3:
                session.active_followup_count += 1
                followup_prompt = self._build_followup_prompt(
                    answer=answer,
                    followup_round=session.active_followup_count,
                )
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
                self._advance_to_next_question(session)
                status_message = "三轮追问已完成，进入下一题。"

        return AnswerResponse(
            session=self._build_state(session),
            analysis=analysis,
            status_message=status_message,
        )

    def _advance_to_next_question(self, session: InterviewSession) -> None:
        session.active_followup_count = 0
        session.current_question_index += 1

        if session.current_question_index >= len(self._questions):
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

        next_question = self._questions[session.current_question_index]
        session.current_prompt = next_question.prompt
        session.history.append(
            InterviewHistoryEntry(
                role="interviewer",
                content=next_question.prompt,
                kind="question",
            )
        )

    def _build_state(self, session: InterviewSession) -> InterviewStateResponse:
        question_type = "direct"
        if not session.completed:
            question_type = self._questions[session.current_question_index].type

        return InterviewStateResponse(
            session_id=session.session_id,
            candidate=session.candidate,
            current_prompt=session.current_prompt,
            current_question_type=question_type,
            current_question_index=min(session.current_question_index + 1, len(self._questions)),
            total_questions=len(self._questions),
            active_followup_count=session.active_followup_count,
            completed=session.completed,
            history=session.history,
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
        round_hint = [
            "优先追问背景与目标。",
            "优先追问具体动作与判断。",
            "优先追问结果、指标与复盘。",
            "优先检查可迁移能力与反思深度。",
        ][followup_round]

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

    def _build_followup_prompt(self, answer: str, followup_round: int) -> str:
        answer_preview = answer.strip().replace("\n", " ")
        if len(answer_preview) > 48:
            answer_preview = f"{answer_preview[:48]}..."

        prompts = {
            1: (
                f'你刚才提到“{answer_preview}”。'
                "请拆开说明当时的背景、目标以及你真正负责的部分。"
            ),
            2: "请再深入一步，说说你当时是如何排定优先级、协调资源并处理阻力的？",
            3: "最后请补充结果和复盘：产出了什么，有哪些指标，如果重来一次你会怎么优化？",
        }
        return prompts[followup_round]

    def _build_question_bank(self) -> list[QuestionConfig]:
        return [
            QuestionConfig(
                id="intro",
                type="direct",
                prompt="请先做一个简短的自我介绍，并说明你为什么选择当前专业。",
                focus="表达结构与专业动机",
            ),
            QuestionConfig(
                id="project",
                type="probe",
                prompt="请介绍一个你亲自参与并最有代表性的项目，说明项目背景、你的角色以及最终结果。",
                focus="项目负责度、执行深度与结果意识",
            ),
            QuestionConfig(
                id="strength",
                type="direct",
                prompt="如果让你总结一个最能代表你的优势，你会选择什么？为什么？",
                focus="优势表达与匹配度",
            ),
            QuestionConfig(
                id="pressure",
                type="probe",
                prompt="请回忆一次你在高压或不确定环境下解决问题的经历，你当时是如何判断和推进的？",
                focus="压力处理、判断能力与复盘深度",
            ),
        ]


interview_engine = InterviewEngine()
