"""Speaks lines in Gibbs's voice with Paradee, for generate-guide-audio.ts. Laptop only.

stdin:  {"voice": "am_puck", "lines": [{"text": "...", "file": "out.wav"}]}
stdout: one JSON line per clip: {"file": "...", "durationSec": 12.3, "words": [["The", 0.4]]}
"""

import json
import sys
import wave

import numpy as np
from paradee import Paradee

RATE = 24000
EDGE_SEC = 0.12  # a breath either side, so steps do not run into each other


def level(samples: np.ndarray) -> tuple[np.ndarray, float]:
    """Trim silence at the ends, then bring every clip to one loudness without clipping.
    Also returns how much later each word now starts (usually negative)."""
    loud = np.flatnonzero(np.abs(samples) > 0.01)
    if loud.size == 0:
        raise ValueError("the clip is silent")
    body = samples[loud[0] : loud[-1] + 1]
    gain = min(0.07 / float(np.sqrt(np.mean(body**2))), 0.97 / float(np.max(np.abs(body))))
    pad = np.zeros(int(EDGE_SEC * RATE), dtype=np.float32)
    return np.concatenate([pad, body * gain, pad]), EDGE_SEC - float(loud[0]) / RATE


def main() -> None:
    job = json.load(sys.stdin)
    speak = Paradee()
    for line in job["lines"]:
        audio, words = speak.with_timestamps(line["text"], voice=job["voice"])
        clip, shift = level(np.asarray(audio, dtype=np.float32).reshape(-1))
        times = [[w, round(max(0.0, start + shift), 3)] for w, start, _ in words]
        with wave.open(line["file"], "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes((np.clip(clip, -1, 1) * 32767).astype("<i2").tobytes())
        print(json.dumps({"file": line["file"], "durationSec": round(len(clip) / RATE, 3), "words": times}), flush=True)


main()
