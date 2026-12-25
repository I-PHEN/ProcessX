import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CSTR_DIRECTOR_SCRIPTS } from '../src/data/cstr/director-scripts';
import { DISTILLATION_DIRECTOR_SCRIPTS } from '../src/data/distillation/director-scripts';
import { HX_DIRECTOR_SCRIPTS } from '../src/data/heat-exchanger/director-scripts';
import { replayOverview } from '../src/lib/arena/labOverview';
import type {
  DirectorScript,
  GuideAudioManifest,
  GuideAudioManifestEntry,
} from '../src/lib/arena/directorTypes';
import { toSpoken } from '../src/lib/audio/spoken';
import { splitIntoNetflixCues } from '../src/lib/audio/subtitleCues';
import { BASELINE_CSTR_INPUT, type CstrInput, type CstrResult } from '../src/lib/cstr/schema';
import { solveCstrSteadyState } from '../src/lib/cstr/solver';
import { BASELINE_INPUT, type DistillationInput, type DistillationResult } from '../src/lib/distillation/schema';
import { solveDistillation } from '../src/lib/distillation/solver';
import { BASELINE_HX_INPUT, type HeatExchangerInput, type HeatExchangerResult } from '../src/lib/heatExchanger/schema';
import { solveHeatExchanger } from '../src/lib/heatExchanger/solver';
import { PLANT_DIRECTOR_SCRIPTS } from '../src/data/plant/director-scripts';
import { BASELINE_PLANT_INPUT, type PlantInput, type PlantResult } from '../src/lib/plant/schema';
import { solvePlant } from '../src/lib/plant/solver';
import { LAB_OVERVIEWS } from '../src/data/labOverviews';
import { baselineStation, POWER_STORY } from '../src/data/power/story';

const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-tts';
const FALLBACK_TTS_MODEL = 'gemini-2.5-flash-preview-tts';
const DEFAULT_TTS_VOICE = 'Kore';
const TARGET_SAMPLE_RATE = 16000;

function loadEnvLocalIfNeeded(): void {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

interface DecodedPcm {
  pcm: Buffer;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
}

function decodeWavToPcm(buf: Buffer, fallbackSampleRate = 24000): DecodedPcm {
  if (
    buf.length >= 44 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    let channels = 1;
    let sampleRate = fallbackSampleRate;
    let bitsPerSample = 16;
    let offset = 12;

    while (offset + 8 <= buf.length) {
      const id = buf.subarray(offset, offset + 4).toString('ascii');
      const size = buf.readUInt32LE(offset + 4);
      const dataStart = offset + 8;
      if (id === 'fmt ' && size >= 16 && dataStart + 16 <= buf.length) {
        channels = buf.readUInt16LE(dataStart + 2);
        sampleRate = buf.readUInt32LE(dataStart + 4);
        bitsPerSample = buf.readUInt16LE(dataStart + 14);
      } else if (id === 'data') {
        const end = Math.min(buf.length, dataStart + size);
        return {
          pcm: buf.subarray(dataStart, end),
          sampleRate,
          channels,
          bitsPerSample,
        };
      }
      offset = dataStart + size + (size & 1);
    }
    return {
      pcm: buf.subarray(44),
      sampleRate,
      channels,
      bitsPerSample,
    };
  }

  return {
    pcm: buf,
    sampleRate: fallbackSampleRate,
    channels: 1,
    bitsPerSample: 16,
  };
}

function downsampleMono16(decoded: DecodedPcm, targetRate = TARGET_SAMPLE_RATE): {
  pcm: Buffer;
  sampleRate: number;
  durationSec: number;
} {
  if (decoded.bitsPerSample !== 16) {
    throw new Error(`Unsupported bitsPerSample=${decoded.bitsPerSample}; expected 16-bit PCM.`);
  }
  const ch = Math.max(1, decoded.channels);
  const srcRate = Math.max(8000, decoded.sampleRate);
  const bytesPerFrame = ch * 2;
  const totalSrcFrames = Math.floor(decoded.pcm.length / bytesPerFrame);
  if (totalSrcFrames <= 0) {
    throw new Error('Decoded PCM buffer contained 0 audio frames.');
  }

  // Mix down to mono 16-bit samples first
  const mono = new Int16Array(totalSrcFrames);
  for (let i = 0; i < totalSrcFrames; i++) {
    let acc = 0;
    for (let c = 0; c < ch; c++) {
      acc += decoded.pcm.readInt16LE((i * ch + c) * 2);
    }
    mono[i] = Math.max(-32768, Math.min(32767, Math.round(acc / ch)));
  }

  if (srcRate === targetRate) {
    const out = Buffer.alloc(totalSrcFrames * 2);
    for (let i = 0; i < totalSrcFrames; i++) {
      out.writeInt16LE(mono[i], i * 2);
    }
    return { pcm: out, sampleRate: targetRate, durationSec: totalSrcFrames / targetRate };
  }

  const ratio = srcRate / targetRate;
  const dstFrames = Math.max(1, Math.round(totalSrcFrames / ratio));
  const out = Buffer.alloc(dstFrames * 2);
  for (let j = 0; j < dstFrames; j++) {
    const srcPos = j * ratio;
    const i0 = Math.min(totalSrcFrames - 1, Math.floor(srcPos));
    const i1 = Math.min(totalSrcFrames - 1, i0 + 1);
    const frac = srcPos - i0;
    const sample = Math.round(mono[i0] * (1 - frac) + mono[i1] * frac);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, sample)), j * 2);
  }

  return {
    pcm: out,
    sampleRate: targetRate,
    durationSec: dstFrames / targetRate,
  };
}

function wrapPcmAsWav(pcm: Buffer, sampleRate = TARGET_SAMPLE_RATE): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesizeStudioWav(
  spoken: string,
  apiKey: string,
  models: string[],
  voice: string,
): Promise<{ wav: Buffer; durationSec: number; modelUsed: string }> {
  let lastError = 'Unknown TTS failure';

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: spoken }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: voice },
                },
              },
            },
          }),
          signal: AbortSignal.timeout(90_000),
        });
      } catch (err) {
        lastError = `Request to ${model} failed: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`;
        console.log(`⏳ ${lastError}${attempt === 0 ? '; retrying in 5s...' : '; trying next model'}`);
        if (attempt === 0) await new Promise((r) => setTimeout(r, 5000));
        continue;
      }

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        lastError = `HTTP ${res.status} from ${model}: ${detail.slice(0, 1200)}`;
        const retryMatch = /"retryDelay":\s*"(\d+)s"/i.exec(detail);
        const isDailyLimit = /PerDay|Daily/i.test(detail);
        if (res.status === 429 && !isDailyLimit && attempt === 0) {
          const waitSec = retryMatch ? Math.min(65, Number.parseInt(retryMatch[1], 10) + 2) : 22;
          console.log(`⏳ Rate-limited (RPM) on ${model}; waiting ${waitSec}s before retry...`);
          await new Promise((r) => setTimeout(r, waitSec * 1000));
          continue;
        }
        break;
      }

      let payload: {
        candidates?: Array<{
          content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
        }>;
      };
      try {
        payload = (await res.json()) as typeof payload;
      } catch (err) {
        lastError = `Reading response from ${model} failed: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`;
        console.log(`⏳ ${lastError}${attempt === 0 ? '; retrying in 5s...' : '; trying next model'}`);
        if (attempt === 0) await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      const inline = payload.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (!inline?.data) {
        lastError = `Empty inline audio from ${model}`;
        break;
      }

      const rawBuf = Buffer.from(inline.data, 'base64');
      const mime = inline.mimeType ?? 'audio/wav';
      const rateMatch = /rate=(\d+)/i.exec(mime);
      const rateHint = rateMatch ? Number.parseInt(rateMatch[1], 10) : 24000;
      const isWavOrPcm =
        /wav|wave|pcm|l16/i.test(mime) ||
        (rawBuf.length >= 4 && rawBuf.subarray(0, 4).toString('ascii') === 'RIFF');

      if (!isWavOrPcm) {
        lastError = `Unexpected audio mimeType "${mime}" from ${model}`;
        break;
      }

      const decoded = decodeWavToPcm(rawBuf, Number.isFinite(rateHint) && rateHint > 0 ? rateHint : 24000);
      const downsampled = downsampleMono16(decoded, TARGET_SAMPLE_RATE);
      const wav = wrapPcmAsWav(downsampled.pcm, downsampled.sampleRate);
      return {
        wav,
        durationSec: Number(downsampled.durationSec.toFixed(3)),
        modelUsed: model,
      };
    }
  }

  throw new Error(`Gemini TTS failed across models (${models.join(', ')}): ${lastError}`);
}

async function synthesizeTargetSet<TInput extends object, TResult>(opts: {
  label: string;
  scripts: DirectorScript<TInput, TResult>[];
  baseline: TInput;
  solve: (inp: TInput) => TResult;
  manifestPath: string;
  audioUrlBase: string;
  diskBaseParts: string[];
  manifestOnly: boolean;
  force: boolean;
  apiKey: string;
  models: string[];
  voice: string;
}): Promise<void> {
  const existing: GuideAudioManifest | null = fs.existsSync(opts.manifestPath)
    ? (JSON.parse(fs.readFileSync(opts.manifestPath, 'utf8')) as GuideAudioManifest)
    : null;

  const nextBeats: Record<string, GuideAudioManifestEntry> = {};
  let modelUsedOverall = existing?.model || opts.models[0];
  let synthesizedCount = 0;
  let reusedCount = 0;
  let captionOnlyCount = 0;
  let quotaExhausted = false;

  for (const script of opts.scripts) {
    let runningInput: TInput = { ...opts.baseline };
    let prevResult: TResult | null = null;

    for (const beat of script.beats) {
      if (beat.inputPatch) {
        runningInput = { ...runningInput, ...beat.inputPatch };
      }
      const result = opts.solve(runningInput);
      const narration = beat.buildNarration({ result, prevResult });
      prevResult = result;

      const spoken = toSpoken(narration);
      const textHash = createHash('sha256').update(`${opts.voice}:${spoken}`).digest('hex').slice(0, 16);
      const key = beat.audioKey ?? `${script.id}/${beat.id}`;
      const relUrl = `${opts.audioUrlBase}/${script.id}/${beat.id}.wav`;
      const diskPath = path.join(process.cwd(), ...opts.diskBaseParts, script.id, `${beat.id}.wav`);

      // Words changed since this WAV was recorded: drop it, or it would be re-indexed as if it matched.
      const recorded = existing?.beats?.[key];
      if (recorded && recorded.textHash !== textHash && fs.existsSync(diskPath)) fs.rmSync(diskPath);

      if (opts.manifestOnly) {
        const cues = splitIntoNetflixCues(narration);
        const durationSec = cues.length > 0 ? cues[cues.length - 1].endSec : 4.0;
        nextBeats[key] = {
          audioUrl: null,
          durationSec: Number(durationSec.toFixed(3)),
          textHash,
          narration,
          cues,
        };
        continue;
      }

      const prevEntry = existing?.beats?.[key];
      if (!opts.force && prevEntry && prevEntry.textHash === textHash && prevEntry.audioUrl && fs.existsSync(diskPath)) {
        nextBeats[key] = prevEntry;
        reusedCount++;
        console.log(`↷ [${opts.label}] Reused cached beat ${key} (${prevEntry.durationSec.toFixed(2)}s)`);
        continue;
      }

      if (!opts.force && fs.existsSync(diskPath)) {
        const diskBuf = fs.readFileSync(diskPath);
        const decodedDisk = decodeWavToPcm(diskBuf, TARGET_SAMPLE_RATE);
        const diskDur = Number((decodedDisk.pcm.length / 2 / decodedDisk.sampleRate).toFixed(3));
        if (diskDur > 0.5) {
          const cues = splitIntoNetflixCues(narration, diskDur);
          nextBeats[key] = {
            audioUrl: relUrl,
            durationSec: diskDur,
            textHash,
            narration,
            cues,
          };
          reusedCount++;
          console.log(`↷ [${opts.label}] Indexed existing WAV ${key} (${diskDur.toFixed(2)}s)`);
          continue;
        }
      }

      if (quotaExhausted) {
        const cues = splitIntoNetflixCues(narration);
        const durationSec = cues.length > 0 ? cues[cues.length - 1].endSec : 4.2;
        nextBeats[key] = {
          audioUrl: null,
          durationSec: Number(durationSec.toFixed(3)),
          textHash,
          narration,
          cues,
        };
        captionOnlyCount++;
        console.log(`CC [${opts.label}] Caption-only fallback for ${key} (${durationSec.toFixed(2)}s)`);
        continue;
      }

      console.log(`[${opts.label}] Generating ${key} ...`);
      try {
        const { wav, durationSec, modelUsed } = await synthesizeStudioWav(
          spoken,
          opts.apiKey,
          opts.models,
          opts.voice,
        );
        modelUsedOverall = modelUsed;

        fs.mkdirSync(path.dirname(diskPath), { recursive: true });
        fs.writeFileSync(diskPath, wav);

        const cues = splitIntoNetflixCues(narration, durationSec);
        nextBeats[key] = {
          audioUrl: relUrl,
          durationSec,
          textHash,
          narration,
          cues,
        };
        synthesizedCount++;
        // Persist manifest incrementally after each newly generated WAV
        fs.mkdirSync(path.dirname(opts.manifestPath), { recursive: true });
        fs.writeFileSync(
          opts.manifestPath,
          `${JSON.stringify({ generatedAt: new Date().toISOString(), voice: opts.voice, model: modelUsedOverall, beats: nextBeats }, null, 2)}\n`,
          'utf8',
        );
        console.log(`✓ [${opts.label}] Wrote ${relUrl} (${(wav.length / 1024).toFixed(1)} KB, ${durationSec.toFixed(2)}s via ${modelUsed})`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
          quotaExhausted = true;
          console.warn(
            `\n⚠ [${opts.label}] Gemini TTS daily quota reached at ${key}. Saving remaining beats as synced Netflix caption timings (re-run later to top up WAVs).`,
          );
          const cues = splitIntoNetflixCues(narration);
          const durationSec = cues.length > 0 ? cues[cues.length - 1].endSec : 4.2;
          nextBeats[key] = {
            audioUrl: null,
            durationSec: Number(durationSec.toFixed(3)),
            textHash,
            narration,
            cues,
          };
          captionOnlyCount++;
          continue;
        }
        throw err;
      }
    }
  }

  const manifest: GuideAudioManifest = {
    generatedAt: new Date().toISOString(),
    voice: opts.voice,
    model: modelUsedOverall,
    beats: nextBeats,
  };

  fs.mkdirSync(path.dirname(opts.manifestPath), { recursive: true });
  fs.writeFileSync(opts.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(
    `\n✓ [${opts.label}] Guide audio manifest saved (${Object.keys(nextBeats).length} beats: ${synthesizedCount} generated, ${reusedCount} reused, ${captionOnlyCount} caption-only).`,
  );
}

async function main() {
  loadEnvLocalIfNeeded();

  const rawArgs = process.argv.slice(2);
  const args = new Set(rawArgs);
  const manifestOnly = args.has('--manifest-only');
  const force = args.has('--force');
  const eqArg = rawArgs.find((a) => a.startsWith('--equipment='))?.split('=')[1] ?? 'all';

  const envModel = (process.env.GOOGLE_TTS_MODEL ?? DEFAULT_TTS_MODEL).trim() || DEFAULT_TTS_MODEL;
  const models = Array.from(new Set([envModel, FALLBACK_TTS_MODEL]));
  const voice = (process.env.GOOGLE_TTS_VOICE ?? DEFAULT_TTS_VOICE).trim() || DEFAULT_TTS_VOICE;
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();

  const storiesOnly = eqArg.startsWith('overview') || eqArg === 'plant' || eqArg === 'power';
  if (!manifestOnly && !storiesOnly && !apiKey) {
    throw new Error('GOOGLE_API_KEY is missing in environment / .env.local');
  }

  if (eqArg === 'distillation' || eqArg === 'all') {
    await synthesizeTargetSet<DistillationInput, DistillationResult>({
      label: 'T-101',
      scripts: DISTILLATION_DIRECTOR_SCRIPTS,
      baseline: BASELINE_INPUT,
      solve: solveDistillation,
      manifestPath: path.join(process.cwd(), 'src', 'data', 'distillation', 'guide-audio-manifest.json'),
      audioUrlBase: '/audio/guide',
      diskBaseParts: ['public', 'audio', 'guide'],
      manifestOnly,
      force,
      apiKey,
      models,
      voice,
    });
  }

  if (eqArg === 'heat-exchanger' || eqArg === 'all') {
    await synthesizeTargetSet<HeatExchangerInput, HeatExchangerResult>({
      label: 'E-100',
      scripts: HX_DIRECTOR_SCRIPTS,
      baseline: BASELINE_HX_INPUT,
      solve: solveHeatExchanger,
      manifestPath: path.join(process.cwd(), 'src', 'data', 'heat-exchanger', 'guide-audio-manifest.json'),
      audioUrlBase: '/audio/guide-hx',
      diskBaseParts: ['public', 'audio', 'guide-hx'],
      manifestOnly,
      force,
      apiKey,
      models,
      voice,
    });
  }

  if (eqArg === 'cstr' || eqArg === 'all') {
    await synthesizeTargetSet<CstrInput, CstrResult>({
      label: 'R-100',
      scripts: CSTR_DIRECTOR_SCRIPTS,
      baseline: BASELINE_CSTR_INPUT,
      solve: solveCstrSteadyState,
      manifestPath: path.join(process.cwd(), 'src', 'data', 'cstr', 'guide-audio-manifest.json'),
      audioUrlBase: '/audio/guide-cstr',
      diskBaseParts: ['public', 'audio', 'guide-cstr'],
      manifestOnly,
      force,
      apiKey,
      models,
      voice,
    });
  }

  if (eqArg === 'plant' || eqArg === 'all') {
    recordStory({
      label: 'Plant',
      urlDir: 'plant',
      manifestPath: path.resolve('src', 'data', 'plant', 'guide-audio-manifest.json'),
      steps: PLANT_DIRECTOR_SCRIPTS.flatMap((script) => {
        // As the engine plays it: each step changes the plant the one before left behind.
        let input: PlantInput = { ...BASELINE_PLANT_INPUT };
        let prev: PlantResult | null = null;
        return script.beats.map((beat) => {
          input = { ...input, ...beat.inputPatch };
          const result = solvePlant(input);
          const narration = beat.buildNarration({ result, prevResult: prev });
          prev = result;
          return { key: `${script.id}/${beat.id}`, narration, spotlights: [] };
        });
      }),
      manifestOnly,
      force,
    });
  }

  if (eqArg === 'power' || eqArg === 'all') {
    recordStory({
      label: 'Power station',
      urlDir: 'power',
      manifestPath: path.resolve('src', 'data', 'power', 'story-audio-manifest.json'),
      steps: POWER_STORY.beats.map((b) => ({ key: `${POWER_STORY.id}/${b.id}`, narration: b.buildNarration({ result: baselineStation(), prevResult: null }), spotlights: [] })),
      manifestOnly,
      force,
    });
  }

  for (const { dataDir, overview } of LAB_OVERVIEWS) {
    if (eqArg !== 'all' && eqArg !== 'overviews' && eqArg !== `overview-${dataDir}`) continue;
    recordStory({
      label: overview.tag,
      urlDir: dataDir,
      manifestPath: path.resolve('src', 'data', dataDir, 'overview-audio-manifest.json'),
      steps: [overview.story, overview.followUp].flatMap((script) =>
        replayOverview(overview, script).map((s) => ({
          key: `${script.id}/${s.beatId}`,
          narration: s.narration,
          spotlights: script.beats.find((b) => b.id === s.beatId)?.spotlights ?? [],
        })),
      ),
      manifestOnly,
      force,
    });
  }
}

/** Gibbs's one voice for the lab stories. Runs on the laptop from the Paradee test folder. */
const STORY_VOICE = 'am_puck';
const STORY_MODEL = 'paradee-8m-v1.3';
/** Git-ignored, so another worktree can point at the one install with PARADEE_DIR. */
const PARADEE_DIR = path.resolve(process.env.PARADEE_DIR ?? 'local-voice-test/paradee');

interface SpokenClip {
  file: string;
  durationSec: number;
  /** Each word as the voice said it, and when it starts. */
  words: Array<[string, number]>;
}

/** When each phrase starts in the recording, in order. A phrase the voice never says is an error. */
function whenSpoken(phrases: string[], words: SpokenClip['words']): number[] {
  const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const said = words.map(([w]) => plain(w));
  let from = 0;
  return phrases.map((phrase) => {
    const want = toSpoken(phrase).split(/[\s-]+/).map(plain).filter(Boolean).slice(0, 3);
    for (let i = from; i < said.length; i++) {
      if (!want.every((w, k) => said[i + k] === w)) continue;
      from = i + 1;
      return words[i][1];
    }
    throw new Error(`"${phrase}" was not found in what the voice said: ${said.slice(from, from + 12).join(' ')}`);
  });
}

/**
 * Records one story. Only steps whose words changed are spoken again, so a recording can never
 * drift from its caption. Captions are timed to the real clip length.
 */
function recordStory({
  label,
  urlDir,
  manifestPath,
  steps: told,
  ...opts
}: {
  label: string;
  urlDir: string;
  manifestPath: string;
  steps: Array<{ key: string; narration: string; spotlights: ReadonlyArray<{ phrase: string }> }>;
  manifestOnly: boolean;
  force: boolean;
}): void {
  const old = fs.existsSync(manifestPath) ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as GuideAudioManifest) : null;
  const steps = told.map((s) => {
    const spoken = toSpoken(s.narration);
    const url = `/audio/${STORY_VOICE}/${urlDir}/${s.key}.mp3`;
    return {
      ...s,
      spoken,
      url,
      file: path.resolve('public', url.slice(1)),
      textHash: createHash('sha256').update(`${STORY_VOICE}:${spoken}`).digest('hex').slice(0, 16),
    };
  });
  const kept = (s: (typeof steps)[number]): GuideAudioManifestEntry | null => {
    const e = old?.beats[s.key];
    return !opts.force && e?.textHash === s.textHash && e.audioUrl === s.url && fs.existsSync(s.file) ? e : null;
  };
  const todo = opts.manifestOnly ? [] : steps.filter((s) => !kept(s));
  const clips = new Map<string, SpokenClip>();
  if (todo.length > 0) {
    const python = path.join(PARADEE_DIR, 'Scripts', 'python.exe');
    if (!fs.existsSync(python)) throw new Error('Paradee is not installed: see the top of scripts/voice-test.ts');
    for (const s of todo) fs.mkdirSync(path.dirname(s.file), { recursive: true });
    const out = execFileSync(python, ['scripts/paradee_say.py'], {
      input: JSON.stringify({ voice: STORY_VOICE, lines: todo.map((s) => ({ text: s.spoken, file: s.file })) }),
      env: { ...process.env, PYTHONUTF8: '1', HF_HOME: path.join(PARADEE_DIR, 'models'), HF_HUB_OFFLINE: '1' },
      stdio: ['pipe', 'pipe', 'inherit'],
      maxBuffer: 1 << 20,
    }).toString('utf8');
    for (const line of out.split(/\r?\n/).filter((l) => l.startsWith('{'))) {
      const clip = JSON.parse(line) as SpokenClip;
      clips.set(clip.file, clip);
    }
  }
  const beats: Record<string, GuideAudioManifestEntry> = {};
  for (const s of steps) {
    const before = kept(s);
    const clip = clips.get(s.file);
    if (before) {
      beats[s.key] = before;
    } else if (clip) {
      const cues = splitIntoNetflixCues(s.narration, clip.durationSec);
      const starts = whenSpoken(cues.map((c) => c.lines.join(' ')), clip.words);
      beats[s.key] = {
        audioUrl: s.url,
        durationSec: clip.durationSec,
        textHash: s.textHash,
        narration: s.narration,
        cues: cues.map((c, i) => ({ ...c, startSec: i === 0 ? 0 : starts[i], endSec: starts[i + 1] ?? clip.durationSec })),
        ...(s.spotlights.length > 0 ? { spotSec: whenSpoken(s.spotlights.map((x) => x.phrase), clip.words) } : {}),
      };
    } else {
      if (fs.existsSync(s.file)) fs.rmSync(s.file);
      const cues = splitIntoNetflixCues(s.narration);
      beats[s.key] = { audioUrl: null, durationSec: Number((cues.at(-1)?.endSec ?? 4).toFixed(3)), textHash: s.textHash, narration: s.narration, cues };
    }
  }
  const manifest: GuideAudioManifest = { generatedAt: new Date().toISOString(), voice: STORY_VOICE, model: STORY_MODEL, beats };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const total = Object.values(beats).reduce((n, b) => n + b.durationSec, 0);
  console.log(`✓ [${label} story] ${clips.size} recorded, ${steps.length - todo.length} kept, ${total.toFixed(0)} s in all`);
}

main().catch((err) => {
  console.error('[generate-guide-audio] FAILED:', err);
  process.exit(1);
});
