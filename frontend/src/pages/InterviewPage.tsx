import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { getInterviewState, submitAnswer } from "../lib/api";
import { clearSession, getCandidate, getMicReady, getSessionId } from "../lib/session";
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
  lead: "系统会自动播报当前问题。请点击开始作答，通过麦克风说话，系统会将语音实时转写为答案。",
  completed: "已完成",
  inProgress: "进行中",
  questionIndex: "当前题号",
  questionType: "题型",
  followups: "追问轮次",
  probe: "追问题",
  direct: "直接题",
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
  answerPlaceholder: "点击“开始作答”后，系统会把你的语音转写显示在这里。",
  interimPrefix: "实时识别中：",
  submitting: "提交中...",
  submit: "提交回答",
  name: "姓名",
  major: "专业",
  age: "年级",
  studentId: "学号",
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
};

function getRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === "undefined") {
    return null;
  }

  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

function getHistoryRoleLabel(role: InterviewHistoryEntry["role"]) {
  if (role === "interviewer") {
    return "面试官";
  }
  if (role === "candidate") {
    return "候选人";
  }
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
  const [recognitionMessage, setRecognitionMessage] = useState(copy.listeningReady);
  const [playbackMessage, setPlaybackMessage] = useState(copy.playbackReady);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const transcriptRef = useRef("");
  const endReasonRef = useRef<RecognitionEndReason>("idle");
  const lastPromptRef = useRef("");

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
      setError("");
      setRecognitionMessage(copy.listeningActive);
    };

    recognition.onresult = (event) => {
      let nextFinalTranscript = "";
      let nextInterimTranscript = "";

      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) {
          nextFinalTranscript += transcript;
        } else {
          nextInterimTranscript += transcript;
        }
      }

      const finalText = nextFinalTranscript.trim();
      const interimText = nextInterimTranscript.trim();

      transcriptRef.current = finalText;
      setAnswer(finalText);
      setInterimTranscript(interimText);
      setRecognitionMessage(interimText || finalText ? copy.listeningActive : copy.listeningReady);
    };

    recognition.onerror = (event) => {
      endReasonRef.current = "error";
      setIsListening(false);
      setInterimTranscript("");
      setRecognitionMessage(`${copy.recognitionPrefix}${event.error}`);
    };

    recognition.onend = () => {
      setIsListening(false);
      setInterimTranscript("");

      if (endReasonRef.current === "error") {
        endReasonRef.current = "idle";
        return;
      }

      setRecognitionMessage(
        transcriptRef.current ? copy.listeningDone : copy.listeningEmpty,
      );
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
    window.__AUTO_INTERVIEW_SET_TRANSCRIPT__ = (value: string) => {
      endReasonRef.current = "manual";
      recognitionRef.current?.stop();

      const nextValue = value.trim();
      transcriptRef.current = nextValue;
      setAnswer(nextValue);
      setInterimTranscript("");
      setRecognitionMessage(nextValue ? copy.listeningDone : copy.listeningReady);
    };

    return () => {
      delete window.__AUTO_INTERVIEW_SET_TRANSCRIPT__;
    };
  }, []);

  useEffect(() => {
    if (!state?.current_prompt || state.completed) {
      return;
    }

    setAnswer("");
    transcriptRef.current = "";
    setInterimTranscript("");

    if (recognitionRef.current) {
      setRecognitionMessage(copy.listeningReady);
    } else {
      setRecognitionMessage(copy.listeningUnsupported);
    }

    if (lastPromptRef.current === state.current_prompt) {
      return;
    }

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
    if (!state?.current_prompt) {
      return;
    }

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
    if (!recognitionRef.current || isListening) {
      return;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    setAnswer("");
    transcriptRef.current = "";
    setInterimTranscript("");
    setError("");

    try {
      recognitionRef.current.start();
    } catch {
      setRecognitionMessage(copy.listeningActive);
    }
  }

  function handleStopListening() {
    if (!recognitionRef.current || !isListening) {
      return;
    }

    endReasonRef.current = "manual";
    recognitionRef.current.stop();
  }

  function handleClearTranscript() {
    transcriptRef.current = "";
    setAnswer("");
    setInterimTranscript("");
    setRecognitionMessage(
      recognitionRef.current ? copy.listeningReady : copy.listeningUnsupported,
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sessionId || !answer.trim() || isListening) {
      return;
    }

    setSubmitting(true);
    setError("");

    try {
      const result = await submitAnswer(sessionId, answer.trim());
      setState(result.session);
      setStatusMessage(result.status_message);
      setAnalysis(result.analysis ?? "");
      setAnswer("");
      transcriptRef.current = "";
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
        <div
          className={`status-pill ${state?.completed ? "status-success" : "status-warning"}`}
          data-testid="status-chip"
        >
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
                <div className="metric">
                  <p className="metric-label">{copy.questionType}</p>
                  <p className="metric-value">
                    {state?.current_question_type === "probe" ? copy.probe : copy.direct}
                  </p>
                </div>
                <div className="metric">
                  <p className="metric-label">{copy.followups}</p>
                  <p className="metric-value">{state?.active_followup_count ?? 0} / 3</p>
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
                    <button
                      className="button button-secondary"
                      onClick={replayPrompt}
                      type="button"
                    >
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
                          isListening
                            ? "status-danger"
                            : recognitionRef.current
                              ? "status-success"
                              : "status-warning"
                        }`}
                      >
                        {recognitionMessage}
                      </span>
                    </div>

                    <div className="transcript-box" data-testid="answer-transcript">
                      {answer ? <p>{answer}</p> : <p className="transcript-placeholder">{copy.answerPlaceholder}</p>}
                      {interimTranscript ? (
                        <p className="transcript-interim">
                          {copy.interimPrefix}
                          {interimTranscript}
                        </p>
                      ) : null}
                    </div>

                    <div className="button-row">
                      <button
                        className="button button-primary"
                        data-testid="start-recording"
                        disabled={!recognitionRef.current || isListening || submitting}
                        onClick={handleStartListening}
                        type="button"
                      >
                        {copy.startListening}
                      </button>
                      <button
                        className="button button-secondary"
                        data-testid="stop-recording"
                        disabled={!isListening}
                        onClick={handleStopListening}
                        type="button"
                      >
                        {copy.stopListening}
                      </button>
                      <button
                        className="button button-secondary"
                        disabled={(!answer && !interimTranscript) || submitting}
                        onClick={handleClearTranscript}
                        type="button"
                      >
                        {copy.clearTranscript}
                      </button>
                      <button
                        className="button button-primary"
                        data-testid="submit-answer"
                        disabled={submitting || isListening || !answer.trim()}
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
