import type {
  AdminQuestion,
  AdminLoginResponse,
  AsrTaskResponse,
  AnswerResponse,
  CreateQuestionPayload,
  InterviewProjectOption,
  InterviewStateResponse,
  LoginRequestPayload,
  LoginResponse,
  ProjectImportResponse,
  RegisterRequestPayload,
  RegisterResponse,
  UpdateQuestionPayload,
} from "../types";

const API_BASE_URL = `${import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000"}/api`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || "请求失败");
  }

  return response.json() as Promise<T>;
}

function withAdminHeaders(headers: HeadersInit | undefined, adminToken?: string): HeadersInit {
  return {
    ...(headers ?? {}),
    ...(adminToken ? { "X-Admin-Token": adminToken } : {}),
  };
}

export function login(payload: LoginRequestPayload): Promise<LoginResponse> {
  return request<LoginResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function register(payload: RegisterRequestPayload): Promise<RegisterResponse> {
  return request<RegisterResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getInterviewProjects(): Promise<InterviewProjectOption[]> {
  return request<InterviewProjectOption[]>("/interview-projects");
}

export function adminLogin(username: string, password: string): Promise<AdminLoginResponse> {
  return request<AdminLoginResponse>("/admin/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function listAdminQuestions(projectName?: string): Promise<AdminQuestion[]> {
  const query = projectName ? `?project_name=${encodeURIComponent(projectName)}` : "";
  return request<AdminQuestion[]>(`/admin/questions${query}`);
}

export function createAdminQuestion(payload: CreateQuestionPayload, adminToken: string): Promise<AdminQuestion> {
  return request<AdminQuestion>("/admin/questions", {
    method: "POST",
    headers: withAdminHeaders(undefined, adminToken),
    body: JSON.stringify(payload),
  });
}

export function updateAdminQuestion(
  questionId: number,
  payload: UpdateQuestionPayload,
  adminToken: string,
): Promise<AdminQuestion> {
  return request<AdminQuestion>(`/admin/questions/${questionId}`, {
    method: "PUT",
    headers: withAdminHeaders(undefined, adminToken),
    body: JSON.stringify(payload),
  });
}

export function deleteAdminQuestion(questionId: number, adminToken: string): Promise<{ success: boolean }> {
  return request<{ success: boolean }>(`/admin/questions/${questionId}`, {
    method: "DELETE",
    headers: withAdminHeaders(undefined, adminToken),
  });
}

export function importAdminProjectCsv(
  file: File,
  adminToken: string,
  projectName?: string,
): Promise<ProjectImportResponse> {
  const formData = new FormData();
  formData.append("file", file);
  if (projectName?.trim()) {
    formData.append("project_name", projectName.trim());
  }
  return fetch(`${API_BASE_URL}/admin/projects/import`, {
    method: "POST",
    headers: withAdminHeaders(undefined, adminToken),
    body: formData,
  }).then(async (response) => {
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(errorText || "导入失败");
    }
    return response.json() as Promise<ProjectImportResponse>;
  });
}

export function getInterviewState(sessionId: string): Promise<InterviewStateResponse> {
  return request<InterviewStateResponse>(`/interview/${sessionId}`);
}

export function submitAnswer(sessionId: string, answer: string): Promise<AnswerResponse> {
  return request<AnswerResponse>("/interview/answer", {
    method: "POST",
    body: JSON.stringify({
      session_id: sessionId,
      answer,
    }),
  });
}

export function goPreviousQuestion(sessionId: string): Promise<AnswerResponse> {
  return request<AnswerResponse>("/interview/previous", {
    method: "POST",
    body: JSON.stringify({
      session_id: sessionId,
    }),
  });
}

export function goNextQuestion(sessionId: string): Promise<AnswerResponse> {
  return request<AnswerResponse>("/interview/next", {
    method: "POST",
    body: JSON.stringify({
      session_id: sessionId,
    }),
  });
}

export function sendClientLog(page: string, event: string, detail = ""): Promise<{ success: boolean }> {
  return request<{ success: boolean }>("/client-log", {
    method: "POST",
    body: JSON.stringify({ page, event, detail }),
  });
}

export function createAsrTask(audioBlob: Blob, filename = "recording.webm"): Promise<AsrTaskResponse> {
  const formData = new FormData();
  formData.append("file", audioBlob, filename);
  return fetch(`${API_BASE_URL}/asr/tasks`, {
    method: "POST",
    body: formData,
  }).then(async (response) => {
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(errorText || "创建转写任务失败");
    }
    return response.json() as Promise<AsrTaskResponse>;
  });
}

export function getAsrTask(taskId: string): Promise<AsrTaskResponse> {
  return request<AsrTaskResponse>(`/asr/tasks/${taskId}`);
}
