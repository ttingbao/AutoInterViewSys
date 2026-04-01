import type { CandidateProfile } from "../types";

const SESSION_ID_KEY = "auto-interview-session-id";
const CANDIDATE_KEY = "auto-interview-candidate";
const MIC_READY_KEY = "auto-interview-mic-ready";
const INPUT_DEVICE_ID_KEY = "auto-interview-input-device-id";
const ADMIN_TOKEN_KEY = "auto-interview-admin-token";

export function saveSession(sessionId: string, candidate: CandidateProfile) {
  localStorage.setItem(SESSION_ID_KEY, sessionId);
  localStorage.setItem(CANDIDATE_KEY, JSON.stringify(candidate));
}

export function getSessionId() {
  return localStorage.getItem(SESSION_ID_KEY);
}

export function getCandidate() {
  const raw = localStorage.getItem(CANDIDATE_KEY);
  return raw ? (JSON.parse(raw) as CandidateProfile) : null;
}

export function clearSession() {
  localStorage.removeItem(SESSION_ID_KEY);
  localStorage.removeItem(CANDIDATE_KEY);
  localStorage.removeItem(MIC_READY_KEY);
}

export function setMicReady(ready: boolean) {
  localStorage.setItem(MIC_READY_KEY, ready ? "true" : "false");
}

export function getMicReady() {
  return localStorage.getItem(MIC_READY_KEY) === "true";
}

export function setInputDeviceId(deviceId: string) {
  localStorage.setItem(INPUT_DEVICE_ID_KEY, deviceId);
}

export function getInputDeviceId() {
  return localStorage.getItem(INPUT_DEVICE_ID_KEY);
}

export function saveAdminToken(token: string) {
  localStorage.setItem(ADMIN_TOKEN_KEY, token);
}

export function getAdminToken() {
  return localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function clearAdminToken() {
  localStorage.removeItem(ADMIN_TOKEN_KEY);
}
