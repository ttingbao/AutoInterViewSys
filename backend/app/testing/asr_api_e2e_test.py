from __future__ import annotations

import time
from pathlib import Path

import httpx

from backend.app.testing.asr_test_utils import generate_dummy_wav


def run(base_url: str = "http://127.0.0.1:8000") -> None:
    audio_path = generate_dummy_wav(Path("test-artifacts/asr-tests/api_dummy.wav"))
    with httpx.Client(timeout=30.0) as client:
        with audio_path.open("rb") as f:
            create_resp = client.post(
                f"{base_url}/api/asr/tasks",
                files={"file": (audio_path.name, f, "audio/wav")},
            )
        create_resp.raise_for_status()
        payload = create_resp.json()
        task_id = payload["task_id"]
        status = payload["status"]
        deadline = time.time() + 120
        while status in {"queued", "running"} and time.time() < deadline:
            time.sleep(2)
            poll_resp = client.get(f"{base_url}/api/asr/tasks/{task_id}")
            poll_resp.raise_for_status()
            payload = poll_resp.json()
            status = payload["status"]
        assert status == "succeeded", payload
        print(f"ASR API E2E test passed. task_id={task_id}, text_len={len(payload.get('text', ''))}")


if __name__ == "__main__":
    run()
