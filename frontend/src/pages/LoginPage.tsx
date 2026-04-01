import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";

import { getInterviewProjects, login, register } from "../lib/api";
import { saveSession, setMicReady } from "../lib/session";
import type { CandidateProfile, InterviewProjectOption } from "../types";

type AuthMode = "login" | "register";

const initialProfile: CandidateProfile = {
  username: "",
  name: "",
  major: "",
  age: 20,
  student_id: "",
  gender: "other",
  education_level: "undergraduate",
};

const copy = {
  eyebrow: "自动访谈流程",
  title: "自动访谈系统",
  loginTab: "用户登录",
  registerTab: "用户注册",
  username: "用户名",
  usernameRule: "用户名至少 3 位，建议使用字母/数字/下划线（例如 chenst_01）。",
  password: "密码",
  name: "姓名",
  major: "专业",
  age: "年级",
  studentId: "学号",
  projectName: "访谈项目",
  projectPlaceholder: "请选择访谈项目",
  gender: "性别",
  education: "学历层次",
  educationUndergraduate: "本科生",
  educationGraduate: "研究生",
  genderMale: "男",
  genderFemale: "女",
  genderOther: "其他",
  usernamePlaceholder: "请输入用户名（如 zhangsan）",
  namePlaceholder: "请输入姓名",
  majorPlaceholder: "例如：软件工程",
  studentIdPlaceholder: "请输入学号",
  passwordPlaceholder: "请输入密码",
  loginError: "登录失败，请稍后重试。",
  registerError: "注册失败，请稍后重试。",
  loginSubmitting: "登录中...",
  registerSubmitting: "注册中...",
  loginSubmit: "登录并继续",
  registerSubmit: "注册",
  registerSuccess: "注册成功，请切换到登录。",
  admin: "进入题库管理",
};

function friendlyErrorMessage(raw: string, fallback: string): string {
  try {
    const parsed = JSON.parse(raw) as { detail?: unknown };
    if (typeof parsed.detail === "string") {
      if (parsed.detail.includes("用户名已存在")) return "用户名已存在，请更换一个用户名。";
      if (parsed.detail.includes("用户名或密码错误")) return "用户名或密码错误。";
      return parsed.detail;
    }
    if (Array.isArray(parsed.detail)) {
      const usernameMin = parsed.detail.find(
        (item) =>
          typeof item === "object" &&
          item !== null &&
          "loc" in item &&
          JSON.stringify(item).includes("username") &&
          JSON.stringify(item).includes("at least 3 characters"),
      );
      if (usernameMin) return "用户名长度至少为 3 位。";
    }
  } catch {
    // ignore parse error
  }
  return raw || fallback;
}

export function LoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>("login");
  const [profile, setProfile] = useState<CandidateProfile>(initialProfile);
  const [password, setPassword] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projects, setProjects] = useState<InterviewProjectOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    getInterviewProjects()
      .then((result) => {
        setProjects(result);
        if (result.length > 0) {
          setProjectName(result[0].project_name);
        }
      })
      .catch(() => {
        setError(copy.loginError);
      });
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projectName) {
      setError(copy.projectPlaceholder);
      return;
    }
    setSubmitting(true);
    setError("");
    setStatus("");
    try {
      const result = await login({
        username: profile.username,
        password,
        project_name: projectName,
      });
      saveSession(result.session_id, result.candidate);
      setMicReady(false);
      navigate(result.next_route);
    } catch (submitError) {
      const raw = submitError instanceof Error ? submitError.message : "";
      setError(friendlyErrorMessage(raw, copy.loginError));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setStatus("");
    try {
      const result = await register({
        ...profile,
        password,
      });
      setStatus(result.message || copy.registerSuccess);
      setMode("login");
      setPassword("");
    } catch (submitError) {
      const raw = submitError instanceof Error ? submitError.message : "";
      setError(friendlyErrorMessage(raw, copy.registerError));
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
        </div>
        <Link className="button button-secondary" to="/admin/questions">
          {copy.admin}
        </Link>
      </header>

      <section className="grid">
        <div className="card">
          <div className="card-body">
            <div className="button-row" style={{ marginBottom: "1rem" }}>
              <button className="button button-secondary" type="button" onClick={() => setMode("login")}>
                {copy.loginTab}
              </button>
              <button className="button button-secondary" type="button" onClick={() => setMode("register")}>
                {copy.registerTab}
              </button>
            </div>

            {mode === "login" ? (
              <form onSubmit={handleLogin}>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="username">{copy.username}</label>
                    <input
                      id="username"
                      data-testid="input-username"
                      value={profile.username}
                      onChange={(event) => setProfile({ ...profile, username: event.target.value })}
                      placeholder={copy.usernamePlaceholder}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="password">{copy.password}</label>
                    <input
                      id="password"
                      data-testid="input-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder={copy.passwordPlaceholder}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="projectName">{copy.projectName}</label>
                    <select
                      id="projectName"
                      data-testid="input-project-name"
                      value={projectName}
                      onChange={(event) => setProjectName(event.target.value)}
                      required
                    >
                      {projects.length === 0 ? <option value="">{copy.projectPlaceholder}</option> : null}
                      {projects.map((project) => (
                        <option key={project.project_name} value={project.project_name}>
                          {project.project_name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {error ? <p className="status-pill status-danger">{error}</p> : null}
                {status ? <p className="status-pill status-success">{status}</p> : null}

                <div className="button-row">
                  <button className="button button-primary" data-testid="login-submit" disabled={submitting} type="submit">
                    {submitting ? copy.loginSubmitting : copy.loginSubmit}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister}>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="register-username">{copy.username}</label>
                    <input
                      id="register-username"
                      value={profile.username}
                      onChange={(event) => setProfile({ ...profile, username: event.target.value })}
                      placeholder={copy.usernamePlaceholder}
                      required
                    />
                    <p className="metric-label" style={{ marginTop: "0.4rem" }}>
                      {copy.usernameRule}
                    </p>
                  </div>
                  <div className="field">
                    <label htmlFor="register-password">{copy.password}</label>
                    <input
                      id="register-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder={copy.passwordPlaceholder}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="name">{copy.name}</label>
                    <input
                      id="name"
                      value={profile.name}
                      onChange={(event) => setProfile({ ...profile, name: event.target.value })}
                      placeholder={copy.namePlaceholder}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="major">{copy.major}</label>
                    <input
                      id="major"
                      value={profile.major}
                      onChange={(event) => setProfile({ ...profile, major: event.target.value })}
                      placeholder={copy.majorPlaceholder}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="age">{copy.age}</label>
                    <input
                      id="age"
                      type="number"
                      min={16}
                      max={80}
                      value={profile.age}
                      onChange={(event) => setProfile({ ...profile, age: Number(event.target.value) })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="studentId">{copy.studentId}</label>
                    <input
                      id="studentId"
                      value={profile.student_id}
                      onChange={(event) => setProfile({ ...profile, student_id: event.target.value })}
                      placeholder={copy.studentIdPlaceholder}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="gender">{copy.gender}</label>
                    <select
                      id="gender"
                      value={profile.gender}
                      onChange={(event) =>
                        setProfile({
                          ...profile,
                          gender: event.target.value as CandidateProfile["gender"],
                        })
                      }
                      required
                    >
                      <option value="male">{copy.genderMale}</option>
                      <option value="female">{copy.genderFemale}</option>
                      <option value="other">{copy.genderOther}</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="education-level">{copy.education}</label>
                    <select
                      id="education-level"
                      value={profile.education_level}
                      onChange={(event) =>
                        setProfile({
                          ...profile,
                          education_level: event.target.value as CandidateProfile["education_level"],
                        })
                      }
                      required
                    >
                      <option value="undergraduate">{copy.educationUndergraduate}</option>
                      <option value="graduate">{copy.educationGraduate}</option>
                    </select>
                  </div>
                </div>

                {error ? <p className="status-pill status-danger">{error}</p> : null}
                {status ? <p className="status-pill status-success">{status}</p> : null}

                <div className="button-row">
                  <button className="button button-primary" disabled={submitting} type="submit">
                    {submitting ? copy.registerSubmitting : copy.registerSubmit}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
