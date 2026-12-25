/**
 * One answer from Gibbs, as a stream: his words, what he does on the stage, and his voice attached,
 * so the browser never has to come back for the sound. Shared by written questions (/api/tutor) and
 * spoken ones (/api/talk).
 */
import type { z } from 'zod';
import { CstrGibbsRequestSchema, streamCstrGibbsTurn } from '@/lib/cstr/gibbs';
import { GibbsRequestSchema, streamGibbsTurn } from '@/lib/distillation/gibbs';
import { type GibbsExtras, isGibbsConfigured } from '@/lib/gibbs/engine';
import { LearnerProfileSchema } from '@/lib/gibbs/learner';
import { getUniversalGibbsHandler } from '@/lib/machine/registry';
import { FlashGibbsRequestSchema, streamFlashGibbsTurn } from '@/lib/flash/gibbs';
import { HxGibbsRequestSchema, streamHxGibbsTurn } from '@/lib/heatExchanger/gibbs';
import { PlantGibbsRequestSchema, streamPlantGibbsTurn } from '@/lib/plant/gibbs';
import { POWER_GIBBS } from '@/lib/power/gibbs';
import { PumpGibbsRequestSchema, streamPumpGibbsTurn } from '@/lib/pump/gibbs';
import { extractCompletedSentences } from '@/lib/audio/subtitleCues';
import { limitCodeOf, nextAllowanceAt } from '@/lib/gibbs/limits';
import { checkRateLimitDurable, giveBackRateLimit } from '@/lib/server/rateLimit';
import { speakSentence } from '@/lib/server/replyVoice';

const DAILY_TURNS = 20;
const BURST_TURNS = 8;

type StreamEvent = { type: string; [key: string]: unknown };
type Emit = (ev: StreamEvent) => void;

interface UnitHandler {
  label: string;
  schema: z.ZodTypeAny;
  run: (data: never, emit: never, signal: AbortSignal, extras: GibbsExtras) => Promise<void>;
}

const HANDLERS: Record<string, UnitHandler> = {
  plant: {
    label: 'connected plant',
    schema: PlantGibbsRequestSchema,
    run: streamPlantGibbsTurn as UnitHandler['run'],
  },
  power: {
    label: 'power station',
    schema: POWER_GIBBS.schema,
    run: POWER_GIBBS.run as UnitHandler['run'],
  },
  pump: {
    label: 'P-100',
    schema: PumpGibbsRequestSchema,
    run: streamPumpGibbsTurn as UnitHandler['run'],
  },
  'flash-drum': {
    label: 'V-102',
    schema: FlashGibbsRequestSchema,
    run: streamFlashGibbsTurn as UnitHandler['run'],
  },
  cstr: {
    label: 'R-100',
    schema: CstrGibbsRequestSchema,
    run: streamCstrGibbsTurn as UnitHandler['run'],
  },
  'heat-exchanger': {
    label: 'E-100',
    schema: HxGibbsRequestSchema,
    run: streamHxGibbsTurn as UnitHandler['run'],
  },
  distillation: {
    label: 'T-101',
    schema: GibbsRequestSchema,
    run: streamGibbsTurn as UnitHandler['run'],
  },
};

/** Counts one question. Null means go ahead; otherwise the reply that says why not. */
export async function countQuestion(quotaKey: string): Promise<Response | null> {
  const dailyQuota = await checkRateLimitDurable(`tutor:daily:${quotaKey}`, DAILY_TURNS, 86_400_000);
  if (!dailyQuota.allowed) {
    return Response.json(
      {
        error: `Gibbs has answered ${DAILY_TURNS} questions for you today, the daily limit for this demo. Every 3D control, guide, case and quiz still works.`,
        code: 'TUTOR_CAP',
      },
      { status: 429, headers: { 'Retry-After': String(dailyQuota.retryAfterSeconds) } },
    );
  }

  const burstQuota = await checkRateLimitDurable(`tutor:burst:${quotaKey}`, BURST_TURNS, 60_000);
  if (!burstQuota.allowed) {
    return Response.json(
      { error: 'That was a lot of questions in a minute. Give Gibbs a moment, then ask again.', code: 'TUTOR_BURST' },
      { status: 429, headers: { 'Retry-After': String(burstQuota.retryAfterSeconds) } },
    );
  }
  return null;
}

/** He never answered, so the question does not count against anyone. */
export async function giveQuestionBack(gate: { quotaKey: string; counted: string[] }): Promise<void> {
  await Promise.all([`tutor:daily:${gate.quotaKey}`, ...gate.counted].map(giveBackRateLimit));
}

export interface GibbsAsk {
  equipment?: unknown;
  messages?: unknown;
  context?: unknown;
  learner?: unknown;
  talking?: unknown;
  /** A story waits behind this talk; 'offered' once Gibbs has asked whether to go back to it. */
  story?: 'paused' | 'offered';
  /** Send his voice with the words. */
  speak?: unknown;
}

/** Speaks the first sentence as soon as it is written, then the rest while that one plays. */
function speakAlong(req: Request, emit: Emit) {
  let text = '';
  let from = 0;
  let last: Promise<void> = Promise.resolve();
  const say = (until: number) => {
    const startsAt = from;
    const words = text.slice(startsAt, until).trim();
    from = until;
    if (!words) return;
    last = last.then(async () => {
      if (req.signal.aborted) return;
      const clip = await speakSentence(req, words);
      emit({
        type: 'voice',
        text: words,
        startsAt,
        audio: clip ? Buffer.from(clip.audio).toString('base64') : null,
        durationSec: clip?.durationSec ?? 0,
      });
    });
  };
  return {
    hear(ev: StreamEvent) {
      if (ev.type !== 'delta') return;
      text += String(ev.text ?? '');
      if (from > 0) return;
      const { sentences, nextOffset } = extractCompletedSentences(text, 0);
      if (sentences.length > 0) say(nextOffset);
    },
    async finish() {
      say(text.length);
      await last;
    },
  };
}

/** The reply to an accepted question. Errors after this point arrive inside the stream. */
export function streamAnswer(
  req: Request,
  rawBody: GibbsAsk | null,
  headers: Record<string, string> = {},
  onNoAnswer?: () => Promise<void>,
): Response {
  const equipment = typeof rawBody?.equipment === 'string' ? rawBody.equipment : 'distillation';
  const universalFallback = getUniversalGibbsHandler(equipment);
  const handler: UnitHandler =
    HANDLERS[equipment] ??
    (universalFallback
      ? {
          label: universalFallback.label,
          schema: universalFallback.schema,
          run: universalFallback.run as UnitHandler['run'],
        }
      : HANDLERS.distillation);

  const parsed = handler.schema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        error: `Validation failed for the ${handler.label} tutor request`,
        issues: parsed.error.issues.map((iss) => ({ path: iss.path.join('.'), message: iss.message })),
      },
      { status: 400 },
    );
  }

  // The learner profile is optional and never blocks a question: a malformed one is dropped.
  const learnerParsed = LearnerProfileSchema.safeParse(rawBody?.learner);
  const extras: GibbsExtras = {
    learner: learnerParsed.success ? learnerParsed.data : null,
    talking: rawBody?.talking === true,
  };

  const cfg = isGibbsConfigured();
  if (!cfg.ok) {
    return Response.json({ error: cfg.error ?? 'GOOGLE_API_KEY is not configured' }, { status: 503 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const emit: Emit = (ev) => {
        if (closed || req.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const voice = rawBody?.speak === true ? speakAlong(req, emit) : null;
      let answered = false;
      let failed = false;

      try {
        await handler.run(parsed.data as never, ((ev: StreamEvent) => {
          if (ev.type === 'delta') answered = true;
          if (ev.type === 'error') {
            failed = true;
            const code = limitCodeOf(ev.message);
            emit({ ...ev, ...(code && { code }), ...(code === 'DAY_LIMIT' && { backAt: nextAllowanceAt() }) });
            return;
          }
          emit(ev);
          voice?.hear(ev);
        }) as never, req.signal, extras);
        await voice?.finish();
      } catch (err) {
        failed = true;
        emit({
          type: 'error',
          message: err instanceof Error ? err.message : 'Unexpected tutor error',
        });
      } finally {
        if (failed && !answered) await onNoAnswer?.();
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      ...headers,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
