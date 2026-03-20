import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { login } from "../lib/api";
import { saveSession, setMicReady } from "../lib/session";
import type { CandidateProfile } from "../types";

const initialForm: CandidateProfile = {
  name: "",
  major: "",
  age: 20,
  student_id: "",
};

export function LoginPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState<CandidateProfile>(initialForm);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      const result = await login(form);
      saveSession(result.session_id, result.candidate);
      setMicReady(false);
      navigate(result.next_route);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Login failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">AI Interview Flow</span>
          <h1 className="headline">Auto Interview System</h1>
          <p className="lead">
            Fill in the basic profile first. The next step will automatically verify microphone
            availability before opening the main interview flow.
          </p>
        </div>
      </header>

      <section className="grid two-column">
        <div className="card">
          <div className="card-body">
            <form onSubmit={handleSubmit}>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="name">Name</label>
                  <input
                    id="name"
                    data-testid="input-name"
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    placeholder="Enter your name"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="major">Major</label>
                  <input
                    id="major"
                    data-testid="input-major"
                    value={form.major}
                    onChange={(event) => setForm({ ...form, major: event.target.value })}
                    placeholder="Example: Software Engineering"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="age">Age</label>
                  <input
                    id="age"
                    data-testid="input-age"
                    type="number"
                    min={16}
                    max={80}
                    value={form.age}
                    onChange={(event) => setForm({ ...form, age: Number(event.target.value) })}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="studentId">Student ID</label>
                  <input
                    id="studentId"
                    data-testid="input-student-id"
                    value={form.student_id}
                    onChange={(event) => setForm({ ...form, student_id: event.target.value })}
                    placeholder="Enter student ID"
                    required
                  />
                </div>
              </div>

              {error ? <p className="status-pill status-danger">{error}</p> : null}

              <div className="button-row">
                <button
                  className="button button-primary"
                  data-testid="login-submit"
                  disabled={submitting}
                  type="submit"
                >
                  {submitting ? "Signing in..." : "Sign in and continue"}
                </button>
              </div>
            </form>
          </div>
        </div>

        <aside className="stack">
          <div className="card">
            <div className="card-body">
              <div className="metric-strip">
                <div className="metric">
                  <p className="metric-label">Pages</p>
                  <p className="metric-value">3 main views</p>
                </div>
                <div className="metric">
                  <p className="metric-label">Question model</p>
                  <p className="metric-value">2 question types</p>
                </div>
                <div className="metric">
                  <p className="metric-label">Follow-up depth</p>
                  <p className="metric-value">Up to 3 rounds</p>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="info-list">
                <div className="info-item">
                  <span className="info-label">Direct questions</span>
                  <span className="info-value">Move forward immediately after an answer</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Probe questions</span>
                  <span className="info-value">Analyze the answer before asking follow-ups</span>
                </div>
                <div className="info-item">
                  <span className="info-label">System pipeline</span>
                  <span className="info-value">FastAPI + Playwright + MCP</span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}
