"""Speaks lines in Gibbs's voice with Paradee, for generate-guide-audio.ts. Laptop only.

stdin:  {"voice": "am_puck", "lines": [{"text": "...", "file": "out.wav"}]}
stdout: one JSON line per clip: {"file": "...", "durationSec": 12.3}
"""

import json
import sys
import wave

import numpy as np
from paradee import Paradee

RATE = 24000
EDGE_SEC = 0.12  # a breath either side, so steps do not run into each other


def level(samples: np.ndarray) -> np.ndarray:
    """Trim silence at the ends, then bring every clip to one loudness without clipping."""
    loud = np.flatnonzero(np.abs(samples) > 0.01)
    if loud.size == 0:
        raise ValueError("the clip is silent")
    body = samples[loud[0] : loud[-1] + 1]
    gain = min(0.07 / float(np.sqrt(np.mean(body**2))), 0.97 / float(np.max(np.abs(body))))
    pad = np.zeros(int(EDGE_SEC * RATE), dtype=np.float32)
    return np.concatenate([pad, body * gain, pad])


def main() -> None:
    job = json.load(sys.stdin)
    speak = Paradee()
    for line in job["lines"]:
        out = speak(line["text"], voice=job["voice"])
        samples = np.asarray(out[0] if isinstance(out, tuple) else out, dtype=np.float32).reshape(-1)
        clip = level(samples)
        with wave.open(line["file"], "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes((np.clip(clip, -1, 1) * 32767).astype("<i2").tobytes())
        print(json.dumps({"file": line["file"], "durationSec": round(len(clip) / RATE, 3)}), flush=True)


main()
