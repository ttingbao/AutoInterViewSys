import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getCandidate, getSessionId, setMicReady } from "../lib/session";

type MicrophoneStatus = "checking" | "ready" | "unavailable";

const copy = {
  eyebrow: "\u9ea6\u514b\u98ce\u5165\u573a\u68c0\u67e5",
  title: "\u9ea6\u514b\u98ce\u68c0\u6d4b",
  lead:
    "\u7cfb\u7edf\u4f1a\u5148\u786e\u8ba4\u5f53\u524d\u6d4f\u89c8\u5668\u662f\u5426\u5b58\u5728\u53ef\u7528\u9ea6\u514b\u98ce\uff0c\u901a\u8fc7\u540e\u624d\u4f1a\u5f00\u653e\u6b63\u5f0f\u8bbf\u8c08\u5165\u53e3\u3002",
  checkingMessage: "\u6b63\u5728\u68c0\u6d4b\u9ea6\u514b\u98ce\u53ef\u7528\u6027...",
  unsupported: "\u5f53\u524d\u6d4f\u89c8\u5668\u4e0d\u652f\u6301\u9ea6\u514b\u98ce\u68c0\u6d4b\u3002",
  readyMessage: "\u9ea6\u514b\u98ce\u68c0\u6d4b\u901a\u8fc7\uff0c\u53ef\u4ee5\u8fdb\u5165\u8bbf\u8c08\u9875\u9762\u3002",
  unavailableMessage: "\u5f53\u524d\u6ca1\u6709\u53ef\u7528\u7684\u9ea6\u514b\u98ce\u8bbe\u5907\u3002",
  unavailablePrefix: "\u9ea6\u514b\u98ce\u4e0d\u53ef\u7528\uff1a",
  readyStatus: "\u9ea6\u514b\u98ce\u53ef\u7528",
  checkingStatus: "\u68c0\u6d4b\u4e2d",
  unavailableStatus: "\u9ea6\u514b\u98ce\u4e0d\u53ef\u7528",
  enter: "\u8fdb\u5165\u8bbf\u8c08\u9875\u9762",
  retry: "\u91cd\u65b0\u68c0\u6d4b",
  mode: "\u68c0\u6d4b\u65b9\u5f0f",
  modeValue: "\u6743\u9650\u7533\u8bf7 + \u8bbe\u5907\u679a\u4e3e",
  pass: "\u901a\u8fc7\u6761\u4ef6",
  passValue: "\u5b58\u5728\u5df2\u6388\u6743\u7684 audioinput \u8bbe\u5907",
  failure: "\u5931\u8d25\u63d0\u793a",
  failureValue: "\u63d0\u793a\u5f53\u524d\u9ea6\u514b\u98ce\u4e0d\u53ef\u7528",
};

export function MicrophoneCheckPage() {
  const navigate = useNavigate();
  const candidate = getCandidate();
  const sessionId = getSessionId();
  const [status, setStatus] = useState<MicrophoneStatus>("checking");
  const [message, setMessage] = useState(copy.checkingMessage);

  useEffect(() => {
    if (!sessionId) {
      navigate("/");
      return;
    }

    let cancelled = false;

    async function checkMicrophone() {
      if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
        if (!cancelled) {
          setMicReady(false);
          setStatus("unavailable");
          setMessage(copy.unsupported);
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const devices = await navigator.mediaDevices.enumerateDevices();
        const hasMic = devices.some((device) => device.kind === "audioinput");
        stream.getTracks().forEach((track) => track.stop());

        if (!cancelled) {
          setMicReady(hasMic);
          setStatus(hasMic ? "ready" : "unavailable");
          setMessage(hasMic ? copy.readyMessage : copy.unavailableMessage);
        }
      } catch (error) {
        if (!cancelled) {
          setMicReady(false);
          setStatus("unavailable");
          setMessage(
            error instanceof Error
              ? `${copy.unavailablePrefix}${error.message}`
              : copy.unavailableMessage,
          );
        }
      }
    }

    checkMicrophone();
    return () => {
      cancelled = true;
    };
  }, [navigate, sessionId]);

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <span className="eyebrow">{copy.eyebrow}</span>
          <h1 className="headline">{copy.title}</h1>
          <p className="lead">
            {candidate?.name ? `${candidate.name}，` : ""}
            {copy.lead}
          </p>
        </div>
      </header>

      <section className="grid two-column">
        <div className="card">
          <div className="card-body stack">
            <div
              className={`status-pill ${
                status === "ready"
                  ? "status-success"
                  : status === "checking"
                    ? "status-warning"
                    : "status-danger"
              }`}
              data-testid="microphone-status"
            >
              {status === "ready"
                ? copy.readyStatus
                : status === "checking"
                  ? copy.checkingStatus
                  : copy.unavailableStatus}
            </div>
            <p className="panel-copy">{message}</p>

            <div className="button-row">
              {status === "ready" ? (
                <button
                  className="button button-primary"
                  data-testid="enter-interview"
                  onClick={() => navigate("/interview")}
                  type="button"
                >
                  {copy.enter}
                </button>
              ) : null}
              <button
                className="button button-secondary"
                onClick={() => window.location.reload()}
                type="button"
              >
                {copy.retry}
              </button>
            </div>
          </div>
        </div>

        <aside className="stack">
          <div className="card">
            <div className="card-body">
              <div className="info-list">
                <div className="info-item">
                  <span className="info-label">{copy.mode}</span>
                  <span className="info-value">{copy.modeValue}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.pass}</span>
                  <span className="info-value">{copy.passValue}</span>
                </div>
                <div className="info-item">
                  <span className="info-label">{copy.failure}</span>
                  <span className="info-value">{copy.failureValue}</span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}
