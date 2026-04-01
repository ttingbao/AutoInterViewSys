import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getCandidate, getSessionId, setMicReady } from "../lib/session";

type MicrophoneStatus = "checking" | "ready" | "unavailable";

const copy = {
  eyebrow: "麦克风入场检查",
  title: "麦克风检测",
  lead: "系统会先确认当前浏览器是否存在可用麦克风，通过后才会进入正式访谈。",
  checkingMessage: "正在检测麦克风可用性...",
  unsupported: "当前浏览器不支持麦克风检测。",
  readyMessage: "麦克风检测通过，可以进入访谈页面。",
  unavailableMessage: "当前没有可用的麦克风设备。",
  unavailablePrefix: "麦克风不可用：",
  readyStatus: "麦克风可用",
  checkingStatus: "检测中",
  unavailableStatus: "麦克风不可用",
  enter: "进入访谈页面",
  retry: "重新检测",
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

      <section className="grid">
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
      </section>
    </main>
  );
}
