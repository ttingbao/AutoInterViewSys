import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { getCandidate, getInputDeviceId, getSessionId, setInputDeviceId, setMicReady } from "../lib/session";

type MicrophoneStatus = "checking" | "ready" | "unavailable";
type InputDevice = { deviceId: string; label: string };

const copy = {
  eyebrow: "麦克风入场检查",
  title: "麦克风检测",
  lead: "系统会先确认当前浏览器是否存在可用麦克风，通过后才会开放正式访谈入口。",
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
  inputDevice: "输入设备",
  volume: "实时音量",
  noDevice: "未检测到输入设备",
};

function getVolumeLevel(analyser: AnalyserNode, dataArray: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(dataArray);
  let sumSquares = 0;
  for (let i = 0; i < dataArray.length; i += 1) {
    const normalized = (dataArray[i] - 128) / 128;
    sumSquares += normalized * normalized;
  }
  const rms = Math.sqrt(sumSquares / dataArray.length);
  return Math.min(100, Math.round(rms * 180));
}

export function MicrophoneCheckPage() {
  const navigate = useNavigate();
  const candidate = getCandidate();
  const sessionId = getSessionId();
  const [status, setStatus] = useState<MicrophoneStatus>("checking");
  const [message, setMessage] = useState(copy.checkingMessage);
  const [devices, setDevices] = useState<InputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [volume, setVolume] = useState(0);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!sessionId) {
      navigate("/");
      return;
    }
    let cancelled = false;

    async function initMicrophone() {
      if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
        if (!cancelled) {
          setMicReady(false);
          setStatus("unavailable");
          setMessage(copy.unsupported);
        }
        return;
      }

      try {
        const initialStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        initialStream.getTracks().forEach((track) => track.stop());
        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const inputDevices = allDevices
          .filter((device) => device.kind === "audioinput")
          .map((device, index) => ({
            deviceId: device.deviceId,
            label: device.label || `麦克风 ${index + 1}`,
          }));
        if (cancelled) return;
        setDevices(inputDevices);
        if (inputDevices.length === 0) {
          setMicReady(false);
          setStatus("unavailable");
          setMessage(copy.unavailableMessage);
          return;
        }
        const cached = getInputDeviceId();
        const activeDeviceId = inputDevices.some((d) => d.deviceId === cached)
          ? (cached as string)
          : inputDevices[0].deviceId;
        setSelectedDeviceId(activeDeviceId);
        setInputDeviceId(activeDeviceId);
        setMicReady(true);
        setStatus("ready");
        setMessage(copy.readyMessage);
      } catch (error) {
        if (!cancelled) {
          setMicReady(false);
          setStatus("unavailable");
          setMessage(error instanceof Error ? `${copy.unavailablePrefix}${error.message}` : copy.unavailableMessage);
        }
      }
    }

    initMicrophone();
    return () => {
      cancelled = true;
    };
  }, [navigate, sessionId]);

  useEffect(() => {
    let disposed = false;
    async function startMeter() {
      if (!selectedDeviceId || status !== "ready" || !navigator.mediaDevices?.getUserMedia) return;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: selectedDeviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);
      const dataArray = new Uint8Array(new ArrayBuffer(analyser.fftSize));

      const tick = () => {
        setVolume(getVolumeLevel(analyser, dataArray));
        rafRef.current = requestAnimationFrame(tick);
      };
      tick();

      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        stream.getTracks().forEach((t) => t.stop());
        audioContext.close().catch(() => {});
      };
    }

    let cleanup: (() => void) | undefined;
    startMeter()
      .then((fn) => {
        cleanup = fn;
      })
      .catch(() => {
        setVolume(0);
      });
    return () => {
      disposed = true;
      cleanup?.();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [selectedDeviceId, status]);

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
                status === "ready" ? "status-success" : status === "checking" ? "status-warning" : "status-danger"
              }`}
              data-testid="microphone-status"
            >
              {status === "ready" ? copy.readyStatus : status === "checking" ? copy.checkingStatus : copy.unavailableStatus}
            </div>
            <p className="panel-copy">{message}</p>

            <div className="field">
              <label htmlFor="input-device">{copy.inputDevice}</label>
              <select
                id="input-device"
                data-testid="input-device-select"
                value={selectedDeviceId}
                onChange={(event) => {
                  setSelectedDeviceId(event.target.value);
                  setInputDeviceId(event.target.value);
                }}
                disabled={devices.length === 0}
              >
                {devices.length === 0 ? <option value="">{copy.noDevice}</option> : null}
                {devices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>{copy.volume}</label>
              <div className="volume-track">
                <div className="volume-fill" style={{ width: `${volume}%` }} />
              </div>
            </div>

            <div className="button-row">
              {status === "ready" ? (
                <button className="button button-primary" data-testid="enter-interview" onClick={() => navigate("/interview")} type="button">
                  {copy.enter}
                </button>
              ) : null}
              <button className="button button-secondary" onClick={() => window.location.reload()} type="button">
                {copy.retry}
              </button>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
