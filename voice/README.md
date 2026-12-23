# Gibbs's voice

`gibbs_speech.py` is the only code that speaks. The laptop recorder (`scripts/paradee_say.py`) and the
live server (`api/gibbs_voice.py`) both use it, so a recorded story and a live answer sound the same.

- `paradee_int8.onnx`, `paradee_config.json`: Paradee-8M v1.3 by Sahil Mahendrakar, distilled from
  Kokoro-82M. Apache License 2.0. Unmodified copy of
  https://huggingface.co/sahilmahendrakar/Paradee-8M-v1.3 (code: commit 2de547e of
  https://github.com/sahilmahendrakar/paradee). Kept here so the voice cannot change or vanish.
- Python 3.12 only: `misaki` does not support 3.13.
