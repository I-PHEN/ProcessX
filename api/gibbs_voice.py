"""Gibbs's live voice as a Vercel Python function. Only /api/tts calls it; the browser never does.

POST {"text": "..."} -> audio/mpeg with X-Audio-Duration
GET                  -> loads the voice and says one fixed line, so a waiting student finds it warm;
                        answers with how long that took
"""

import hmac
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "voice"))
_t0 = time.perf_counter()
from gibbs_speech import model, say  # noqa: E402

IMPORT_MS = round((time.perf_counter() - _t0) * 1000)
MAX_CHARS = 600
WARM_LINE = "Good question. Let me show you."
_calls = 0


def voice_secret() -> str:
    """The site's own setting, or the same sum src/lib/server/gibbsVoice.ts does with the sign-in secret."""
    own = os.environ.get("GIBBS_VOICE_SECRET", "").strip()
    shared = os.environ.get("BETTER_AUTH_SECRET", "").strip()
    if own or not shared:
        return own
    return hmac.new(shared.encode(), b"gibbs-voice", "sha256").hexdigest()


def _refusal(headers) -> tuple[int, str] | None:
    """The public site must have a secret set; a private preview may run without one."""
    secret = voice_secret()
    if not secret:
        return (503, "no voice secret") if os.environ.get("VERCEL_ENV") == "production" else None
    given = headers.get("x-gibbs-voice-secret", "")
    return None if hmac.compare_digest(given.encode(), secret.encode()) else (403, "forbidden")


class handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: bytes, kind: str, extra: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, data: dict) -> None:
        self._send(status, json.dumps(data).encode(), "application/json")

    def do_GET(self) -> None:
        global _calls
        refused = _refusal(self.headers)
        if refused:
            return self._json(refused[0], {"error": refused[1]})
        first, _calls = _calls == 0, _calls + 1
        t = time.perf_counter()
        model()
        load_ms = round((time.perf_counter() - t) * 1000)
        t = time.perf_counter()
        mp3, seconds, _ = say(WARM_LINE)
        self._json(200, {
            "ready": True, "firstCall": first, "importMs": IMPORT_MS, "loadMs": load_ms,
            "speakMs": round((time.perf_counter() - t) * 1000), "audioSec": seconds, "bytes": len(mp3),
        })

    def do_POST(self) -> None:
        global _calls
        refused = _refusal(self.headers)
        if refused:
            return self._json(refused[0], {"error": refused[1]})
        _calls += 1
        try:
            size = int(self.headers.get("content-length", "0"))
            text = json.loads(self.rfile.read(min(size, 8192))).get("text", "")
        except (ValueError, AttributeError):
            return self._json(400, {"error": "send JSON with a text field"})
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARS:
            return self._json(400, {"error": f"text must be 1 to {MAX_CHARS} characters"})
        try:
            mp3, seconds, _ = say(text.strip())
        except Exception as err:  # a line it cannot say must become captions, not a crash
            print(f"voice failed: {type(err).__name__}: {err}", file=sys.stderr)
            return self._json(500, {"error": "could not speak this line"})
        self._send(200, mp3, "audio/mpeg", {"X-Audio-Duration": f"{seconds:.3f}"})

    def log_message(self, *args) -> None:
        pass


if __name__ == "__main__":  # laptop: python api/gibbs_voice.py, with GIBBS_VOICE_URL=http://localhost:8123
    from http.server import HTTPServer

    HTTPServer(("127.0.0.1", 8123), handler).serve_forever()
