import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { getInterviewState, goNextQuestion, goPreviousQuestion, sendClientLog, submitAnswer } from "../lib/api";
import { clearSession, getCandidate, getInputDeviceId, getMicReady, getSessionId } from "../lib/session";
import type { InterviewHistoryEntry, InterviewStateResponse } from "../types";

const copy = {
  statusRunning: "访谈进行中",
  statusDone: "访谈已完成",
  loadError: "加载访谈状态失败。",
  submitError: "提交回答失败。",
  loading: "正在加载访谈状态...",
  eyebrow: "访谈核心流程",
  title: "正式访谈",
  lead: "开始录音作答，结束后自动转写，可编辑后提交。",
  completed: "已完成",
  inProgress: "进行中",
  questionIndex: "当前题号",
  followupRound: "追问轮次",
  currentPrompt: "当前问题",
  replayQuestion: "重新播放问题",
  playbackReady: "问题播报已就绪",
  playbackPlaying: "正在播报当前问题",
  playbackDone: "问题播报完成",
  playbackUnavailable: "当前浏览器不支持语音播报",
  playbackError: "问题播报失败，请手动点击重播",
  completionNote: "访谈已经结束，你可以返回登录页重新开始新的候选人流程。",
  returnLogin: "返回登录页",
  answer: "语音转写结果",
  answerPlaceholder: "点击“开始作答”后，录音结束会在这里展示可编辑转写结果。",
  answerEditingHint: "可直接修改文本后再提交",
  submitting: "提交中...",
  submit: "提交回答",
  name: "姓名",
  major: "专业",
  age: "年级",
  studentId: "学号",
  education: "学历层次",
  educationUndergraduate: "本科生",
  educationGraduate: "研究生",
  gender: "性别",
  genderMale: "男",
  genderFemale: "女",
  genderOther: "其他",
  history: "访谈记录",
  emptyHistory: "暂无访谈记录。",
  voicePanel: "语音作答",
  startListening: "开始作答",
  stopListening: "结束录音",
  clearTranscript: "清空转写",
  previousQuestion: "上一题",
  nextQuestion: "下一题",
  recordingReady: "麦克风已就绪，可以开始录音",
  recordingActive: "正在录音，实时转写中...",
  transcribing: "录音结束，正在整理最终转写...",
  transcribeDone: "转写完成，可编辑后提交",
  transcribeFailedPrefix: "转写失败：",
  recordingUnsupported: "当前浏览器不支持录音，请使用最新版 Chrome/Edge",
  volume: "实时音量",
};

function getHistoryRoleLabel(role: InterviewHistoryEntry["role"]) {
  if (role === "interviewer") return "访谈员";
  if (role === "candidate") return "受访者";
  return "分析器";
}

function toPcm16Buffer(float32: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return buffer;
}

function getRealtimeWsUrl() {
  const base = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";
  const wsBase = base.replace(/^http/i, "ws");
  return `${wsBase}/api/asr/realtime/ws`;
}

export function InterviewPage() {
  const navigate = useNavigate();
  const sessionId = getSessionId();
  const candidate = getCandidate();
  const [state, setState] = useState<InterviewStateResponse | null>(null);
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState(copy.statusRunning);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingMessage, setRecordingMessage] = useState(copy.recordingReady);
  const [playbackMessage, setPlaybackMessage] = useState(copy.playbackReady);
  const [volume, setVolume] = useState(0);

  const recordStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const volumeRafRef = useRef<number | null>(null);
  const asrSocketRef = useRef<WebSocket | null>(null);
  const wsCloseTimerRef = useRef<number | null>(null);
  const isRecordingRef = useRef(false);
  const isTranscribingRef = useRef(false);
  const lastPromptRef = useRef("");
  const lastQuestionKeyRef = useRef("");

  function logSpeech(event: string, detail = "") {
    console.log(`[asr][interview] ${event}`, detail);
    sendClientLog("interview", event, detail).catch(() => {});
  }

  useEffect(() => {
    isRecordingRef.current = isRecording;
  }, [isRecording]);

  useEffect(() => {
    isTranscribingRef.current = isTranscribing;
  }, [isTranscribing]);

  function clearWsCloseTimer() {
    if (wsCloseTimerRef.current !== null) {
      window.clearTimeout(wsCloseTimerRef.current);
      wsCloseTimerRef.current = null;
    }
  }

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

  useEffect(() => {
    if (!state?.current_prompt || state.completed) return;
    setIsTranscribing(false);
    setRecordingMessage(copy.recordingReady);
    const questionKey = `${state.current_question_index}-${state.active_followup_count}-${state.current_prompt}`;
    if (lastQuestionKeyRef.current !== questionKey) {
      setAnswer(state.current_answer ?? "");
      lastQuestionKeyRef.current = questionKey;
    }
    if (lastPromptRef.current === state.current_prompt) return;
    lastPromptRef.current = state.current_prompt;

    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setPlaybackMessage(copy.playbackUnavailable);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(state.current_prompt);
    const voices = window.speechSynthesis.getVoices();
    const chineseVoice = voices.find((voice) => voice.lang.toLowerCase().startsWith("zh"));
    if (chineseVoice) {
      utterance.voice = chineseVoice;
      utterance.lang = chineseVoice.lang;
    } else {
      utterance.lang = "zh-CN";
    }
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onstart = () => setPlaybackMessage(copy.playbackPlaying);
    utterance.onend = () => setPlaybackMessage(copy.playbackDone);
    utterance.onerror = () => setPlaybackMessage(copy.playbackError);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, [state?.completed, state?.current_prompt, state?.current_question_index, state?.active_followup_count, state?.current_answer]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      stopRecording();
    };
  }, []);

  function replayPrompt() {
    if (!state?.current_prompt) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setPlaybackMessage(copy.playbackUnavailable);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(state.current_prompt);
    const voices = window.speechSynthesis.getVoices();
    const chineseVoice = voices.find((voice) => voice.lang.toLowerCase().startsWith("zh"));
    if (chineseVoice) {
      utterance.voice = chineseVoice;
      utterance.lang = chineseVoice.lang;
    } else {
      utterance.lang = "zh-CN";
    }
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onstart = () => setPlaybackMessage(copy.playbackPlaying);
    utterance.onend = () => setPlaybackMessage(copy.playbackDone);
    utterance.onerror = () => setPlaybackMessage(copy.playbackError);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  function startVolumeLoop() {
    const analyser = analyserRef.current;
    if (!analyser) return;
    const dataArray = new Uint8Array(analyser.fftSize);
    const tick = () => {
      analyser.getByteTimeDomainData(dataArray);
      let sumSquares = 0;
      for (let i = 0; i < dataArray.length; i += 1) {
        const normalized = (dataArray[i] - 128) / 128;
        sumSquares += normalized * normalized;
      }
      const rms = Math.sqrt(sumSquares / dataArray.length);
      setVolume(Math.min(100, Math.round(rms * 180)));
      volumeRafRef.current = requestAnimationFrame(tick);
    };
    tick();
  }

  function stopVolumeLoop() {
    if (volumeRafRef.current) {
      cancelAnimationFrame(volumeRafRef.current);
      volumeRafRef.current = null;
    }
    setVolume(0);
  }

  function teardownAudioCapture() {
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (analyserRef.current) {
      analyserRef.current.disconnect();
      analyserRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (recordStreamRef.current) {
      recordStreamRef.current.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    }
    setIsRecording(false);
    stopVolumeLoop();
  }

  async function startRecording() {
    if (isRecording || isTranscribing || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      if (typeof MediaRecorder === "undefined") setRecordingMessage(copy.recordingUnsupported);
      return;
    }

    try {
      clearWsCloseTimer();
      if (asrSocketRef.current && asrSocketRef.current.readyState === WebSocket.OPEN) {
        try {
          asrSocketRef.current.close();
        } catch {
          // ignore
        }
      }
      const ws = new WebSocket(getRealtimeWsUrl());
      ws.binaryType = "arraybuffer";
      asrSocketRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as { type?: string; text?: string; detail?: string };
          if (payload.type === "ready") {
            logSpeech("asr.ws.ready");
            return;
          }
          if (payload.type === "partial") {
            if (typeof payload.text === "string") setAnswer(payload.text);
            return;
          }
          if (payload.type === "final") {
            if (typeof payload.text === "string" && payload.text.trim()) {
              setAnswer(payload.text);
            }
            setIsTranscribing(false);
            setRecordingMessage(copy.transcribeDone);
            clearWsCloseTimer();
            return;
          }
          if (payload.type === "error") {
            const detail = payload.detail || "unknown";
            setIsTranscribing(false);
            setRecordingMessage(`${copy.transcribeFailedPrefix}${detail}`);
            clearWsCloseTimer();
            logSpeech("asr.ws.error", detail);
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        setIsTranscribing(false);
        setRecordingMessage(`${copy.transcribeFailedPrefix}WebSocket连接失败`);
      };

      ws.onclose = () => {
        logSpeech("asr.ws.close", `recording=${isRecordingRef.current} transcribing=${isTranscribingRef.current}`);
        if (isRecordingRef.current) {
          teardownAudioCapture();
        }
        if (isTranscribingRef.current) {
          setIsTranscribing(false);
          setRecordingMessage(`${copy.transcribeFailedPrefix}连接关闭，未收到最终转写`);
        }
        if (asrSocketRef.current === ws) {
          asrSocketRef.current = null;
        }
      };

      const deviceId = getInputDeviceId();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true });
      recordStreamRef.current = stream;

      const audioContext = new AudioContext({ sampleRate: 16000 });
      audioContextRef.current = audioContext;
      const source = audioContext.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      analyserRef.current = analyser;
      source.connect(analyser);

      const processor = audioContext.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      source.connect(processor);
      processor.connect(audioContext.destination);

      processor.onaudioprocess = (e) => {
        if (!isRecording && asrSocketRef.current?.readyState !== WebSocket.OPEN) return;
        const input = e.inputBuffer.getChannelData(0);
        const pcm16 = toPcm16Buffer(input);
        if (asrSocketRef.current?.readyState === WebSocket.OPEN) {
          asrSocketRef.current.send(pcm16);
        }
      };

      setError("");
      setAnswer("");
      setIsRecording(true);
      setRecordingMessage(copy.recordingActive);
      startVolumeLoop();
      logSpeech("record.start", `deviceId=${deviceId ?? "default"}`);
    } catch (recordError) {
      const msg = recordError instanceof Error ? recordError.message : "unknown";
      setRecordingMessage(`${copy.transcribeFailedPrefix}${msg}`);
      stopRecording();
    }
  }

  function stopRecording() {
    clearWsCloseTimer();
    const activeWs = asrSocketRef.current;
    if (activeWs?.readyState === WebSocket.OPEN) {
      setIsTranscribing(true);
      setRecordingMessage(copy.transcribing);
      activeWs.send(JSON.stringify({ action: "stop" }));
      wsCloseTimerRef.current = window.setTimeout(() => {
        try {
          activeWs.close();
        } catch {
          // ignore
        }
        if (asrSocketRef.current === activeWs) {
          asrSocketRef.current = null;
        }
      }, 5000);
    }

    teardownAudioCapture();
  }

  function handleClearTranscript() {
    setAnswer("");
    setRecordingMessage(copy.recordingReady);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || !answer.trim() || isRecording || isTranscribing) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await submitAnswer(sessionId, answer.trim());
      setState(result.session);
      setStatusMessage(result.status_message);
      setAnswer(result.session.current_answer ?? "");
      setRecordingMessage(copy.recordingReady);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : copy.submitError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePreviousQuestion() {
    if (!sessionId || isRecording || isTranscribing || submitting || !state || state.completed) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await goPreviousQuestion(sessionId);
      setState(result.session);
      setStatusMessage(result.status_message);
      setAnswer(result.session.current_answer ?? "");
      setRecordingMessage(copy.recordingReady);
      setPlaybackMessage(copy.playbackReady);
    } catch (previousError) {
      setError(previousError instanceof Error ? previousError.message : copy.submitError);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleNextQuestion() {
    if (!sessionId || isRecording || isTranscribing || submitting || !state || state.completed) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await goNextQuestion(sessionId);
      setState(result.session);
      setStatusMessage(result.status_message);
      setAnswer(result.session.current_answer ?? "");
      setRecordingMessage(copy.recordingReady);
      setPlaybackMessage(copy.playbackReady);
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : copy.submitError);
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
        <div className={`status-pill ${state?.completed ? "status-success" : "status-warning"}`} data-testid="status-chip">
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
                  {state?.current_question_type === "probe" && (state?.active_followup_count ?? 0) > 0 ? (
                    <p className="metric-label">
                      {copy.followupRound}：第 {state.active_followup_count} 轮
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="card">
                <div className="card-body stack">
                  <span className="eyebrow">{copy.currentPrompt}</span>
                  <p className="panel-copy" data-testid="current-question">
                    {state?.current_prompt}
                  </p>
                  <div className="voice-row">
                    <span className="status-pill status-warning">{playbackMessage}</span>
                    <button className="button button-secondary" onClick={replayPrompt} type="button">
                      {copy.replayQuestion}
                    </button>
                  </div>
                </div>
              </div>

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
                  <div className="voice-answer-panel">
                    <div className="voice-answer-header">
                      <div>
                        <span className="eyebrow">{copy.voicePanel}</span>
                        <p className="voice-answer-copy">{copy.answer}</p>
                      </div>
                      <span className={`status-pill ${isRecording ? "status-danger" : "status-success"}`}>{recordingMessage}</span>
                    </div>

                    <div className="transcript-box" data-testid="answer-transcript">
                      <textarea
                        data-testid="transcript-textarea"
                        value={answer}
                        onChange={(event) => setAnswer(event.target.value)}
                        placeholder={copy.answerPlaceholder}
                        style={{
                          minHeight: 140,
                          width: "100%",
                          border: "none",
                          background: "transparent",
                          resize: "vertical",
                          outline: "none",
                        }}
                      />
                      <p className="metric-label" style={{ marginTop: 8 }}>
                        {copy.answerEditingHint}
                      </p>
                    </div>

                    <div className="field">
                      <label>{copy.volume}</label>
                      <div className="volume-track">
                        <div className="volume-fill" style={{ width: `${volume}%` }} />
                      </div>
                    </div>

                    <div className="button-row">
                      <button
                        className="button button-primary"
                        data-testid="start-recording"
                        disabled={isRecording || submitting || isTranscribing}
                        onClick={startRecording}
                        type="button"
                      >
                        {copy.startListening}
                      </button>
                      <button
                        className="button button-secondary"
                        data-testid="stop-recording"
                        disabled={!isRecording || isTranscribing}
                        onClick={stopRecording}
                        type="button"
                      >
                        {copy.stopListening}
                      </button>
                      <button
                        className="button button-secondary"
                        disabled={!answer || submitting || isRecording || isTranscribing}
                        onClick={handleClearTranscript}
                        type="button"
                      >
                        {copy.clearTranscript}
                      </button>
                      <button
                        className="button button-primary"
                        data-testid="submit-answer"
                        disabled={submitting || isRecording || isTranscribing || !answer.trim()}
                        type="submit"
                      >
                        {submitting ? copy.submitting : copy.submit}
                      </button>
                    </div>
                    <div className="button-row">
                      <button
                        className="button button-secondary"
                        data-testid="next-question"
                        disabled={submitting || isRecording || isTranscribing || !state?.can_go_next}
                        onClick={handleNextQuestion}
                        type="button"
                      >
                        {copy.nextQuestion}
                      </button>
                    </div>
                    {state?.can_go_previous ? (
                      <div className="button-row">
                        <button
                          className="button button-secondary"
                          data-testid="previous-question"
                          disabled={submitting || isRecording || isTranscribing || !state?.can_go_previous}
                          onClick={handlePreviousQuestion}
                          type="button"
                        >
                          {copy.previousQuestion}
                        </button>
                      </div>
                    ) : null}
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
                <div className="info-item">
                  <span className="info-label">{copy.education}</span>
                  <span className="info-value">
                    {candidate?.education_level === "graduate" ? copy.educationGraduate : copy.educationUndergraduate}
                  </span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.gender}</span>
                  <span className="info-value">
                    {candidate?.gender === "male"
                      ? copy.genderMale
                      : candidate?.gender === "female"
                        ? copy.genderFemale
                        : copy.genderOther}
                  </span>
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
                      <span className="history-role">{getHistoryRoleLabel(entry.role)}</span>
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
