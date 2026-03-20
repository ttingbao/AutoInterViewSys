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
            raise HTTPException(status_code=404, detail="Interview session not found. Please sign in again.")
        return session

    def get_state(self, session_id: str) -> InterviewStateResponse:
        return self._build_state(self.get_session(session_id))

    def answer(self, session_id: str, answer: str) -> AnswerResponse:
        session = self.get_session(session_id)
        if session.completed:
            return AnswerResponse(
                session=self._build_state(session),
                analysis=None,
                status_message="The interview is already complete.",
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
            status_message = "Answer recorded. Moving to the next question."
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
                status_message = f"Answer analyzed. Follow-up round {session.active_followup_count} started."
            else:
                self._advance_to_next_question(session)
                status_message = "Three follow-up rounds completed. Moving to the next question."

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
            session.current_prompt = "Interview completed. Thank you for participating."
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
        detail_level = "high detail"

        if char_count < 40:
            detail_level = "low detail, more specifics required"
        elif char_count < 100:
            detail_level = "baseline detail, could add process and result depth"

        evidence_score = self._score_evidence(clean_answer)
        round_hint = [
            "Focus on background and goals.",
            "Focus on personal actions and decisions.",
            "Focus on outcomes, metrics, and retrospective learning.",
            "Focus on transferability and reflection depth.",
        ][followup_round]

        return (
            f"Focus area: {question.focus}; "
            f"answer length: {char_count} chars; "
            f"detail level: {detail_level}; "
            f"evidence score: {evidence_score}; "
            f"next follow-up hint: {round_hint}"
        )

    def _score_evidence(self, answer: str) -> str:
        tokens: Iterable[str] = ("led", "built", "result", "metric", "team", "risk", "improved", "design")
        lowered_answer = answer.lower()
        hit_count = sum(1 for token in tokens if token in lowered_answer)
        if hit_count >= 5:
            return "high"
        if hit_count >= 2:
            return "medium"
        return "low"

    def _build_followup_prompt(self, answer: str, followup_round: int) -> str:
        answer_preview = answer.strip().replace("\n", " ")
        if len(answer_preview) > 48:
            answer_preview = f"{answer_preview[:48]}..."

        prompts = {
            1: f'You mentioned "{answer_preview}". Break down the context, the goal, and the part you personally owned.',
            2: "Go one level deeper into execution. How did you set priorities, coordinate resources, and handle resistance? Share one key decision point.",
            3: "Close with outcomes and reflection. What changed, what metrics mattered, and what would you improve if you ran the same situation again?",
        }
        return prompts[followup_round]

    def _build_question_bank(self) -> list[QuestionConfig]:
        return [
            QuestionConfig(
                id="intro",
                type="direct",
                prompt="Start with a short self-introduction and explain why you chose your current major.",
                focus="communication structure and motivation",
            ),
            QuestionConfig(
                id="project",
                type="probe",
                prompt="Describe one project you personally contributed to in a meaningful way. Cover the background, your role, and the final outcome.",
                focus="ownership, execution depth, result orientation",
            ),
            QuestionConfig(
                id="strength",
                type="direct",
                prompt="What is the one strength that best represents you, and why?",
                focus="strength articulation and fit",
            ),
            QuestionConfig(
                id="pressure",
                type="probe",
                prompt="Recall a time when you solved a problem under pressure or uncertainty. How did you judge the situation and move it forward?",
                focus="pressure handling, judgment, and reflection",
            ),
        ]


interview_engine = InterviewEngine()
