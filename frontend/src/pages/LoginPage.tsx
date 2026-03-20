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
  eyebrow: "自动访谈流程",
  title: "自动访谈系统",
  lead: "请先完成基础信息登记，系统会在下一步自动检测麦克风状态，然后进入正式访谈流程。",
  name: "姓名",
  major: "专业",
  age: "年级",
  studentId: "学号",
  namePlaceholder: "请输入姓名",
  majorPlaceholder: "例如：软件工程",
  studentIdPlaceholder: "请输入学号",
  loginError: "登录失败，请稍后重试。",
  submitting: "登录中...",
  submit: "登录并继续",
  pages: "页面数量",
  pageValue: "3 个主页面",
  questionModel: "题型配置",
  questionModelValue: "两类题型",
  followups: "追问深度",
  followupsValue: "最多 3 轮",
  direct: "直接题",
  directValue: "回答后立即进入下一题",
  probe: "追问题",
  probeValue: "分析回答后自动生成追问",
  system: "系统链路",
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
