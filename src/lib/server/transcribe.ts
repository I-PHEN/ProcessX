/** Turns a spoken question into text. */
import { whyRefused } from '@/lib/gibbs/engine';
import { limitFrom, LIMIT_WORDS, type LimitCode, type Refusal } from '@/lib/gibbs/limits';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
/** Never a "lite" model: on 2026-12-24 one heard "Turn the cooling water" and dropped the amount. */
const MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash'];
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;

const STT_PROMPT = [
  'Transcribe this student question about an industrial machine or plant verbatim as plain text.',
  'Write every word to the very end, with each number and unit.',
  'It may be about a reactor (propylene oxide, glycol, jacket, baffles, runaway), a heat exchanger (fouling, toluene), a pump (cavitation, NPSH), a flash drum (vacuum) or a distillation column.',
  'Watch carefully for distillation terms and equipment tags:',
  'T-101, F-101, FV-101, P-101, P-102, E-101, E-102, E-103, V-101, LV-101, DV-101, SV-101, BV-101, CWV-101, CWV-102, PI-101, PI-102, TI-101, LG-101, LG-102, FI-101, FI-102,',
  'tray 1..20, McCabe-Thiele, Peng-Robinson, Fair flooding, Eduljee weeping, Colburn efficiency, Francis weir,',
  'reflux ratio R, distillate split D/F, q, zF, xD, xB, benzene, toluene, reboiler, condenser, sparger.',
  'Return ONLY the transcribed text (no quotes, no preamble). If silent or unintelligible, return an empty string.',
].join(' ');

export type Heard = { ok: true; transcript: string } | { ok: false; error: string; limit?: LimitCode };

export async function transcribe(audio: Blob, signal: AbortSignal): Promise<Heard> {
  const apiKey = (process.env.GOOGLE_API_KEY ?? '').trim();
  if (!apiKey) return { ok: false, error: 'GOOGLE_API_KEY is not configured' };
  const type = audio.type.split(';')[0].trim().toLowerCase();
  const mimeType = type.startsWith('audio/') ? type : 'audio/webm';
  const body = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [{ text: STT_PROMPT }, { inlineData: { mimeType, data: Buffer.from(await audio.arrayBuffer()).toString('base64') } }],
      },
    ],
    // Thinking spends the same budget, and used to cut the end off a question.
    generationConfig: { temperature: 0, maxOutputTokens: 1024, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
  });

  const refusals: Refusal[] = [];
  for (const model of MODELS) {
    const startedAt = performance.now();
    try {
      const res = await fetch(`${API}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
      });
      if (!res.ok) {
        const detail = whyRefused(await res.text().catch(() => ''));
        console.warn(`[talk] ${model} HTTP ${res.status} ${detail}`);
        refusals.push({ status: res.status, detail });
        continue;
      }
      const payload = (await res.json()) as {
        candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>;
      };
      console.info(`[talk] heard with ${model} in ${Math.round(performance.now() - startedAt)} ms`);
      const best = payload.candidates?.[0];
      // Half a question is worse than none: Gibbs would act on a request nobody made.
      if (best?.finishReason === 'MAX_TOKENS') continue;
      const transcript = (best?.content?.parts ?? []).map((part) => part.text ?? '').join(' ').replace(/\s+/g, ' ').trim();
      return { ok: true, transcript };
    } catch (err) {
      if (signal.aborted) break;
      // Too slow is not out of questions: he may well hear the next one.
      refusals.push({ status: 0, detail: 'too slow' });
      console.warn(`[talk] ${model} ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const limit = limitFrom(refusals);
  if (!limit) return { ok: false, error: 'I could not hear that. Try once more.' };
  return { ok: false, limit, error: limit === 'DAY_LIMIT' ? LIMIT_WORDS.hearDay : LIMIT_WORDS.hearBusy };
}
