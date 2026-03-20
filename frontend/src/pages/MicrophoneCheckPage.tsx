import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getCandidate, getSessionId, setMicReady } from "../lib/session";

type MicrophoneStatus = "checking" | "ready" | "unavailable";

export function MicrophoneCheckPage() {
  const navigate = useNavigate();
  const candidate = getCandidate();
  const sessionId = getSessionId();
  const [status, setStatus] = useState<MicrophoneStatus>("checking");
  const [message, setMessage] = useState("Checking microphone availability...");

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
          setMessage("This browser does not support microphone checks.");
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
          setMessage(
            hasMic
              ? "Microphone check passed. You can enter the interview now."
              : "No usable microphone is available right now.",
          );
        }
      } catch (error) {
        if (!cancelled) {
          setMicReady(false);
          setStatus("unavailable");
          setMessage(
            error instanceof Error
              ? `Microphone unavailable: ${error.message}`
              : "No usable microphone is available right now.",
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
          <span className="eyebrow">Microphone Gate</span>
          <h1 className="headline">Microphone Check</h1>
          <p className="lead">
            {candidate?.name ? `${candidate.name}, ` : ""}
            the system verifies microphone access before enabling the formal interview route.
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
                ? "Microphone ready"
                : status === "checking"
                  ? "Checking microphone"
                  : "Microphone unavailable"}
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
                  Enter interview
                </button>
              ) : null}
              <button
                className="button button-secondary"
                onClick={() => window.location.reload()}
                type="button"
              >
                Re-check
              </button>
            </div>
          </div>
        </div>

        <aside className="stack">
          <div className="card">
            <div className="card-body">
              <div className="info-list">
                <div className="info-item">
                  <span className="info-label">Detection mode</span>
                  <span className="info-value">Permission request + device enumeration</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Pass condition</span>
                  <span className="info-value">At least one audioinput with granted access</span>
                </div>
                <div className="info-item">
                  <span className="info-label">Failure state</span>
                  <span className="info-value">Show that the microphone is unavailable</span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}
