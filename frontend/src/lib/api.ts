import type {
  AnswerResponse,
  CandidateProfile,
  InterviewStateResponse,
  LoginResponse,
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

export function login(payload: CandidateProfile): Promise<LoginResponse> {
  return request<LoginResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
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
