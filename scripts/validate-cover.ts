/**
 * The cover's words against the labs' own solvers: the case, the boiler tube and the pump.
 *
 *   bun scripts/validate-cover.ts
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { buildShowcase, PUMP_SPEEDS } from '../src/lib/cover/showcase';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}
const s = buildShowcase();

check('the case has three suspects, one guilty, each with an answer and a picture in both themes', () => {
  assert.equal(s.fix.suspects.length, 3);
  assert.equal(s.fix.suspects.filter((x) => x.guilty).length, 1);
  for (const x of s.fix.suspects) {
    assert.ok(x.answer.length > 40, x.id);
    assert.equal(x.cost === null, x.guilty, x.id);
    for (const theme of ['dark', 'light']) assert.ok(existsSync(`public/hero/case-${x.shot}-${theme}.webp`), `${x.shot} ${theme}`);
  }
});
check('it bangs 49 times a minute, which is how fast the picture shakes', () => assert.equal(s.fix.bangsPerMin, 49));
check('scale: the steel passes its limit while the gauge reads the same', () => {
  assert.ok(s.boiler.steelCleanC < s.boiler.limitC && s.boiler.steelC > s.boiler.limitC);
  assert.equal(s.boiler.bar, s.boiler.barClean);
});
check('"Slow it a little. Save a lot.": at every speed the power falls by more than twice the slow-down', () => {
  assert.equal(s.pump.points.length, PUMP_SPEEDS.length);
  const full = s.pump.points.at(-1)!;
  for (const p of s.pump.points.slice(0, -1)) {
    assert.ok(1 - p.kW / full.kW > 0.02 * (100 - p.speedPct), `${p.speedPct} %: ${p.kW} of ${full.kW} kW`);
    assert.ok(p.flow > 0 && p.flow < full.flow);
  }
});
check('the dot sits where the two lines cross', () => {
  const at = (line: Array<[number, number]>, q: number) => {
    const i = line.findIndex(([x]) => x >= q);
    const [a, b] = [line[i - 1], line[i]];
    return a[1] + ((b[1] - a[1]) * (q - a[0])) / (b[0] - a[0]);
  };
  for (const p of s.pump.points) {
    assert.ok(Math.abs(at(p.curve, p.flow) - p.head) < 1, `${p.speedPct} % pump`);
    assert.ok(Math.abs(at(s.pump.pipe, p.flow) - p.head) < 1, `${p.speedPct} % pipe`);
  }
});
console.log(`\n${passed} passed`);
