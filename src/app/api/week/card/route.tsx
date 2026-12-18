/**
 * "Share my week": a 1080 × 1080 picture (WhatsApp shows square pictures whole). Drawn from a few
 * checked numbers in the address: no name, no answers, nothing to look up.
 */
import { ImageResponse } from 'next/og';
import { parseCardParams } from '@/lib/week/card';
import { weekLabel } from '@/lib/week/rules';

export const runtime = 'nodejs';

const BG = '#0b1220';
const INK = '#e8eef7';
const SOFT = '#9fb0c6';
const ACCENT = '#3ddc97';

export async function GET(req: Request) {
  const p = parseCardParams(new URL(req.url).searchParams);
  if (!p) return new Response('Not found', { status: 404 });
  const filled = Math.min(p.days, p.goal);
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: 96,
          backgroundColor: BG,
          color: INK,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 40, fontWeight: 700, color: ACCENT, letterSpacing: 4 }}>PROCESSX · MY WEEK</div>
          <div style={{ display: 'flex', fontSize: 44, color: SOFT, marginTop: 16 }}>{`Week of ${weekLabel(p.week)}`}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 150, fontWeight: 800, lineHeight: 1 }}>{`${p.days} of ${p.goal}`}</div>
          <div style={{ display: 'flex', fontSize: 52, color: SOFT, marginTop: 12 }}>
            {p.days >= p.goal ? 'days · goal met' : 'days played'}
          </div>
          <div style={{ display: 'flex', marginTop: 40 }}>
            {Array.from({ length: p.goal }, (_, i) => (
              <div
                key={i}
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 32,
                  marginRight: 24,
                  border: `6px solid ${ACCENT}`,
                  backgroundColor: i < filled ? ACCENT : 'transparent',
                }}
              />
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 46 }}>
          {p.streak > 0 && <div style={{ display: 'flex' }}>{`${p.streak}-week streak`}</div>}
          {p.accuracy !== null && <div style={{ display: 'flex', marginTop: 12 }}>{`Prediction accuracy ${p.accuracy}%`}</div>}
          <div style={{ display: 'flex', marginTop: 40, fontSize: 36, color: SOFT }}>Predict what a real plant will do · 3 min a day</div>
        </div>
      </div>
    ),
    { width: 1080, height: 1080, headers: { 'Cache-Control': 'public, max-age=86400' } },
  );
}
