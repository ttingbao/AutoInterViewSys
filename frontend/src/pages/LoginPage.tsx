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

const copy = {
  eyebrow: "\u81ea\u52a8\u8bbf\u8c08\u6d41\u7a0b",
  title: "\u81ea\u52a8\u8bbf\u8c08\u7cfb\u7edf",
  lead:
    "\u8bf7\u5148\u5b8c\u6210\u57fa\u7840\u4fe1\u606f\u767b\u8bb0\uff0c\u7cfb\u7edf\u4f1a\u5728\u4e0b\u4e00\u6b65\u81ea\u52a8\u68c0\u6d4b\u9ea6\u514b\u98ce\u72b6\u6001\uff0c\u7136\u540e\u8fdb\u5165\u6b63\u5f0f\u8bbf\u8c08\u6d41\u7a0b\u3002",
  name: "\u59d3\u540d",
  major: "\u4e13\u4e1a",
  age: "\u5e74\u7eaa",
  studentId: "\u5b66\u53f7",
  namePlaceholder: "\u8bf7\u8f93\u5165\u59d3\u540d",
  majorPlaceholder: "\u4f8b\u5982\uff1a\u8f6f\u4ef6\u5de5\u7a0b",
  studentIdPlaceholder: "\u8bf7\u8f93\u5165\u5b66\u53f7",
  loginError: "\u767b\u5f55\u5931\u8d25\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5\u3002",
  submitting: "\u767b\u5f55\u4e2d...",
  submit: "\u767b\u5f55\u5e76\u7ee7\u7eed",
  pages: "\u9875\u9762\u6570\u91cf",
  pageValue: "3 \u4e2a\u4e3b\u9875\u9762",
  questionModel: "\u9898\u578b\u914d\u7f6e",
  questionModelValue: "\u4e24\u7c7b\u9898\u578b",
  followups: "\u8ffd\u95ee\u6df1\u5ea6",
  followupsValue: "\u6700\u591a 3 \u8f6e",
  direct: "\u76f4\u63a5\u9898",
  directValue: "\u56de\u7b54\u540e\u7acb\u5373\u8fdb\u5165\u4e0b\u4e00\u9898",
  probe: "\u8ffd\u95ee\u9898",
  probeValue: "\u5206\u6790\u56de\u7b54\u540e\u81ea\u52a8\u751f\u6210\u8ffd\u95ee",
  system: "\u7cfb\u7edf\u94fe\u8def",
  systemValue: "FastAPI + Playwright + MCP",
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
      setError(submitError instanceof Error ? submitError.message : copy.loginError);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{copy.eyebrow}</span>
          <h1 className="headline">{copy.title}</h1>
          <p className="lead">{copy.lead}</p>
        </div>
      </header>

      <section className="grid two-column">
        <div className="card">
          <div className="card-body">
            <form onSubmit={handleSubmit}>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="name">{copy.name}</label>
                  <input
                    id="name"
                    data-testid="input-name"
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    placeholder={copy.namePlaceholder}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="major">{copy.major}</label>
                  <input
                    id="major"
                    data-testid="input-major"
                    value={form.major}
                    onChange={(event) => setForm({ ...form, major: event.target.value })}
                    placeholder={copy.majorPlaceholder}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="age">{copy.age}</label>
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
                  <label htmlFor="studentId">{copy.studentId}</label>
                  <input
                    id="studentId"
                    data-testid="input-student-id"
                    value={form.student_id}
                    onChange={(event) => setForm({ ...form, student_id: event.target.value })}
                    placeholder={copy.studentIdPlaceholder}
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
                  {submitting ? copy.submitting : copy.submit}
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
                  <p className="metric-label">{copy.pages}</p>
                  <p className="metric-value">{copy.pageValue}</p>
                </div>
                <div className="metric">
                  <p className="metric-label">{copy.questionModel}</p>
                  <p className="metric-value">{copy.questionModelValue}</p>
                </div>
                <div className="metric">
                  <p className="metric-label">{copy.followups}</p>
                  <p className="metric-value">{copy.followupsValue}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-body">
              <div className="info-list">
                <div className="info-item">
                  <span className="info-label">{copy.direct}</span>
                  <span className="info-value">{copy.directValue}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.probe}</span>
                  <span className="info-value">{copy.probeValue}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.system}</span>
                  <span className="info-value">{copy.systemValue}</span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}
