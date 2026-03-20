import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { getInterviewState, submitAnswer } from "../lib/api";
import { clearSession, getCandidate, getMicReady, getSessionId } from "../lib/session";
import type { InterviewStateResponse } from "../types";

const copy = {
  statusRunning: "\u8bbf\u8c08\u8fdb\u884c\u4e2d",
  statusDone: "\u8bbf\u8c08\u5df2\u5b8c\u6210",
  loadError: "\u52a0\u8f7d\u8bbf\u8c08\u72b6\u6001\u5931\u8d25\u3002",
  submitError: "\u63d0\u4ea4\u56de\u7b54\u5931\u8d25\u3002",
  loading: "\u6b63\u5728\u52a0\u8f7d\u8bbf\u8c08\u72b6\u6001...",
  eyebrow: "\u8bbf\u8c08\u6838\u5fc3\u6d41\u7a0b",
  title: "\u6b63\u5f0f\u8bbf\u8c08",
  lead:
    "\u76f4\u63a5\u9898\u56de\u7b54\u540e\u4f1a\u7acb\u5373\u8fdb\u5165\u4e0b\u4e00\u9898\uff1b\u8ffd\u95ee\u9898\u4f1a\u5148\u5206\u6790\u4f60\u7684\u56de\u7b54\uff0c\u518d\u6700\u591a\u8fde\u7eed\u8ffd\u95ee 3 \u6b21\u3002",
  completed: "\u5df2\u5b8c\u6210",
  inProgress: "\u8fdb\u884c\u4e2d",
  questionIndex: "\u5f53\u524d\u9898\u53f7",
  questionType: "\u9898\u578b",
  followups: "\u8ffd\u95ee\u8f6e\u6b21",
  probe: "\u8ffd\u95ee\u9898",
  direct: "\u76f4\u63a5\u9898",
  currentPrompt: "\u5f53\u524d\u95ee\u9898",
  analysis: "\u5206\u6790\u7ed3\u679c",
  completionNote:
    "\u8bbf\u8c08\u5df2\u7ecf\u7ed3\u675f\uff0c\u4f60\u53ef\u4ee5\u8fd4\u56de\u767b\u5f55\u9875\u91cd\u65b0\u5f00\u59cb\u65b0\u7684\u5019\u9009\u4eba\u6d41\u7a0b\u3002",
  returnLogin: "\u8fd4\u56de\u767b\u5f55\u9875",
  answer: "\u4f60\u7684\u56de\u7b54",
  answerPlaceholder: "\u8bf7\u8f93\u5165\u5f53\u524d\u95ee\u9898\u7684\u56de\u7b54\u5185\u5bb9",
  submitting: "\u63d0\u4ea4\u4e2d...",
  submit: "\u63d0\u4ea4\u56de\u7b54",
  name: "\u59d3\u540d",
  major: "\u4e13\u4e1a",
  age: "\u5e74\u7eaa",
  studentId: "\u5b66\u53f7",
  history: "\u8bbf\u8c08\u8bb0\u5f55",
  emptyHistory: "\u6682\u65e0\u8bbf\u8c08\u8bb0\u5f55\u3002",
};

export function InterviewPage() {
  const navigate = useNavigate();
  const sessionId = getSessionId();
  const candidate = getCandidate();
  const [state, setState] = useState<InterviewStateResponse | null>(null);
  const [answer, setAnswer] = useState("");
  const [analysis, setAnalysis] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState(copy.statusRunning);

  useEffect(() => {
    const activeSessionId = sessionId;
    if (!activeSessionId) {
      navigate("/");
      return;
    }
    if (!getMicReady()) {
      navigate("/microphone");
      return;
    }

    async function loadState(currentSessionId: string) {
      try {
        const interviewState = await getInterviewState(currentSessionId);
        setState(interviewState);
        setStatusMessage(interviewState.completed ? copy.statusDone : copy.statusRunning);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : copy.loadError);
      } finally {
        setLoading(false);
      }
    }

    loadState(activeSessionId);
  }, [navigate, sessionId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || !answer.trim()) {
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const result = await submitAnswer(sessionId, answer.trim());
      setState(result.session);
      setStatusMessage(result.status_message);
      setAnalysis(result.analysis ?? "");
      setAnswer("");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : copy.submitError);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="page">
        <div className="card">
          <div className="card-body">
            <p className="panel-copy">{copy.loading}</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{copy.eyebrow}</span>
          <h1 className="headline">{copy.title}</h1>
          <p className="lead">{copy.lead}</p>
        </div>
        <div
          className={`status-pill ${state?.completed ? "status-success" : "status-warning"}`}
          data-testid="status-chip"
        >
          {state?.completed ? copy.completed : copy.inProgress}
        </div>
      </header>

      <section className="grid two-column">
        <div className="stack">
          <div className="card">
            <div className="card-body stack">
              <div className="metric-strip">
                <div className="metric">
                  <p className="metric-label">{copy.questionIndex}</p>
                  <p className="metric-value">
                    {state?.current_question_index ?? 0} / {state?.total_questions ?? 0}
                  </p>
                </div>
                <div className="metric">
                  <p className="metric-label">{copy.questionType}</p>
                  <p className="metric-value">
                    {state?.current_question_type === "probe" ? copy.probe : copy.direct}
                  </p>
                </div>
                <div className="metric">
                  <p className="metric-label">{copy.followups}</p>
                  <p className="metric-value">{state?.active_followup_count ?? 0} / 3</p>
                </div>
              </div>

              <div className="card">
                <div className="card-body stack">
                  <span className="eyebrow">{copy.currentPrompt}</span>
                  <p className="panel-copy" data-testid="current-question">
                    {state?.current_prompt}
                  </p>
                </div>
              </div>

              {analysis ? (
                <div className="analysis-box">
                  <span className="history-role">{copy.analysis}</span>
                  <p className="analysis-copy">{analysis}</p>
                </div>
              ) : null}

              {error ? <p className="status-pill status-danger">{error}</p> : null}
              <p className="status-pill status-warning">{statusMessage}</p>

              {state?.completed ? (
                <div className="stack" data-testid="interview-complete">
                  <div className="empty-state">{copy.completionNote}</div>
                  <div className="button-row">
                    <button
                      className="button button-warning"
                      onClick={() => {
                        clearSession();
                        navigate("/");
                      }}
                      type="button"
                    >
                      {copy.returnLogin}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit}>
                  <div className="field">
                    <label htmlFor="answer">{copy.answer}</label>
                    <textarea
                      id="answer"
                      data-testid="answer-input"
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      placeholder={copy.answerPlaceholder}
                      required
                    />
                  </div>

                  <div className="button-row">
                    <button
                      className="button button-primary"
                      data-testid="submit-answer"
                      disabled={submitting}
                      type="submit"
                    >
                      {submitting ? copy.submitting : copy.submit}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>

        <aside className="stack">
          <div className="card">
            <div className="card-body">
              <div className="info-list">
                <div className="info-item">
                  <span className="info-label">{copy.name}</span>
                  <span className="info-value">{candidate?.name ?? "-"}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.major}</span>
                  <span className="info-value">{candidate?.major ?? "-"}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.age}</span>
                  <span className="info-value">{candidate?.age ?? "-"}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.studentId}</span>
                  <span className="info-value">{candidate?.student_id ?? "-"}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <span className="history-role">{copy.history}</span>
              <div className="history-list">
                {state?.history.length ? (
                  state.history.map((entry, index) => (
                    <article className="history-item" key={`${entry.timestamp}-${index}`}>
                      <span className="history-role">{entry.role}</span>
                      <p>{entry.content}</p>
                    </article>
                  ))
                ) : (
                  <div className="empty-state">{copy.emptyHistory}</div>
                )}
              </div>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}
