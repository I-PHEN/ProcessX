/**
 * Blind voice test: the same three Gibbs lines from every service that has a key, at one loudness,
 * under shuffled letters. Listen, pick, then press Reveal. The result is one page, local-voice-test/index.html,
 * which git ignores. A service without a key is skipped; no service ever stands in for another.
 *
 *   bun --env-file=<path to .env.local> scripts/voice-test.ts
 *   bun scripts/voice-test.ts --dry-run     (tones instead of voices: no key, no cost)
 *
 * Paradee (free, 8.5 MB, two male voices) needs no key:
 *   python -m venv local-voice-test/paradee
 *   local-voice-test/paradee/Scripts/python -m pip install git+https://github.com/sahilmahendrakar/paradee
 * To record stories (npm run generate:overview-audio), also install lameenc in that folder.
 * Keys: INWORLD_API_KEY · GOOGLE_API_KEY · AZURE_SPEECH_KEY + AZURE_SPEECH_REGION. Kokoro needs no key:
 *   npm install --prefix local-voice-test/kokoro kokoro-js
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CSTR_OVERVIEW } from '../src/data/cstr/overview';
import { PUMP_OVERVIEW } from '../src/data/pump/overview';
import { replayOverview } from '../src/lib/arena/labOverview';
import { toSpoken } from '../src/lib/audio/spoken';

const OUT = 'local-voice-test';
const KOKORO_ENTRY = path.resolve(OUT, 'kokoro/node_modules/kokoro-js/dist/kokoro.js');
const PARADEE_PYTHON = path.resolve(OUT, 'paradee/Scripts/python.exe');
const env = (k: string, fallback = '') => (process.env[k] ?? '').trim() || fallback;

interface Sound {
  samples: Float32Array;
  rate: number;
}
interface Candidate {
  name: string;
  /** Why it cannot run now; null when it can. */
  missing: () => string | null;
  speak: (text: string) => Promise<Sound>;
}

const lineOf = (steps: Array<{ beatId: string; narration: string }>, id: string): string => {
  const step = steps.find((s) => s.beatId === id);
  if (!step) throw new Error(`No step ${id}`);
  return step.narration;
};
const LINES = [
  { title: 'Units and heat', text: lineOf(replayOverview(CSTR_OVERVIEW, CSTR_OVERVIEW.story), 'stop_04_balance') },
  { title: 'A fault', text: lineOf(replayOverview(PUMP_OVERVIEW, PUMP_OVERVIEW.followUp), 'beat_01_suction') },
  {
    title: 'A live answer',
    text: 'Good question. The leftover propylene oxide goes on to the column because the flash drum has lost its vacuum, so nothing boils off. Want me to bring it back?',
  },
].map((l) => ({ ...l, spoken: toSpoken(l.text) }));

function fromPcm16(buf: Buffer, rate: number): Sound {
  const samples = new Float32Array(Math.floor(buf.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = buf.readInt16LE(i * 2) / 32768;
  return { samples, rate };
}

/** Mono 16-bit WAV, or bare PCM at `fallbackRate`. */
function decode(buf: Buffer, fallbackRate: number): Sound {
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF') return fromPcm16(buf, fallbackRate);
  let rate = fallbackRate;
  for (let at = 12; at + 8 <= buf.length; ) {
    const id = buf.toString('ascii', at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      if (buf.readUInt16LE(at + 10) !== 1 || buf.readUInt16LE(at + 22) !== 16) throw new Error('expected mono 16-bit audio');
      rate = buf.readUInt32LE(at + 12);
    } else if (id === 'data') {
      return fromPcm16(buf.subarray(at + 8, Math.min(buf.length, at + 8 + size)), rate);
    }
    at += 8 + size + (size & 1);
  }
  throw new Error('WAV has no data');
}

/** Same average loudness for every clip: a louder voice always sounds better in a comparison. */
function levelled({ samples, rate }: Sound): Sound {
  let sum = 0;
  let peak = 0;
  for (const s of samples) {
    sum += s * s;
    peak = Math.max(peak, Math.abs(s));
  }
  if (peak === 0) throw new Error('the clip is silent');
  const gain = Math.min(0.05 / Math.sqrt(sum / samples.length), 0.97 / peak);
  return { samples: samples.map((s) => s * gain), rate };
}

function toWav({ samples, rate }: Sound): Buffer {
  const out = Buffer.alloc(44 + samples.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + samples.length * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return out;
}

async function post(url: string, headers: Record<string, string>, body: string): Promise<Response> {
  const res = await fetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}
const needs = (...keys: string[]) => () => {
  const absent = keys.filter((k) => !env(k));
  return absent.length > 0 ? `no ${absent.join(' or ')}` : null;
};
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const INWORLD = { model: env('INWORLD_TTS_MODEL', 'inworld-tts-2'), voice: env('INWORLD_TTS_VOICE', 'Ashley') };
const GEMINI = { model: env('GOOGLE_TTS_MODEL', 'gemini-3.8-flash-tts'), voice: env('GOOGLE_TTS_VOICE', 'Kore') };
const AZURE_VOICE = env('AZURE_TTS_VOICE', 'en-US-AvaNeural');
const KOKORO_VOICE = env('KOKORO_VOICE', 'af_heart');

type KokoroModule = {
  KokoroTTS: {
    from_pretrained: (
      id: string,
      opts: { dtype: string; device: string },
    ) => Promise<{ generate: (text: string, opts: { voice: string }) => Promise<{ audio: Float32Array; sampling_rate: number }> }>;
  };
};
let kokoro: ReturnType<KokoroModule['KokoroTTS']['from_pretrained']> | null = null;

const paradee = (voice: string, about: string): Candidate => ({
  name: `Paradee, free (${voice}, ${about})`,
  missing: () => (fs.existsSync(PARADEE_PYTHON) ? null : 'not installed'),
  speak: async (text) => {
    const file = path.resolve(OUT, 'paradee-clip.wav');
    try {
      execFileSync(PARADEE_PYTHON, ['-m', 'paradee', text, '--voice', voice, '-o', file], { stdio: 'pipe', timeout: 300_000 });
      return decode(fs.readFileSync(file), 24000);
    } finally {
      fs.rmSync(file, { force: true });
    }
  },
});

const SERVICES: Candidate[] = [
  paradee('am_puck', 'American man'),
  paradee('bm_fable', 'British man'),
  {
    name: `Kokoro, free (${KOKORO_VOICE})`,
    missing: () => (fs.existsSync(KOKORO_ENTRY) ? null : 'not installed'),
    speak: async (text) => {
      kokoro ??= (import(pathToFileURL(KOKORO_ENTRY).href) as Promise<KokoroModule>).then((m) =>
        m.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' }),
      );
      const out = await (await kokoro).generate(text, { voice: KOKORO_VOICE });
      return { samples: out.audio, rate: out.sampling_rate };
    },
  },
  {
    name: `Inworld ${INWORLD.model} (${INWORLD.voice})`,
    missing: needs('INWORLD_API_KEY'),
    speak: async (text) => {
      const res = await post(
        'https://api.inworld.ai/tts/v1/voice',
        { Authorization: `Basic ${env('INWORLD_API_KEY')}`, 'Content-Type': 'application/json' },
        JSON.stringify({
          text,
          voiceId: INWORLD.voice,
          modelId: INWORLD.model,
          audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24000 },
        }),
      );
      const { audioContent } = (await res.json()) as { audioContent?: string };
      if (!audioContent) throw new Error('no audio in the reply');
      return decode(Buffer.from(audioContent, 'base64'), 24000);
    },
  },
  {
    name: `Gemini ${GEMINI.model} (${GEMINI.voice})`,
    missing: needs('GOOGLE_API_KEY'),
    speak: async (text) => {
      const res = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI.model)}:generateContent`,
        { 'x-goog-api-key': env('GOOGLE_API_KEY'), 'Content-Type': 'application/json' },
        JSON.stringify({
          contents: [{ parts: [{ text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI.voice } } },
          },
        }),
      );
      const reply = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>;
      };
      const audio = reply.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (!audio?.data) throw new Error('no audio in the reply');
      return decode(Buffer.from(audio.data, 'base64'), Number(/rate=(\d+)/i.exec(audio.mimeType ?? '')?.[1] ?? 24000));
    },
  },
  {
    name: `Azure (${AZURE_VOICE})`,
    missing: needs('AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION'),
    speak: async (text) => {
      const res = await post(
        `https://${env('AZURE_SPEECH_REGION')}.tts.speech.microsoft.com/cognitiveservices/v1`,
        {
          'Ocp-Apim-Subscription-Key': env('AZURE_SPEECH_KEY'),
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
          'User-Agent': 'voice-test',
        },
        `<speak version="1.0" xml:lang="en-US"><voice name="${xml(AZURE_VOICE)}">${xml(text)}</voice></speak>`,
      );
      return decode(Buffer.from(await res.arrayBuffer()), 24000);
    },
  },
];

const tone = (hz: number): Candidate => ({
  name: `Test tone ${hz} Hz`,
  missing: () => null,
  speak: async () => ({ samples: Float32Array.from({ length: 24000 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * hz * i) / 24000)), rate: 24000 }),
});

function page(voices: Array<{ letter: string; name: string; clips: Buffer[] }>): string {
  const key = Buffer.from(JSON.stringify(Object.fromEntries(voices.map((v) => [v.letter, v.name])))).toString('base64');
  const rows = LINES.map(
    (l, i) => `<section><h2>${i + 1}. ${xml(l.title)}</h2><p>${xml(l.text)}</p>${voices
      .map((v) => `<label><b>${v.letter}</b><audio controls preload="metadata" src="data:audio/wav;base64,${v.clips[i].toString('base64')}"></audio></label>`)
      .join('')}</section>`,
  ).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Pick the voice of Gibbs</title>
<style>body{font:16px/1.5 system-ui;max-width:680px;margin:32px auto;padding:0 16px;color:#111;background:#fff}
section{border-top:1px solid #ddd;padding:12px 0}h2{font-size:17px;margin:0}p{color:#444;margin:4px 0 12px}
label{display:flex;gap:12px;align-items:center;margin:8px 0}audio{flex:1}button{font:inherit;padding:10px 18px}</style>
<h1>Pick the voice of Gibbs</h1>
<p>Each letter is the same voice all the way down. Listen for: does it say kilowatts and propylene oxide properly? Does it sound calm and human? Is it the same person in all three?</p>
${rows}
<section><p>Choose your letter first. Then:</p><button id="reveal">Reveal the names</button><ul id="names"></ul></section>
<script>document.getElementById('reveal').onclick=()=>{const k=JSON.parse(atob('${key}'));
document.getElementById('names').replaceChildren(...Object.entries(k).map(([l,n])=>{const li=document.createElement('li');li.textContent=l+': '+n;return li}))}</script></html>`;
}

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const candidates = process.argv.includes('--dry-run') ? [tone(220), tone(330)] : SERVICES;
fs.mkdirSync(OUT, { recursive: true });
fs.rmSync(path.join(OUT, 'index.html'), { force: true });

const done: Array<{ name: string; clips: Buffer[] }> = [];
for (const c of candidates) {
  const why = c.missing();
  if (why) {
    console.log(`- ${c.name}: skipped, ${why}`);
    continue;
  }
  try {
    const clips: Buffer[] = [];
    for (const l of LINES) clips.push(toWav(levelled(await c.speak(l.spoken))));
    done.push({ name: c.name, clips });
    console.log(`✓ ${c.name}: ${clips.length} clips`);
  } catch (err) {
    console.error(`✗ ${c.name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
if (done.length < 2) {
  console.error(`\nOnly ${done.length} voice ready. A blind test needs at least two.`);
  process.exit(1);
}
const voices = shuffled(done).map((v, i) => ({ ...v, letter: String.fromCharCode(65 + i) }));
fs.writeFileSync(path.join(OUT, 'index.html'), page(voices));
console.log(`\nOpen ${path.join(OUT, 'index.html')} and listen before you press Reveal.`);
