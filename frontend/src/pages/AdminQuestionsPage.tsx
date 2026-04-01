import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";

import {
  adminLogin,
  createAdminQuestion,
  deleteAdminQuestion,
  getInterviewProjects,
  importAdminProjectCsv,
  listAdminQuestions,
  updateAdminQuestion,
} from "../lib/api";
import { clearAdminToken, getAdminToken, saveAdminToken } from "../lib/session";
import type { AdminQuestion, CreateQuestionPayload, QuestionType } from "../types";

const copy = {
  eyebrow: "后台管理",
  title: "题库管理",
  lead: "可按项目管理题目，支持新增、编辑、删除。",
  project: "访谈项目",
  allProjects: "全部项目",
  refresh: "刷新",
  create: "新增题目",
  update: "保存修改",
  cancelEdit: "取消编辑",
  delete: "删除",
  edit: "编辑",
  order: "序号",
  type: "类型",
  content: "问题内容",
  focus: "问题焦点",
  followup: "追问次数",
  direct: "直接型",
  probe: "追问型",
  noData: "当前没有题目数据。",
  home: "返回登录页",
  loginTitle: "管理员登录",
  username: "账号",
  password: "密码",
  login: "登录后台",
  logout: "退出登录",
  importProject: "新增访谈项目（CSV导入）",
  importFile: "CSV 文件",
  importProjectName: "项目名（可选）",
  importProjectNameHint: "留空时默认取文件名（不含扩展名）",
  importButton: "上传并导入",
  importTemplate:
    "CSV 表头支持：question_order/问题序号，question_content/问题内容，question_type/问题类型，followup_count/追问次数，question_focus/问题焦点",
};

const initialForm: CreateQuestionPayload = {
  project_name: "",
  question_order: 1,
  question_content: "",
  question_type: "direct",
  followup_count: 0,
  question_focus: "",
};

export function AdminQuestionsPage() {
  const [projects, setProjects] = useState<string[]>([]);
  const [projectFilter, setProjectFilter] = useState("");
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [form, setForm] = useState<CreateQuestionPayload>(initialForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importProjectName, setImportProjectName] = useState("");

  const isEditing = editingId !== null;

  const canSubmit = useMemo(() => {
    return form.project_name.trim() && form.question_content.trim() && form.question_order > 0;
  }, [form]);

  async function loadProjects() {
    const projectOptions = await getInterviewProjects();
    const names = projectOptions.map((item) => item.project_name);
    setProjects(names);
    if (!projectFilter && names.length > 0) {
      setProjectFilter(names[0]);
    }
    if (!form.project_name && names.length > 0) {
      setForm((prev) => ({ ...prev, project_name: names[0] }));
    }
  }

  async function loadQuestions(projectName?: string) {
    setLoading(true);
    setError("");
    try {
      const result = await listAdminQuestions(projectName || undefined);
      setQuestions(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const token = getAdminToken();
    if (token) {
      setAdminToken(token);
    }
  }, []);

  useEffect(() => {
    if (!adminToken) return;
    loadProjects().catch(() => setError("加载项目失败"));
  }, [adminToken]);

  useEffect(() => {
    if (!adminToken) return;
    loadQuestions(projectFilter).catch(() => setError("加载题目失败"));
  }, [adminToken, projectFilter]);

  async function handleAdminLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const result = await adminLogin(username, password);
      saveAdminToken(result.token);
      setAdminToken(result.token);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "管理员登录失败");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    setError("");
    setStatus("");
    try {
      if (isEditing && editingId) {
        await updateAdminQuestion(editingId, form, adminToken);
        setStatus("题目已更新");
      } else {
        await createAdminQuestion(form, adminToken);
        setStatus("题目已新增");
      }
      setEditingId(null);
      setForm((prev) => ({
        ...initialForm,
        project_name: prev.project_name || projectFilter || projects[0] || "",
      }));
      await loadQuestions(projectFilter);
      await loadProjects();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "提交失败");
    }
  }

  function startEdit(question: AdminQuestion) {
    setEditingId(question.id);
    setForm({
      project_name: question.project_name,
      question_order: question.question_order,
      question_content: question.question_content,
      question_type: question.question_type,
      followup_count: question.followup_count,
      question_focus: question.question_focus,
    });
  }

  async function handleDelete(questionId: number) {
    setError("");
    setStatus("");
    try {
      await deleteAdminQuestion(questionId, adminToken);
      setStatus("题目已删除");
      await loadQuestions(projectFilter);
      await loadProjects();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "删除失败");
    }
  }

  async function handleImportProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!importFile) {
      setError("请先选择 CSV 文件。");
      return;
    }
    setError("");
    setStatus("");
    try {
      const result = await importAdminProjectCsv(importFile, adminToken, importProjectName);
      setStatus(`项目导入成功：${result.project_name}，共 ${result.imported_count} 题`);
      setImportFile(null);
      setImportProjectName("");
      await loadProjects();
      setProjectFilter(result.project_name);
      await loadQuestions(result.project_name);
      setForm((prev) => ({ ...prev, project_name: result.project_name }));
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "导入失败");
    }
  }

  function handleQuestionTypeChange(type: QuestionType) {
    setForm((prev) => ({
      ...prev,
      question_type: type,
      followup_count: type === "direct" ? 0 : prev.followup_count,
    }));
  }

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{copy.eyebrow}</span>
          <h1 className="headline">{copy.title}</h1>
          <p className="lead">{copy.lead}</p>
        </div>
        <Link className="button button-secondary" to="/">
          {copy.home}
        </Link>
      </header>

      {!adminToken ? (
        <section className="grid">
          <div className="card">
            <div className="card-body">
              <h3>{copy.loginTitle}</h3>
              <form onSubmit={handleAdminLogin}>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="admin-username">{copy.username}</label>
                    <input
                      id="admin-username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="admin-password">{copy.password}</label>
                    <input
                      id="admin-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                  </div>
                </div>
                {error ? <p className="status-pill status-danger">{error}</p> : null}
                <div className="button-row">
                  <button className="button button-primary" type="submit">
                    {copy.login}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>
      ) : (
      <section className="grid two-column">
        <div className="card">
          <div className="card-body stack">
            <div className="voice-row">
              <label className="info-label" htmlFor="project-filter">
                {copy.project}
              </label>
              <select
                id="project-filter"
                value={projectFilter}
                onChange={(event) => setProjectFilter(event.target.value)}
              >
                <option value="">{copy.allProjects}</option>
                {projects.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <button className="button button-secondary" onClick={() => loadQuestions(projectFilter)} type="button">
                {copy.refresh}
              </button>
              <button
                className="button button-warning"
                onClick={() => {
                  clearAdminToken();
                  setAdminToken("");
                  setQuestions([]);
                }}
                type="button"
              >
                {copy.logout}
              </button>
            </div>

            {error ? <p className="status-pill status-danger">{error}</p> : null}
            {status ? <p className="status-pill status-success">{status}</p> : null}

            <div className="history-list">
              <article className="history-item">
                <span className="history-role">{copy.importProject}</span>
                <form onSubmit={handleImportProject}>
                  <div className="field" style={{ marginTop: "0.5rem" }}>
                    <label htmlFor="import-project-name">{copy.importProjectName}</label>
                    <input
                      id="import-project-name"
                      value={importProjectName}
                      onChange={(event) => setImportProjectName(event.target.value)}
                      placeholder={copy.importProjectNameHint}
                    />
                  </div>
                  <div className="field" style={{ marginTop: "0.5rem" }}>
                    <label htmlFor="import-file">{copy.importFile}</label>
                    <input
                      id="import-file"
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(event) => setImportFile(event.target.files?.[0] ?? null)}
                    />
                  </div>
                  <p className="metric-label" style={{ marginTop: "0.5rem" }}>
                    {copy.importTemplate}
                  </p>
                  <div className="button-row">
                    <button className="button button-primary" type="submit" disabled={!importFile}>
                      {copy.importButton}
                    </button>
                  </div>
                </form>
              </article>

              {loading ? <div className="empty-state">加载中...</div> : null}
              {!loading && questions.length === 0 ? <div className="empty-state">{copy.noData}</div> : null}
              {!loading &&
                questions.map((question) => (
                  <article className="history-item" key={question.id}>
                    <span className="history-role">
                      {question.project_name} · {copy.order} {question.question_order}
                    </span>
                    <p>{question.question_content}</p>
                    <p className="metric-label">
                      {copy.type}: {question.question_type} | {copy.followup}: {question.followup_count}
                    </p>
                    <p className="metric-label">
                      {copy.focus}: {question.question_focus || "-"}
                    </p>
                    <div className="button-row">
                      <button className="button button-secondary" onClick={() => startEdit(question)} type="button">
                        {copy.edit}
                      </button>
                      <button className="button button-warning" onClick={() => handleDelete(question.id)} type="button">
                        {copy.delete}
                      </button>
                    </div>
                  </article>
                ))}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-body">
            <form onSubmit={handleSubmit}>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="project_name">{copy.project}</label>
                  <select
                    id="project_name"
                    value={form.project_name}
                    onChange={(event) => setForm((prev) => ({ ...prev, project_name: event.target.value }))}
                    required
                  >
                    {projects.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="question_order">{copy.order}</label>
                  <input
                    id="question_order"
                    type="number"
                    min={1}
                    value={form.question_order}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, question_order: Number(event.target.value) || 1 }))
                    }
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="question_type">{copy.type}</label>
                  <select
                    id="question_type"
                    value={form.question_type}
                    onChange={(event) => handleQuestionTypeChange(event.target.value as QuestionType)}
                  >
                    <option value="direct">{copy.direct}</option>
                    <option value="probe">{copy.probe}</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="followup_count">{copy.followup}</label>
                  <input
                    id="followup_count"
                    type="number"
                    min={0}
                    max={5}
                    disabled={form.question_type === "direct"}
                    value={form.followup_count}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, followup_count: Number(event.target.value) || 0 }))
                    }
                  />
                </div>
              </div>

              <div className="field" style={{ marginTop: "1rem" }}>
                <label htmlFor="question_content">{copy.content}</label>
                <textarea
                  id="question_content"
                  value={form.question_content}
                  onChange={(event) => setForm((prev) => ({ ...prev, question_content: event.target.value }))}
                  required
                />
              </div>

              <div className="field" style={{ marginTop: "1rem" }}>
                <label htmlFor="question_focus">{copy.focus}</label>
                <input
                  id="question_focus"
                  value={form.question_focus}
                  onChange={(event) => setForm((prev) => ({ ...prev, question_focus: event.target.value }))}
                />
              </div>

              <div className="button-row">
                <button className="button button-primary" type="submit" disabled={!canSubmit}>
                  {isEditing ? copy.update : copy.create}
                </button>
                {isEditing ? (
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setForm((prev) => ({
                        ...initialForm,
                        project_name: prev.project_name || projectFilter || projects[0] || "",
                      }));
                    }}
                  >
                    {copy.cancelEdit}
                  </button>
                ) : null}
              </div>
            </form>
          </div>
        </div>
      </section>
      )}
    </main>
  );
}
