from __future__ import annotations

import time
from pathlib import Path

from backend.app.services import local_whisper_asr as asr_module
from backend.app.services.local_whisper_asr import LocalWhisperAsrService
from backend.app.testing.asr_test_utils import generate_dummy_wav


class _FakeSegment:
    def __init__(self, text: str) -> None:
        self.text = text


class _FakeInfo:
    duration = 1.0
    language = "zh"


class _FakeWhisperModel:
    def __init__(self, model_size: str, device: str, compute_type: str, cpu_threads: int = 0) -> None:
        self.model_size = model_size
        self.device = device
        self.compute_type = compute_type
        self.cpu_threads = cpu_threads

    def transcribe(self, *_args, **_kwargs):
        return [_FakeSegment("测试转写")], _FakeInfo()


def run() -> None:
    original_whisper_model = asr_module.WhisperModel
    asr_module.WhisperModel = _FakeWhisperModel
    try:
        service = LocalWhisperAsrService()
        service._discover_cuda12_bin = lambda: None  # type: ignore[method-assign]
        service._settings.whisper_device = "auto"
        service._settings.whisper_model_size = "tiny"
        audio_path = generate_dummy_wav(Path("test-artifacts/asr-tests/service_dummy.wav"))
        created = service.create_task(audio_path)
        deadline = time.time() + 10
        latest = service.get_task(created.task_id)
        while latest.status in {"queued", "running"} and time.time() < deadline:
            time.sleep(0.1)
            latest = service.get_task(created.task_id)
        assert latest.status == "succeeded", latest.model_dump()
        assert latest.text == "测试转写", latest.model_dump()
        assert service._model_device == "cpu", service._model_device
        print("ASR service test passed.")
    finally:
        asr_module.WhisperModel = original_whisper_model


if __name__ == "__main__":
    run()
