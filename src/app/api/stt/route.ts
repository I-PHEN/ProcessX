import { GIBBS_MODELS } from '@/lib/distillation/gibbs';
import { checkRateLimit, requestClientKey } from '@/lib/server/rateLimit';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
const STT_PROMPT = [
  'Transcribe this chemical engineering student question verbatim as plain text.',
  'Write every word to the very end, with each number and unit.',
  'It may be about a reactor (propylene oxide, glycol, jacket, baffles, runaway), a heat exchanger (fouling, toluene), a pump (cavitation, NPSH), a flash drum (vacuum) or a distillation column.',
  'Watch carefully for distillation terms and equipment tags:',
  'T-101, F-101, FV-101, P-101, P-102, E-101, E-102, E-103, V-101, LV-101, DV-101, SV-101, BV-101, CWV-101, CWV-102, PI-101, PI-102, TI-101, LG-101, LG-102, FI-101, FI-102,',
  'tray 1..20, McCabe-Thiele, Peng-Robinson, Fair flooding, Eduljee weeping, Colburn efficiency, Francis weir,',
  'reflux ratio R, distillate split D/F, q, zF, xD, xB, benzene, toluene, reboiler, condenser, sparger.',
  'Return ONLY the transcribed text (no quotes, no preamble). If silent or unintelligible, return an empty string.',
].join(' ');

function normalizeMime(rawMime: string | undefined): string {
  const clean = (rawMime ?? 'audio/webm').split(';')[0]?.trim().toLowerCase();
  if (!clean || !clean.startsWith('audio/')) return 'audio/webm';
  return clean;
}

export async function POST(req: Request) {
  const clientKey = requestClientKey(req);
  const dailyQuota = checkRateLimit(`stt:daily:${clientKey}`, 30, 86_400_000);
  if (!dailyQuota.allowed) {
    return Response.json(
      { error: 'Voice transcription daily demo cap reached.', code: 'STT_CAP' },
      { status: 429, headers: { 'Retry-After': String(dailyQuota.retryAfterSeconds) } },
    );
  }

  const burstQuota = checkRateLimit(`stt:burst:${clientKey}`, 12, 60_000);
  if (!burstQuota.allowed) {
    return Response.json(
      { error: 'Voice transcription burst limit reached. Wait a moment.', code: 'STT_BURST' },
      { status: 429, headers: { 'Retry-After': String(burstQuota.retryAfterSeconds) } },
    );
  }

  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) {
    return Response.json({ error: 'GOOGLE_API_KEY is not configured' }, { status: 503 });
  }

  let audioBase64 = '';
  let mimeType = 'audio/webm';
  const contentType = req.headers.get('content-type') ?? '';

  if (contentType.includes('multipart/form-data')) {
    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return Response.json({ error: 'Invalid multipart audio payload' }, { status: 400 });
    }
    const file = formData.get('audio');
    if (!(file instanceof Blob) || file.size === 0) {
      return Response.json({ error: 'Non-empty "audio" file is required' }, { status: 400 });
    }
    if (file.size > MAX_AUDIO_BYTES) {
      return Response.json({ error: 'Audio clip exceeds 2 MB limit' }, { status: 413 });
    }
    const ab = await file.arrayBuffer();
    audioBase64 = Buffer.from(ab).toString('base64');
    mimeType = normalizeMime(file.type);
  } else {
    const bodyRes = await readJsonWithLimit(req, 2_800_000);
    if (!bodyRes.ok) {
      return Response.json({ error: bodyRes.error }, { status: bodyRes.status });
    }
    const data = bodyRes.data as { audioBase64?: unknown; mimeType?: unknown } | null;
    if (typeof data?.audioBase64 !== 'string' || !data.audioBase64.trim()) {
      return Response.json({ error: 'Non-empty "audioBase64" string is required' }, { status: 400 });
    }
    audioBase64 = data.audioBase64.trim();
    const byteLen = Buffer.byteLength(audioBase64, 'base64');
    if (byteLen > MAX_AUDIO_BYTES) {
      return Response.json({ error: 'Audio clip exceeds 2 MB limit' }, { status: 413 });
    }
    mimeType = normalizeMime(typeof data.mimeType === 'string' ? data.mimeType : undefined);
  }

  const modelsToTry = Array.from(new Set([...GIBBS_MODELS, 'gemini-2.5-flash']));
  let lastError = 'Transcription failed';

  for (let i = 0; i < modelsToTry.length; i++) {
    const candidateModel = modelsToTry[i];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(candidateModel)}:generateContent`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: STT_PROMPT },
                { inlineData: { mimeType, data: audioBase64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            // Thinking spends this same budget, and used to cut the end off a question.
            maxOutputTokens: 1024,
            thinkingConfig: candidateModel.startsWith('gemini-2') ? { thinkingBudget: 0 } : { thinkingLevel: 'MINIMAL' },
          },
        }),
        signal: AbortSignal.any([req.signal, AbortSignal.timeout(15_000)]),
      });

      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 260);
        lastError = `STT (${candidateModel}) HTTP ${res.status}: ${detail}`;
        const retryable = res.status === 404 || res.status === 429 || res.status >= 500;
        if (retryable && i < modelsToTry.length - 1) continue;
        return Response.json({ error: lastError }, { status: 503 });
      }

      const payload = (await res.json()) as {
        candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>;
      };
      if (payload.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
        // Half a question is worse than none: Gibbs would act on a request nobody made.
        lastError = `STT (${candidateModel}) stopped before the end`;
        if (i < modelsToTry.length - 1) continue;
        return Response.json({ error: 'I could not hear all of that. Try once more.' }, { status: 503 });
      }
      const transcript = (
        payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join(' ') ?? ''
      )
        .replace(/\s+/g, ' ')
        .trim();

      return Response.json({ transcript });
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Transcription failed';
      if (i === modelsToTry.length - 1 || req.signal.aborted) {
        return Response.json({ error: lastError }, { status: 503 });
      }
    }
  }

  return Response.json({ error: lastError }, { status: 503 });
}
