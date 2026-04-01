from __future__ import annotations

import os
import struct
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock
from threading import Thread
from uuid import uuid4

from backend.app.core.config import get_settings
from backend.app.models.schemas import AsrTaskResponse

try:
    from faster_whisper import WhisperModel
except Exception:  # pragma: no cover
    WhisperModel = None  # type: ignore[assignment]


class LocalWhisperAsrService:
    def __init__(self) -> None:
        self._settings = get_settings()
        self._tasks: dict[str, AsrTaskResponse] = {}
        self._lock = Lock()
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="whisper-asr")
        self._model = None
        self._model_device = ""
        self._uploads_dir = Path(self._settings.artifact_dir).resolve() / "asr_uploads"
        self._uploads_dir.mkdir(parents=True, exist_ok=True)

    def create_task(self, audio_path: Path) -> AsrTaskResponse:
        task_id = str(uuid4())
        task = AsrTaskResponse(task_id=task_id, status="queued")
        with self._lock:
            self._tasks[task_id] = task
        print(f"[asr] task queued: {task_id}, file={audio_path}", flush=True)
        self._executor.submit(self._run_task, task_id, audio_path)
        return task

    def get_task(self, task_id: str) -> AsrTaskResponse:
        with self._lock:
            task = self._tasks.get(task_id)
        if task is None:
            return AsrTaskResponse(task_id=task_id, status="failed", error="task_not_found")
        return task

    def save_upload(self, file_bytes: bytes, suffix: str = ".webm") -> Path:
        filename = f"{uuid4()}{suffix}"
        target = self._uploads_dir / filename
        target.write_bytes(file_bytes)
        return target

    def _set_task(self, task_id: str, **kwargs: str) -> None:
        with self._lock:
            task = self._tasks.get(task_id)
            if task is None:
                return
            for key, value in kwargs.items():
                setattr(task, key, value)

    def _get_model(self) -> WhisperModel:
        if WhisperModel is None:
            raise RuntimeError("faster-whisper 未安装，请先 pip install faster-whisper")
        if self._model is None:
            os.environ.setdefault("OMP_NUM_THREADS", "2")
            os.environ.setdefault("MKL_NUM_THREADS", "2")
            configured_device = self._resolve_device(self._settings.whisper_device)
            configured_compute = self._settings.whisper_compute_type
            try:
                print(
                    f"[asr] loading whisper model: size={self._settings.whisper_model_size}, "
                    f"device={configured_device}, compute={configured_compute}",
                    flush=True,
                )
                self._model = WhisperModel(
                    self._settings.whisper_model_size,
                    device=configured_device,
                    compute_type=configured_compute,
                    cpu_threads=2 if configured_device == "cpu" else 0,
                )
                self._model_device = configured_device
            except Exception as exc:
                msg = str(exc)
                cuda_related = any(
                    keyword in msg.lower()
                    for keyword in ["cublas", "cuda", "cudnn", "cannot be loaded"]
                )
                if configured_device in {"auto", "cuda"} and cuda_related:
                    print(
                        "[asr] CUDA runtime unavailable, fallback to CPU int8. "
                        f"original_error={msg}",
                        flush=True,
                    )
                    self._model = WhisperModel(
                        self._settings.whisper_model_size,
                        device="cpu",
                        compute_type="int8",
                        cpu_threads=2,
                    )
                    self._model_device = "cpu"
                else:
                    raise
        return self._model

    def _run_task(self, task_id: str, audio_path: Path) -> None:
        self._set_task(task_id, status="running")
        print(f"[asr] task running: {task_id}", flush=True)
        try:
            model = self._get_model()
            segments, info = model.transcribe(
                str(audio_path),
                language=self._settings.whisper_language,
                vad_filter=self._settings.whisper_vad_filter,
                beam_size=self._settings.whisper_beam_size,
                condition_on_previous_text=False,
            )
            text = "".join(segment.text for segment in segments).strip()
            print(
                f"[asr] task done: {task_id}, duration={info.duration:.2f}s, "
                f"lang={info.language}, text_len={len(text)}, model_device={self._model_device}",
                flush=True,
            )
            self._set_task(task_id, status="succeeded", text=text or "")
        except Exception as exc:
            print(f"[asr] task failed: {task_id}, error={exc}", flush=True)
            self._set_task(task_id, status="failed", error=str(exc))

    def startup_warmup_async(self) -> None:
        thread = Thread(target=self._startup_warmup, name="whisper-warmup", daemon=True)
        thread.start()

    def _startup_warmup(self) -> None:
        print("[asr][warmup] starting model warmup...", flush=True)
        warmup_path = self._uploads_dir / "_warmup.wav"
        try:
            with wave.open(str(warmup_path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(16000)
                silence_frame = struct.pack("<h", 0)
                for _ in range(16000):
                    wf.writeframes(silence_frame)

            model = self._get_model()
            segments, info = model.transcribe(
                str(warmup_path),
                language=self._settings.whisper_language,
                vad_filter=self._settings.whisper_vad_filter,
                beam_size=self._settings.whisper_beam_size,
                condition_on_previous_text=False,
            )
            _ = "".join(segment.text for segment in segments).strip()
            print(
                f"[asr][warmup] done. duration={info.duration:.2f}s model_device={self._model_device}",
                flush=True,
            )
        except Exception as exc:
            print(f"[asr][warmup] failed: {exc}", flush=True)
        finally:
            warmup_path.unlink(missing_ok=True)

    def _resolve_device(self, configured_device: str) -> str:
        if configured_device not in {"auto", "cuda"}:
            return configured_device
        if os.name != "nt":
            return configured_device
        cuda_bin = self._discover_cuda12_bin()
        if cuda_bin is None:
            print(
                "[asr] CUDA 12 runtime not found (missing cublas64_12.dll), force CPU mode.",
                flush=True,
            )
            return "cpu"
        path_items = [p for p in os.environ.get("PATH", "").split(os.pathsep) if p]
        if cuda_bin not in path_items:
            os.environ["PATH"] = cuda_bin + os.pathsep + os.environ.get("PATH", "")
            print(f"[asr] prepended CUDA runtime path: {cuda_bin}", flush=True)
        return configured_device

    def _discover_cuda12_bin(self) -> str | None:
        candidates: list[Path] = []
        env_cuda = os.environ.get("CUDA_PATH")
        if env_cuda:
            candidates.append(Path(env_cuda) / "bin")
        candidates.extend(
            [
                Path("C:/Program Files/NVIDIA GPU Computing Toolkit/CUDA/v12.4/bin"),
                Path("C:/Program Files/NVIDIA GPU Computing Toolkit/CUDA/v12.3/bin"),
                Path("C:/Program Files/NVIDIA GPU Computing Toolkit/CUDA/v12.2/bin"),
                Path("C:/Program Files/NVIDIA GPU Computing Toolkit/CUDA/v12.1/bin"),
                Path("C:/Program Files/NVIDIA GPU Computing Toolkit/CUDA/v12.0/bin"),
            ]
        )
        for bin_dir in candidates:
            dll_path = bin_dir / "cublas64_12.dll"
            if dll_path.exists():
                return str(bin_dir)
        return None


local_whisper_asr_service = LocalWhisperAsrService()
