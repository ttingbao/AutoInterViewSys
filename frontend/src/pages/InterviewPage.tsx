import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { getInterviewState, submitAnswer } from "../lib/api";
import { clearSession, getCandidate, getMicReady, getSessionId } from "../lib/session";
import type { InterviewStateResponse } from "../types";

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
  const [statusMessage, setStatusMessage] = useState("Interview in progress");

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
        setStatusMessage(interviewState.completed ? "Interview completed" : "Interview in progress");
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Failed to load interview state.");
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
      setError(submitError instanceof Error ? submitError.message : "Failed to submit answer.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="page">
        <div className="card">
          <div className="card-body">
            <p className="panel-copy">Loading interview state...</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">Interview Core</span>
          <h1 className="headline">Formal Interview</h1>
          <p className="lead">
            Direct questions move on immediately. Probe questions analyze each answer and can ask
            up to three follow-up rounds before moving forward.
          </p>
        </div>
        <div
          className={`status-pill ${state?.completed ? "status-success" : "status-warning"}`}
          data-testid="status-chip"
        >
          {state?.completed ? "Completed" : "In progress"}
        </div>
      </header>

      <section className="grid two-column">
        <div className="stack">
          <div className="card">
            <div className="card-body stack">
              <div className="metric-strip">
                <div className="metric">
                  <p className="metric-label">Question index</p>
                  <p className="metric-value">
                    {state?.current_question_index ?? 0} / {state?.total_questions ?? 0}
                  </p>
                </div>
                <div className="metric">
                  <p className="metric-label">Question type</p>
                  <p className="metric-value">
                    {state?.current_question_type === "probe" ? "Probe" : "Direct"}
                  </p>
                </div>
                <div className="metric">
                  <p className="metric-label">Follow-up rounds</p>
                  <p className="metric-value">{state?.active_followup_count ?? 0} / 3</p>
                </div>
              </div>

              <div className="card">
                <div className="card-body stack">
                  <span className="eyebrow">Current Prompt</span>
                  <p className="panel-copy" data-testid="current-question">
                    {state?.current_prompt}
                  </p>
                </div>
              </div>

              {analysis ? (
                <div className="analysis-box">
                  <span className="history-role">Analysis</span>
                  <p className="analysis-copy">{analysis}</p>
                </div>
              ) : null}

              {error ? <p className="status-pill status-danger">{error}</p> : null}
              <p className="status-pill status-warning">{statusMessage}</p>

              {state?.completed ? (
                <div className="stack" data-testid="interview-complete">
                  <div className="empty-state">
                    The interview flow is finished. You can return to the login page to start a new
                    candidate session.
                  </div>
                  <div className="button-row">
                    <button
                      className="button button-warning"
                      onClick={() => {
                        clearSession();
                        navigate("/");
                      }}
                      type="button"
                    >
                      Return to login
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit}>
                  <div className="field">
                    <label htmlFor="answer">Your answer</label>
                    <textarea
                      id="answer"
                      data-testid="answer-input"
                      value={answer}
                      onChange={(event) => setAnswer(event.target.value)}
                      placeholder="Type the answer for the current prompt"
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
                      {submitting ? "Submitting..." : "Submit answer"}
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
                  <span className="info-label">Name</span>
                  <span className="info-value">{candidate?.name ?? "-"}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Major</span>
                  <span className="info-value">{candidate?.major ?? "-"}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Age</span>
                  <span className="info-value">{candidate?.age ?? "-"}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Student ID</span>
                  <span className="info-value">{candidate?.student_id ?? "-"}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <span className="history-role">Interview History</span>
              <div className="history-list">
                {state?.history.length ? (
                  state.history.map((entry, index) => (
                    <article className="history-item" key={`${entry.timestamp}-${index}`}>
                      <span className="history-role">{entry.role}</span>
                      <p>{entry.content}</p>
                    </article>
                  ))
                ) : (
                  <div className="empty-state">No interview records yet.</div>
                )}
              </div>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}
