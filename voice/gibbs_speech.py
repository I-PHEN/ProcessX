"""Gibbs's one voice: text in, levelled MP3 out. Shared by the recorder and the live server."""

from functools import lru_cache
from pathlib import Path

import lameenc
import numpy as np
from paradee import Paradee

HERE = Path(__file__).parent
VOICES = ("am_puck",)
RATE = 24000
KBPS = 48  # clear speech at about 6 KB a second, so a lab story costs a student under 1 MB
EDGE_SEC = 0.12  # a breath either side, so steps do not run into each other
# Words the voice does not know, spelled the way they sound. Captions keep the real spelling.
RESPELL = {"kilopascals": "killa pascals"}


@lru_cache(maxsize=1)
def model() -> Paradee:
    return Paradee(model_path=str(HERE / "paradee_int8.onnx"), config_path=str(HERE / "paradee_config.json"))


def _level(samples: np.ndarray) -> tuple[np.ndarray, float]:
    """Trim silence at the ends, then bring every clip to one loudness without clipping.
    Also returns how much later each word now starts (usually negative)."""
    loud = np.flatnonzero(np.abs(samples) > 0.01)
    if loud.size == 0:
        raise ValueError("the clip is silent")
    body = samples[loud[0] : loud[-1] + 1]
    gain = min(0.07 / float(np.sqrt(np.mean(body**2))), 0.97 / float(np.max(np.abs(body))))
    pad = np.zeros(int(EDGE_SEC * RATE), dtype=np.float32)
    return np.concatenate([pad, body * gain, pad]), EDGE_SEC - float(loud[0]) / RATE


def _mp3(clip: np.ndarray) -> bytes:
    enc = lameenc.Encoder()
    enc.silence()
    enc.set_channels(1)
    enc.set_in_sample_rate(RATE)
    enc.set_bit_rate(KBPS)
    enc.set_quality(2)
    return bytes(enc.encode((np.clip(clip, -1, 1) * 32767).astype("<i2").tobytes()) + enc.flush())


def say(text: str, voice: str = VOICES[0]) -> tuple[bytes, float, list]:
    """Returns (mp3, seconds, [[word, start second], ...])."""
    if voice not in VOICES:
        raise ValueError(f"unknown voice {voice!r}")
    for word, sound in RESPELL.items():
        text = text.replace(word, sound)
    audio, words = model().with_timestamps(text, voice=voice)
    clip, shift = _level(np.asarray(audio, dtype=np.float32).reshape(-1))
    return _mp3(clip), round(len(clip) / RATE, 3), [[w, round(max(0.0, s + shift), 3)] for w, s, _ in words]
