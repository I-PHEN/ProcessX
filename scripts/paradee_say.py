"""Records lines in Gibbs's voice for generate-guide-audio.ts. Laptop only.

stdin:  {"voice": "am_puck", "lines": [{"text": "...", "file": "out.mp3"}]}
stdout: one JSON line per clip: {"file": "...", "durationSec": 12.3, "words": [["The", 0.4]]}
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "voice"))
from gibbs_speech import say  # noqa: E402

job = json.load(sys.stdin)
for line in job["lines"]:
    mp3, seconds, words = say(line["text"], job["voice"])
    Path(line["file"]).write_bytes(mp3)
    print(json.dumps({"file": line["file"], "durationSec": seconds, "words": words}), flush=True)
