import type { z } from 'zod';
import { CstrGibbsRequestSchema, streamCstrGibbsTurn } from '@/lib/cstr/gibbs';
import { GibbsRequestSchema, streamGibbsTurn } from '@/lib/distillation/gibbs';
import { type GibbsExtras, isGibbsConfigured } from '@/lib/gibbs/engine';
import { LearnerProfileSchema } from '@/lib/gibbs/learner';
import { getUniversalGibbsHandler } from '@/lib/machine/registry';
import { FlashGibbsRequestSchema, streamFlashGibbsTurn } from '@/lib/flash/gibbs';
import { HxGibbsRequestSchema, streamHxGibbsTurn } from '@/lib/heatExchanger/gibbs';
import { PlantGibbsRequestSchema, streamPlantGibbsTurn } from '@/lib/plant/gibbs';
import { PumpGibbsRequestSchema, streamPumpGibbsTurn } from '@/lib/pump/gibbs';
import { gibbsGate } from '@/lib/server/gibbsGate';
import { checkRateLimitDurable, requestClientKey } from '@/lib/server/rateLimit';
import { readJsonWithLimit } from '@/lib/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

export async function POST(req: Request) {
  const gate = await gibbsGate(req);
  if (!gate.ok) return gate.response;
  const res = await answer(req, gate.quotaKey);
  // The device cookie rides on every answer, errors included, so the free count stays with the device.
  if (gate.setCookie) res.headers.append('Set-Cookie', gate.setCookie);
  return res;
}

async function answer(req: Request, quotaKey: string): Promise<Response> {
  const clientKey = requestClientKey(req);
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

  const burstQuota = await checkRateLimitDurable(`tutor:burst:${clientKey}`, BURST_TURNS, 60_000);
  if (!burstQuota.allowed) {
    return Response.json(
      { error: 'That was a lot of questions in a minute. Give Gibbs a moment, then ask again.', code: 'TUTOR_BURST' },
      { status: 429, headers: { 'Retry-After': String(burstQuota.retryAfterSeconds) } },
    );
  }

  const bodyRes = await readJsonWithLimit(req, 64 * 1024);
  if (!bodyRes.ok) {
    return Response.json({ error: bodyRes.error }, { status: bodyRes.status });
  }

  const rawBody = bodyRes.data as { equipment?: unknown; learner?: unknown; talking?: unknown };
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

  const parsed = handler.schema.safeParse(bodyRes.data);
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

      try {
        await handler.run(parsed.data as never, emit as never, req.signal, extras);
      } catch (err) {
        emit({
          type: 'error',
          message: err instanceof Error ? err.message : 'Unexpected tutor error',
        });
      } finally {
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
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
