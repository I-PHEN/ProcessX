/** Draws the picture people send: the city as this evening left it, and the score. Runs in the browser, needs no server. */
import { clockText, DISTRICTS, EVENING_S } from './evening';
import { type EveningScore, lightText } from './share';

const SIZE = 1080;

export async function drawShareCard(score: EveningScore, strips: number[][]): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const c = canvas.getContext('2d');
  if (!c) return null;
  const css = getComputedStyle(document.body);
  const sans = css.getPropertyValue('--font-geist-sans').trim() || 'system-ui, sans-serif';
  const display = css.getPropertyValue('--font-display').trim() || 'Georgia, serif';
  await document.fonts?.ready;

  const sky = c.createLinearGradient(0, 0, 0, 760);
  sky.addColorStop(0, '#060a1c');
  sky.addColorStop(0.62, '#1c1c44');
  sky.addColorStop(1, '#6b3048');
  c.fillStyle = sky;
  c.fillRect(0, 0, SIZE, SIZE);
  let seed = score.seed * 48271 + 11;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 120; i++) {
    c.fillStyle = `rgba(214,226,255,${0.2 + 0.6 * r()})`;
    c.fillRect(r() * SIZE, r() * 420, 2 + r() * 1.5, 2 + r() * 1.5);
  }

  c.textAlign = 'center';
  c.fillStyle = '#f7d9a8';
  c.font = `600 34px ${sans}`;
  c.fillText('KEEP THE LIGHTS ON', SIZE / 2, 118);
  c.fillStyle = '#ffffff';
  const whole = score.litMin >= score.ofMin - 0.5;
  c.font = `500 ${whole ? 112 : 136}px ${display}`;
  c.fillText(whole ? 'All evening' : lightText(score.litMin), SIZE / 2, 262);
  c.fillStyle = '#d5dcf0';
  c.font = `500 38px ${sans}`;
  c.fillText(whole ? 'I kept the whole city lit. Can you?' : 'of light for the city. Can you beat it?', SIZE / 2, 330);

  // Six blocks of the city. The share of the evening each one was lit is the share of its windows still on.
  const base = 760;
  const w = SIZE / DISTRICTS.length;
  const tall = [170, 250, 330, 130, 190, 265];
  DISTRICTS.forEach((d, i) => {
    const lit = strips[i].reduce((a, b) => a + b, 0) / strips[i].length;
    for (let b = 0; b < 3; b++) {
      const bw = w / 3 - 5;
      const h = tall[i] * (0.62 + 0.38 * r()) * (b === 1 ? 1.12 : 0.9);
      const x = i * w + (b * w) / 3 + 3;
      c.fillStyle = '#0a0d1a';
      c.fillRect(x, base - h, bw, h + 2);
      for (let y = base - h + 12; y < base - 14; y += 20) for (let q = x + 7; q < x + bw - 9; q += 15) {
        const on = r() < 0.72 && r() < lit;
        c.fillStyle = on ? (r() < 0.82 ? '#ffbb5c' : '#a8d2ff') : '#1b2138';
        c.globalAlpha = on ? 0.65 + 0.35 * r() : 1;
        c.fillRect(q, y, 8, 11);
        c.globalAlpha = 1;
      }
    }
  });
  c.fillStyle = '#080b16';
  c.fillRect(0, base, SIZE, SIZE - base);

  // The evening, district by district.
  const left = 236, right = SIZE - 76, top = 800;
  c.font = `500 25px ${sans}`;
  DISTRICTS.forEach((d, i) => {
    const y = top + i * 32;
    c.textAlign = 'right';
    c.fillStyle = '#aab3cc';
    c.fillText(d.name, left - 18, y + 17);
    strips[i].forEach((on, k) => {
      c.fillStyle = on ? '#ffbb5c' : '#222a44';
      c.fillRect(left + ((right - left) * k) / strips[i].length, y, (right - left) / strips[i].length + 0.6, 20);
    });
  });
  c.fillStyle = '#7f89a6';
  c.font = `500 22px ${sans}`;
  c.textAlign = 'left';
  c.fillText(clockText(0), left, top + 224);
  c.textAlign = 'right';
  c.fillText(clockText(EVENING_S), right, top + 224);
  c.textAlign = 'center';
  c.fillStyle = '#e8ecf8';
  c.font = `600 25px ${sans}`;
  c.fillText(`ProcessX  ·  evening ${score.seed}`, (left + right) / 2, top + 226);
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}
