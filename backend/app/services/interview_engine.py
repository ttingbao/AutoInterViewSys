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
                detail="\u672a\u627e\u5230\u8bbf\u8c08\u4f1a\u8bdd\uff0c\u8bf7\u91cd\u65b0\u767b\u5f55\u3002",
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
                status_message="\u8bbf\u8c08\u5df2\u7ecf\u7ed3\u675f\u3002",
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
            status_message = "\u5df2\u8bb0\u5f55\u4f60\u7684\u56de\u7b54\uff0c\u8fdb\u5165\u4e0b\u4e00\u9898\u3002"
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
                status_message = (
                    f"\u5df2\u5b8c\u6210\u56de\u7b54\u5206\u6790\uff0c\u5f00\u59cb\u7b2c {session.active_followup_count} "
                    "\u8f6e\u8ffd\u95ee\u3002"
                )
            else:
                self._advance_to_next_question(session)
                status_message = "\u4e09\u8f6e\u8ffd\u95ee\u5df2\u5b8c\u6210\uff0c\u8fdb\u5165\u4e0b\u4e00\u9898\u3002"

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
            session.current_prompt = "\u8bbf\u8c08\u5df2\u5b8c\u6210\uff0c\u611f\u8c22\u4f60\u7684\u53c2\u4e0e\u3002"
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
        detail_level = "\u4fe1\u606f\u5145\u5206"

        if char_count < 40:
            detail_level = "\u4fe1\u606f\u504f\u5c11\uff0c\u9700\u8981\u8865\u5145\u66f4\u591a\u7ec6\u8282"
        elif char_count < 100:
            detail_level = "\u57fa\u7840\u4fe1\u606f\u5177\u5907\uff0c\u4f46\u53ef\u4ee5\u8865\u5145\u8fc7\u7a0b\u548c\u7ed3\u679c"

        evidence_score = self._score_evidence(clean_answer)
        round_hint = [
            "\u4f18\u5148\u8ffd\u95ee\u80cc\u666f\u4e0e\u76ee\u6807\u3002",
            "\u4f18\u5148\u8ffd\u95ee\u5177\u4f53\u52a8\u4f5c\u4e0e\u5224\u65ad\u3002",
            "\u4f18\u5148\u8ffd\u95ee\u7ed3\u679c\u3001\u6307\u6807\u4e0e\u590d\u76d8\u3002",
            "\u4f18\u5148\u68c0\u67e5\u53ef\u8fc1\u79fb\u80fd\u529b\u4e0e\u53cd\u601d\u6df1\u5ea6\u3002",
        ][followup_round]

        return (
            f"\u5206\u6790\u4e3b\u9898\uff1a{question.focus}\uff1b"
            f"\u56de\u7b54\u957f\u5ea6\uff1a{char_count} \u5b57\uff1b"
            f"\u7ec6\u8282\u5224\u65ad\uff1a{detail_level}\uff1b"
            f"\u8bc1\u636e\u5f3a\u5ea6\uff1a{evidence_score}\uff1b"
            f"\u4e0b\u4e00\u6b65\u5efa\u8bae\uff1a{round_hint}"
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
            "\u8d1f\u8d23",
            "\u7ed3\u679c",
            "\u6570\u636e",
            "\u56e2\u961f",
            "\u4f18\u5316",
        )
        lowered_answer = answer.lower()
        hit_count = sum(1 for token in tokens if token in lowered_answer or token in answer)
        if hit_count >= 5:
            return "\u9ad8"
        if hit_count >= 2:
            return "\u4e2d"
        return "\u4f4e"

    def _build_followup_prompt(self, answer: str, followup_round: int) -> str:
        answer_preview = answer.strip().replace("\n", " ")
        if len(answer_preview) > 48:
            answer_preview = f"{answer_preview[:48]}..."

        prompts = {
            1: (
                f'\u4f60\u521a\u624d\u63d0\u5230\u201c{answer_preview}\u201d\u3002'
                "\u8bf7\u62c6\u5f00\u8bf4\u660e\u5f53\u65f6\u7684\u80cc\u666f\u3001\u76ee\u6807\u4ee5\u53ca\u4f60\u771f\u6b63\u8d1f\u8d23\u7684\u90e8\u5206\u3002"
            ),
            2: "\u8bf7\u518d\u6df1\u5165\u4e00\u6b65\uff0c\u8bf4\u8bf4\u4f60\u5f53\u65f6\u662f\u5982\u4f55\u6392\u5b9a\u4f18\u5148\u7ea7\u3001\u534f\u8c03\u8d44\u6e90\u5e76\u5904\u7406\u963b\u529b\u7684\uff1f",
            3: "\u6700\u540e\u8bf7\u8865\u5145\u7ed3\u679c\u548c\u590d\u76d8\uff1a\u4ea7\u51fa\u4e86\u4ec0\u4e48\uff0c\u6709\u54ea\u4e9b\u6307\u6807\uff0c\u5982\u679c\u91cd\u6765\u4e00\u6b21\u4f60\u4f1a\u600e\u4e48\u4f18\u5316\uff1f",
        }
        return prompts[followup_round]

    def _build_question_bank(self) -> list[QuestionConfig]:
        return [
            QuestionConfig(
                id="intro",
                type="direct",
                prompt="\u8bf7\u5148\u505a\u4e00\u4e2a\u7b80\u77ed\u7684\u81ea\u6211\u4ecb\u7ecd\uff0c\u5e76\u8bf4\u660e\u4f60\u4e3a\u4ec0\u4e48\u9009\u62e9\u5f53\u524d\u4e13\u4e1a\u3002",
                focus="\u8868\u8fbe\u7ed3\u6784\u4e0e\u4e13\u4e1a\u52a8\u673a",
            ),
            QuestionConfig(
                id="project",
                type="probe",
                prompt="\u8bf7\u4ecb\u7ecd\u4e00\u4e2a\u4f60\u4eb2\u81ea\u53c2\u4e0e\u5e76\u6700\u6709\u4ee3\u8868\u6027\u7684\u9879\u76ee\uff0c\u8bf4\u660e\u9879\u76ee\u80cc\u666f\u3001\u4f60\u7684\u89d2\u8272\u4ee5\u53ca\u6700\u7ec8\u7ed3\u679c\u3002",
                focus="\u9879\u76ee\u8d1f\u8d23\u5ea6\u3001\u6267\u884c\u6df1\u5ea6\u4e0e\u7ed3\u679c\u610f\u8bc6",
            ),
            QuestionConfig(
                id="strength",
                type="direct",
                prompt="\u5982\u679c\u8ba9\u4f60\u603b\u7ed3\u4e00\u4e2a\u6700\u80fd\u4ee3\u8868\u4f60\u7684\u4f18\u52bf\uff0c\u4f60\u4f1a\u9009\u62e9\u4ec0\u4e48\uff1f\u4e3a\u4ec0\u4e48\uff1f",
                focus="\u4f18\u52bf\u8868\u8fbe\u4e0e\u5339\u914d\u5ea6",
            ),
            QuestionConfig(
                id="pressure",
                type="probe",
                prompt="\u8bf7\u56de\u5fc6\u4e00\u6b21\u4f60\u5728\u9ad8\u538b\u6216\u4e0d\u786e\u5b9a\u73af\u5883\u4e0b\u89e3\u51b3\u95ee\u9898\u7684\u7ecf\u5386\uff0c\u4f60\u5f53\u65f6\u662f\u5982\u4f55\u5224\u65ad\u548c\u63a8\u8fdb\u7684\uff1f",
                focus="\u538b\u529b\u5904\u7406\u3001\u5224\u65ad\u80fd\u529b\u4e0e\u590d\u76d8\u6df1\u5ea6",
            ),
        ]


interview_engine = InterviewEngine()
