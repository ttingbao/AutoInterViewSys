import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { getInterviewState, submitAnswer } from "../lib/api";
import { clearSession, getCandidate, getInputDeviceId, getMicReady, getSessionId } from "../lib/session";
import type { InterviewHistoryEntry, InterviewStateResponse } from "../types";

type RecognitionEndReason = "idle" | "manual" | "error";

const copy = {
  statusRunning: "访谈进行中",
  statusDone: "访谈已完成",
  loadError: "加载访谈状态失败。",
  submitError: "提交回答失败。",
  loading: "正在加载访谈状态...",
  eyebrow: "访谈核心流程",
  title: "正式访谈",
  lead: "系统会自动播报当前问题。请点击开始作答，录音结束后会生成可编辑的转写结果。",
  completed: "已完成",
  inProgress: "进行中",
  questionIndex: "当前题号",
  currentPrompt: "当前问题",
  replayQuestion: "重新播放问题",
  playbackReady: "问题播报已就绪",
  playbackPlaying: "正在播报当前问题",
  playbackDone: "问题播报完成",
  playbackUnavailable: "当前浏览器不支持语音播报",
  playbackError: "问题播报失败，请手动点击重播",
  analysis: "分析结果",
  completionNote: "访谈已经结束，你可以返回登录页重新开始新的候选人流程。",
  returnLogin: "返回登录页",
  answer: "语音转写结果",
  answerPlaceholder: "点击“开始作答”后，录音结束会在这里展示可编辑转写结果。",
  answerEditingHint: "可直接修改文本后再提交",
  interimPrefix: "实时识别中：",
  transcribing: "录音结束，正在整理转写结果...",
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
  listeningReady: "麦克风已就绪，可以开始作答",
  listeningActive: "正在监听麦克风，请开始回答",
  listeningDone: "录音结束，转写结果已保留",
  listeningEmpty: "未识别到有效语音，请再试一次",
  listeningUnsupported: "当前浏览器不支持语音识别，请使用最新版 Chrome 或 Edge",
  recognitionPrefix: "语音识别失败：",
  recognitionStartErrorPrefix: "无法启动语音识别：",
  volume: "实时音量",
};

function getRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

function getHistoryRoleLabel(role: InterviewHistoryEntry["role"]) {
  if (role === "interviewer") return "面试官";
  if (role === "candidate") return "候选人";
  return "分析器";
}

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
  const [statusMessage, setStatusMessage] = useState(copy.statusRunning);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recognitionMessage, setRecognitionMessage] = useState(copy.listeningReady);
  const [playbackMessage, setPlaybackMessage] = useState(copy.playbackReady);
  const [volume, setVolume] = useState(0);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const transcriptRef = useRef("");
  const finalTranscriptRef = useRef("");
  const endReasonRef = useRef<RecognitionEndReason>("idle");
  const lastPromptRef = useRef("");
  const volumeRafRef = useRef<number | null>(null);
  const volumeStreamRef = useRef<MediaStream | null>(null);
  const volumeAudioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    transcriptRef.current = answer;
  }, [answer]);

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
    const RecognitionCtor = getRecognitionConstructor();
    if (!RecognitionCtor) {
      setRecognitionMessage(copy.listeningUnsupported);
      return;
    }
    const recognition = new RecognitionCtor();
    recognition.lang = "zh-CN";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
      endReasonRef.current = "idle";
      setIsListening(true);
      setIsTranscribing(false);
      setError("");
      setRecognitionMessage(copy.listeningActive);
    };

    recognition.onresult = (event) => {
      let nextInterimTranscript = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalTranscriptRef.current += transcript;
        } else {
          nextInterimTranscript += transcript;
        }
      }
      const interimText = nextInterimTranscript.trim();
      setInterimTranscript(interimText);
      setRecognitionMessage(interimText || finalTranscriptRef.current ? copy.listeningActive : copy.listeningReady);
    };

    recognition.onerror = (event) => {
      endReasonRef.current = "error";
      setIsListening(false);
      setIsTranscribing(false);
      setInterimTranscript("");
      setRecognitionMessage(`${copy.recognitionPrefix}${event.error}`);
    };

    recognition.onend = () => {
      setIsListening(false);
      setIsTranscribing(false);
      setInterimTranscript("");
      if (endReasonRef.current === "error") {
        endReasonRef.current = "idle";
        return;
      }
      const nextValue = finalTranscriptRef.current.trim();
      transcriptRef.current = nextValue;
      setAnswer(nextValue);
      setRecognitionMessage(nextValue ? copy.listeningDone : copy.listeningEmpty);
      endReasonRef.current = "idle";
    };

    recognitionRef.current = recognition;
    setRecognitionMessage(copy.listeningReady);

    return () => {
      recognition.onstart = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    function stopMeter() {
      if (volumeRafRef.current) {
        cancelAnimationFrame(volumeRafRef.current);
        volumeRafRef.current = null;
      }
      if (volumeStreamRef.current) {
        volumeStreamRef.current.getTracks().forEach((t) => t.stop());
        volumeStreamRef.current = null;
      }
      if (volumeAudioContextRef.current) {
        volumeAudioContextRef.current.close().catch(() => {});
        volumeAudioContextRef.current = null;
      }
      setVolume(0);
    }

    let disposed = false;
    async function startMeter() {
      if (!isListening || !navigator.mediaDevices?.getUserMedia) return;
      const deviceId = getInputDeviceId();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true,
      });
      if (disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);
      const dataArray = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      volumeStreamRef.current = stream;
      volumeAudioContextRef.current = audioContext;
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

    if (isListening) {
      startMeter().catch(() => setVolume(0));
    } else {
      stopMeter();
    }
    return () => {
      disposed = true;
      stopMeter();
    };
  }, [isListening]);

  useEffect(() => {
    window.__AUTO_INTERVIEW_SET_TRANSCRIPT__ = (value: string) => {
      endReasonRef.current = "manual";
      recognitionRef.current?.stop();
      const nextValue = value.trim();
      transcriptRef.current = nextValue;
      finalTranscriptRef.current = nextValue;
      setAnswer(nextValue);
      setInterimTranscript("");
      setRecognitionMessage(nextValue ? copy.listeningDone : copy.listeningReady);
    };
    return () => {
      delete window.__AUTO_INTERVIEW_SET_TRANSCRIPT__;
    };
  }, []);

  useEffect(() => {
    if (!state?.current_prompt || state.completed) return;
    setAnswer("");
    transcriptRef.current = "";
    finalTranscriptRef.current = "";
    setInterimTranscript("");
    setIsTranscribing(false);
    if (recognitionRef.current) {
      setRecognitionMessage(copy.listeningReady);
    } else {
      setRecognitionMessage(copy.listeningUnsupported);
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
  }, [state?.completed, state?.current_prompt]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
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

  function handleStartListening() {
    if (!recognitionRef.current || isListening || isTranscribing) return;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setAnswer("");
    transcriptRef.current = "";
    finalTranscriptRef.current = "";
    setInterimTranscript("");
    setError("");
    setIsTranscribing(false);
    try {
      recognitionRef.current.start();
    } catch (startError) {
      setIsListening(false);
      const detail = startError instanceof Error ? startError.message : "未知错误";
      setRecognitionMessage(`${copy.recognitionStartErrorPrefix}${detail}`);
    }
  }

  function handleStopListening() {
    if (!recognitionRef.current || !isListening || isTranscribing) return;
    endReasonRef.current = "manual";
    setIsTranscribing(true);
    setRecognitionMessage(copy.transcribing);
    recognitionRef.current.stop();
  }

  function handleClearTranscript() {
    transcriptRef.current = "";
    finalTranscriptRef.current = "";
    setAnswer("");
    setInterimTranscript("");
    setRecognitionMessage(recognitionRef.current ? copy.listeningReady : copy.listeningUnsupported);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || !answer.trim() || isListening || isTranscribing) return;
    setSubmitting(true);
    setError("");
    try {
      const result = await submitAnswer(sessionId, answer.trim());
      setState(result.session);
      setStatusMessage(result.status_message);
      setAnalysis(result.analysis ?? "");
      setAnswer("");
      transcriptRef.current = "";
      finalTranscriptRef.current = "";
      setInterimTranscript("");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : copy.submitError);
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

              {analysis ? (
                <div className="analysis-box">
                  <span className="history-role">{copy.analysis}</span>
                  <p className="analysis-copy">{analysis}</p>
                </div>
              ) : null}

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
                      <span
                        className={`status-pill ${
                          isListening ? "status-danger" : recognitionRef.current ? "status-success" : "status-warning"
                        }`}
                      >
                        {recognitionMessage}
                      </span>
                    </div>

                    <div className="transcript-box" data-testid="answer-transcript">
                      <textarea
                        value={answer}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setAnswer(nextValue);
                          transcriptRef.current = nextValue;
                          finalTranscriptRef.current = nextValue;
                        }}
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
                      {interimTranscript ? (
                        <p className="transcript-interim">
                          {copy.interimPrefix}
                          {interimTranscript}
                        </p>
                      ) : null}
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
                        disabled={!recognitionRef.current || isListening || submitting || isTranscribing}
                        onClick={handleStartListening}
                        type="button"
                      >
                        {copy.startListening}
                      </button>
                      <button
                        className="button button-secondary"
                        data-testid="stop-recording"
                        disabled={!isListening || isTranscribing}
                        onClick={handleStopListening}
                        type="button"
                      >
                        {copy.stopListening}
                      </button>
                      <button
                        className="button button-secondary"
                        disabled={(!answer && !interimTranscript) || submitting || isListening || isTranscribing}
                        onClick={handleClearTranscript}
                        type="button"
                      >
                        {copy.clearTranscript}
                      </button>
                      <button
                        className="button button-primary"
                        data-testid="submit-answer"
                        disabled={submitting || isListening || isTranscribing || !answer.trim()}
                        type="submit"
                      >
                        {submitting ? copy.submitting : copy.submit}
                      </button>
                    </div>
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

