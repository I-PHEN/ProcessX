/** What an evening was worth, why the lights went out, and the words people send each other. Pure TypeScript. */
import { clockText, DISTRICTS, EVENING_MIN, EVENING_S, type Evening, type Loss, type TripReason } from './evening';

export type Medal = 'gold' | 'silver' | 'bronze' | null;

export interface EveningScore {
  seed: number;
  /** Minutes of light: a clock minute with half the city lit counts half. */
  litMin: number;
  ofMin: number;
  medal: Medal;
  headline: string;
  why: string;
  /** What to try next time. */
  tip: string;
}

const mw = (kw: number) => `${Math.round(kw / 1000)} MW`;

const TRIP: Record<TripReason, { why: (s: Evening) => string; tip: string }> = {
  overpressure: {
    why: (s) => `Too much fire for what the city was using. Steam pressure reached ${Math.round(s.bar)} bar and the station shut itself down.`,
    tip: 'When demand falls, cut the fire early. The boiler keeps making steam for a few seconds.',
  },
  'low-water': {
    why: () => 'The boiler ran low on water. Without water its tubes would melt, so the station shut itself down.',
    tip: 'When the feed pump stops, start the spare straight away.',
  },
  'no-steam': {
    why: (s) => `The fire was too small for too long. Steam pressure sank to ${Math.round(s.bar)} bar, too low to turn the turbine.`,
    tip: 'Raise the fire before the needle leaves the green.',
  },
  underspeed: {
    why: (s) => `The city took more than the turbine could make. It slowed to ${s.hz.toFixed(1)} Hz and the station shut itself down.`,
    tip: 'Switch off one district to save the others while the pressure recovers.',
  },
  overspeed: {
    why: (s) => `Too few lights were left to hold the turbine back. It ran away to ${s.hz.toFixed(1)} Hz and shut itself down.`,
    tip: 'Bring districts back one at a time, and keep the fire in step.',
  },
};

function lossWhy(l: Loss, count: number): string {
  const name = DISTRICTS[l.district].name;
  const more = count > 1 ? ` ${count - 1} more ${count === 2 ? 'cut' : 'cuts'} followed.` : '';
  if (l.byHand) return `You switched off ${name} at ${clockText(l.atS)}.${more}`;
  return `At ${clockText(l.atS)} the city asked for ${mw(l.demandKW)}. With steam at ${Math.round(l.bar)} bar the turbine could make ${mw(Math.max(0, l.canMakeKW))}, so ${name} went dark.${more}`;
}

export function medalFor(s: Evening): Medal {
  if (s.trip) return null;
  if (s.litMin > EVENING_MIN - 0.5 && s.steamBlownKg < 1) return 'gold';
  return s.litMin >= 0.95 * EVENING_MIN ? 'silver' : 'bronze';
}

/** 47 minutes, or 3 h 20 min. */
export function lightText(min: number): string {
  const m = Math.floor(min + 0.05);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} hours`;
}

export function scoreEvening(s: Evening): EveningScore {
  const medal = medalFor(s);
  const base = { seed: s.plan.seed, litMin: s.litMin, ofMin: EVENING_MIN, medal };
  if (s.trip) return { ...base, headline: 'The city went dark', why: TRIP[s.trip].why(s), tip: TRIP[s.trip].tip };
  if (s.losses.length > 0) {
    const first = s.losses.find((l) => !l.byHand) ?? s.losses[0];
    return { ...base, headline: 'You made it to ten o’clock', why: lossWhy(first, s.losses.length), tip: 'Watch for the warnings and raise the fire a few seconds before demand climbs.' };
  }
  if (medal === 'gold') return { ...base, headline: 'A perfect evening', why: 'Every light stayed on, and not a breath of steam was wasted.', tip: 'Tomorrow’s evening is different.' };
  return {
    ...base, headline: 'The lights stayed on', why: `Nobody lost their lights. The relief valve blew ${(s.steamBlownKg / 1000).toFixed(1)} t of steam into the sky to save the boiler.`,
    tip: 'For gold, keep the pressure low enough that the relief valve never opens.',
  };
}

export const eveningUrl = (origin: string, seed: number): string => `${origin}/power?evening=${seed}`;

export function shareText(score: EveningScore): string {
  if (score.litMin >= EVENING_MIN - 0.5) return `I kept the whole city lit all evening${score.medal === 'gold' ? ', without wasting any steam' : ''}. Can you?`;
  return `I kept the city lit for ${lightText(score.litMin)}. Can you beat it?`;
}

/** Everyone gets the same evening on the same day (UTC), so scores compare. */
export const EPOCH_DAY = 20_811; // 24 December 2026
export const eveningForDay = (ms: number): number => Math.max(1, Math.floor(ms / 86_400_000) - EPOCH_DAY);

/** An evening number from a link, or null. */
export function parseEvening(raw: string | null): number | null {
  if (!raw || !/^\d{1,5}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

/** One lit-or-dark strip of the evening per district, for the share picture: 1 where it was lit. */
export function litStrips(s: Evening, slices = 60): number[][] {
  const end = s.t;
  return DISTRICTS.map((_, i) => {
    const strip: number[] = [];
    for (let k = 0; k < slices; k++) {
      const t = ((k + 0.5) / slices) * EVENING_S;
      if (t > end + 0.01) {
        strip.push(0);
        continue;
      }
      let on = 1;
      for (const c of s.changes) {
        if (c.atS > t) break;
        if (c.district === i) on = c.on ? 1 : 0;
      }
      strip.push(on);
    }
    return strip;
  });
}
