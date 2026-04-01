from __future__ import annotations

import math
import struct
import wave
from pathlib import Path


def generate_dummy_wav(path: Path, seconds: float = 1.2, sample_rate: int = 16000) -> Path:
    frames = int(seconds * sample_rate)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        for i in range(frames):
            value = int(5000 * math.sin(2 * math.pi * 440 * i / sample_rate))
            wf.writeframes(struct.pack("<h", value))
    return path
