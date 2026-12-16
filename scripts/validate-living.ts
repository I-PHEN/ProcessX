/**
 * Checks the living plant and the shift of the day (Phase 2 gate: a plant left on Friday is
 * still correct on Monday):
 * - the daily upset schedule is fixed by the date, lands in its local-time windows and is the
 *   same on every device;
 * - a plant saved on Friday evening, stored as JSON and caught up on Monday morning matches a
 *   plant that ran the whole weekend without stopping, alarm for alarm;
 * - quiet stretches taken in one jump agree with half-second stepping;
 * - mass is conserved over the weekend, and every alarm has an upset behind it;
 * - long absences are capped at a week and a plant clock run ahead is not run twice;
 * - an operator's change during a scheduled upset is kept for when it ends;
 * - the shift of the day is the same for everyone, never repeats on consecutive days, scores
 *   a good shift high and a neglected one low, and the server's replay of the recorded actions
 *   gives exactly the score the browser showed.
 *
 *   bun scripts/validate-living.ts
 */

import assert from 'node:assert/strict';
import {
  advanceLiving,
  AWAY_REPORT_MIN_MS,
  awayHeadline,
  buildLivingSave,
  catchUp,
  localDayKey,
  localDayStartMs,
  LivingPlantSaveSchema,
  MAX_CATCH_UP_MS,
  parseLivingSave,
  upsetsBetween,
  upsetsForDay,
  type LivingClock,
} from '../src/lib/plant/living';
import {
  MAX_SHIFT_ACTIONS,
  replayShift,
  SHIFT_LENGTH_S,
  SHIFT_SCENARIOS,
  SHIFT_TICK_S,
  ShiftActionsSchema,
  shiftForDay,
  utcDayKey,
  type ShiftAction,
} from '../src/lib/plant/shift';
import { ShiftRunner } from '../src/lib/plant/shiftRunner';
import { TankSimRunner } from '../src/lib/plant/tankRunner';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import {
  createTankSim,
  DEFAULT_DRIVERS,
  stepTankSim,
  TANK_IDS,
  trySteadyJump,
  type TankSimState,
} from '../src/lib/plant/tanks';
import { heldM3 } from '../src/lib/plant/living';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
const close = (a: number, b: number, tol: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (tolerance ${tol})`);

// Friday 11 December 2026, 17:00 in Accra (UTC+0), to Monday 14 December, 08:00.
const FRI = Date.UTC(2026, 11, 11, 17, 0);
const MON = Date.UTC(2026, 11, 14, 8, 0);

function lineOut(): { s: TankSimState; clock: LivingClock } {
  return { s: createTankSim(), clock: { clockEpochMs: FRI, tzOffsetMin: 0, held: {} } };
}

console.log('Living plant: upset schedule');

check('a day always has the same upsets, on any device', () => {
  for (const day of ['2026-12-12', '2027-03-01', '2028-02-29']) {
    assert.deepEqual(upsetsForDay(day, 0), upsetsForDay(day, 0));
  }
});

check('upsets land in their local-time windows, in every time zone', () => {
  for (const tz of [0, -60, 300, -330, 480, -720]) {
    for (let d = 0; d < 120; d++) {
      const day = localDayKey(Date.UTC(2026, 0, 1) + d * DAY + 12 * HOUR, tz);
      const day0 = localDayStartMs(day, tz);
      for (const u of upsetsForDay(day, tz)) {
        const startMin = (u.startMs - day0) / MIN;
        const lenMin = (u.endMs - u.startMs) / MIN;
        if (u.id === 'storage_switch') {
          assert.ok(startMin >= 60 && startMin <= 300, `storage switch at ${startMin} min`);
          assert.ok(lenMin >= 6 && lenMin <= 14, `storage switch ${lenMin} min`);
          assert.equal(u.patch.sendOutOpen, false);
        } else {
          assert.ok(startMin >= 17.5 * 60 && startMin <= 21.5 * 60, `fill sag at ${startMin} min`);
          assert.ok(lenMin >= 25 && lenMin <= 70, `fill sag ${lenMin} min`);
          assert.ok(u.patch.fillSupply! >= 0.35 && u.patch.fillSupply! <= 0.65);
        }
      }
    }
  }
});

check('storage switches come about 3 nights in 4 and fill sags about 3 evenings in 5', () => {
  let sw = 0;
  let sag = 0;
  const n = 730;
  for (let d = 0; d < n; d++) {
    const ups = upsetsForDay(localDayKey(Date.UTC(2026, 0, 1) + d * DAY, 0), 0);
    sw += ups.filter((u) => u.id === 'storage_switch').length;
    sag += ups.filter((u) => u.id === 'fill_sag').length;
  }
  close(sw / n, 0.75, 0.06, 'storage switch share');
  close(sag / n, 0.6, 0.06, 'fill sag share');
});

check('upsets between two times are complete, in order and never doubled', () => {
  const list = upsetsBetween(FRI, MON, 0);
  const days = ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14'];
  const expected = days.flatMap((d) => upsetsForDay(d, 0)).filter((u) => u.endMs > FRI && u.startMs < MON);
  assert.deepEqual(list, expected.sort((a, b) => a.startMs - b.startMs));
  assert.ok(list.length >= 2, 'a weekend has upsets to live through');
});

console.log('Living plant: Friday to Monday');

// The plant as the page runs it: ten-second slices, start to end, never stopped.
const continuous = lineOut();
for (let t = FRI; t < MON; t += 10_000) advanceLiving(continuous.s, continuous.clock, 10);

// Saved on Friday, stored as JSON, caught up on Monday.
const fri = lineOut();
const saved = buildLivingSave({
  nowMs: FRI,
  clock: fri.clock,
  input: BASELINE_PLANT_INPUT,
  cooler: { setPointC: 40, cwAvailable: true },
  sim: fri.s,
});
const restored = parseLivingSave(JSON.parse(JSON.stringify(saved)));
assert.ok(restored, 'the Friday save reads back');
const monSim = structuredClone(restored.sim) as TankSimState;
const monClock: LivingClock = { clockEpochMs: restored.clockEpochMs, tzOffsetMin: restored.tzOffsetMin, held: { ...restored.held } };
const t0 = performance.now();
const report = catchUp(monSim, monClock, MON);
const catchUpMs = performance.now() - t0;
const stepped = lineOut();
const steppedReport = catchUp(stepped.s, stepped.clock, MON, false);

check('a save survives JSON and the schema unchanged', () => {
  assert.deepEqual(restored, saved);
});

check('caught up on Monday, the plant matches one that never stopped', () => {
  for (const id of TANK_IDS) {
    close(monSim.tanks[id].levelPct, continuous.s.tanks[id].levelPct, 0.05, `${id} level`);
    close(monSim.tanks[id].tempC, continuous.s.tanks[id].tempC, 0.05, `${id} temperature`);
    close(monSim.tanks[id].valvePct, continuous.s.tanks[id].valvePct, 0.1, `${id} valve`);
    close(monSim.tanks[id].inTotalM3, continuous.s.tanks[id].inTotalM3, 0.05, `${id} total in`);
  }
  close(monSim.timeS, continuous.s.timeS, 1e-6, 'plant time');
  const raised = (s: TankSimState) => s.events.filter((e) => e.what !== 'acked').map((e) => `${e.tag} ${e.what}`);
  assert.deepEqual(raised(monSim), raised(continuous.s));
});

check('a quiet stretch taken in one jump agrees with half-second steps', () => {
  for (const id of TANK_IDS) {
    close(monSim.tanks[id].levelPct, stepped.s.tanks[id].levelPct, 0.05, `${id} level`);
    close(monSim.tanks[id].tempC, stepped.s.tanks[id].tempC, 0.05, `${id} temperature`);
  }
  assert.equal(report.alarms.length, steppedReport.alarms.length);
  report.alarms.forEach((a, i) => {
    assert.equal(a.tag, steppedReport.alarms[i].tag);
    close(a.raisedMs, steppedReport.alarms[i].raisedMs, 1000, `${a.tag} raised`);
  });
  const quiet = createTankSim();
  const ref = structuredClone(quiet);
  assert.ok(trySteadyJump(quiet, 86_400), 'a lined-out farm jumps');
  stepTankSim(ref, 86_400);
  for (const id of TANK_IDS) {
    close(quiet.tanks[id].levelPct, ref.tanks[id].levelPct, 1e-6, `${id} level after a day`);
    close(quiet.tanks[id].tempC, ref.tanks[id].tempC, 1e-6, `${id} temperature after a day`);
    close(quiet.tanks[id].outTotalM3, ref.tanks[id].outTotalM3, 1e-3, `${id} outflow after a day`);
  }
});

check('mass is conserved over the weekend', () => {
  const start = createTankSim();
  for (const id of TANK_IDS) {
    const t = monSim.tanks[id];
    const dHeld = heldM3(monSim, id) - heldM3(start, id);
    close(dHeld, t.inTotalM3 - t.outTotalM3 - t.spilledM3, 1e-6, `${id} balance`);
  }
});

check('every alarm over the weekend comes from an upset, and the report is in the window', () => {
  assert.equal(report.fromMs, FRI);
  assert.equal(report.toMs, MON);
  for (const a of report.alarms) {
    assert.ok(a.raisedMs >= FRI && a.raisedMs <= MON, `${a.tag} inside the weekend`);
    const cause = report.upsets.find(
      (u) => u.tank === a.tank && a.raisedMs >= u.startMs && a.raisedMs <= u.endMs + 60 * MIN,
    );
    assert.ok(cause, `${a.tag} at ${new Date(a.raisedMs).toISOString()} has an upset behind it`);
    if (a.clearedMs !== null) assert.ok(a.clearedMs > a.raisedMs);
  }
  for (const id of TANK_IDS) {
    assert.equal(report.tanks[id].spilledM3, 0, `${id} does not overflow on an ordinary weekend`);
    assert.equal(report.tanks[id].starvedS, 0, `${id} pump keeps suction on an ordinary weekend`);
    assert.ok(report.tanks[id].minLevelPct <= report.tanks[id].maxLevelPct);
  }
  assert.ok(awayHeadline(report).length > 0);
});

check('a long storage switch raises the high level alarm on T-102 and it clears', () => {
  // Find a night with a switch of 12 minutes or more and live through it.
  for (let d = 0; d < 60; d++) {
    const day = localDayKey(Date.UTC(2026, 11, 1) + d * DAY, 0);
    const sw = upsetsForDay(day, 0).find((u) => u.id === 'storage_switch' && u.endMs - u.startMs >= 12 * MIN);
    if (!sw) continue;
    const s = createTankSim();
    const clock: LivingClock = { clockEpochMs: sw.startMs - HOUR, tzOffsetMin: 0, held: {} };
    const r = catchUp(s, clock, sw.endMs + 2 * HOUR);
    const lah = r.alarms.find((a) => a.tag === 'LAH-102');
    assert.ok(lah, 'LAH-102 raised');
    assert.ok(lah.raisedMs > sw.startMs && lah.raisedMs < sw.endMs, 'raised while the route was shut');
    assert.ok(lah.clearedMs !== null && lah.clearedMs > sw.endMs, 'cleared once LIC-102 drew it down');
    return;
  }
  assert.fail('no long storage switch in 60 days');
});

check('a week away costs little, and longer absences are capped at a week', () => {
  assert.ok(catchUpMs < 200, `Friday to Monday took ${catchUpMs.toFixed(1)} ms`);
  const { s, clock } = lineOut();
  const tA = performance.now();
  const r = catchUp(s, clock, FRI + 30 * DAY);
  const ms = performance.now() - tA;
  assert.ok(ms < 400, `30 days away took ${ms.toFixed(1)} ms`);
  assert.equal(r.capped, true);
  assert.equal(r.simulatedMs, MAX_CATCH_UP_MS);
  close(clock.clockEpochMs + s.timeS * 1000, FRI + 30 * DAY, 1, 'plant clock lands on now');
});

check('a plant clock run ahead on the page is set back, never run twice', () => {
  const r = new TankSimRunner(DEFAULT_DRIVERS);
  r.startLiving({ clockEpochMs: FRI, tzOffsetMin: 0, held: {} });
  r.setSpeed(60);
  for (let i = 0; i < 600; i++) r.advance(1); // ten wall minutes at 60x: ten plant hours
  const plantNow = r.living!.clockEpochMs + r.state.timeS * 1000;
  assert.ok(plantNow > FRI + 9 * HOUR);
  const nowWall = FRI + 10 * MIN;
  const before = r.state.timeS;
  const rep = r.catchUp(nowWall);
  assert.equal(r.state.timeS, before, 'nothing to catch up while the plant is ahead');
  assert.ok(rep && rep.simulatedMs === 0);
  r.rebaseToWall(nowWall);
  close(r.living!.clockEpochMs + r.state.timeS * 1000, nowWall, 1e-3, 'clock back on the wall');
  assert.ok(AWAY_REPORT_MIN_MS >= 5 * MIN);
});

check("an operator's change during a scheduled upset waits for the upset to end", () => {
  const sw = upsetsForDay('2026-12-13', 0).find((u) => u.id === 'storage_switch');
  assert.ok(sw, 'a switch on 13 December');
  const r = new TankSimRunner(DEFAULT_DRIVERS);
  r.startLiving({ clockEpochMs: sw.startMs - 30_000, tzOffsetMin: 0, held: {} });
  r.setSpeed(1);
  for (let i = 0; i < 60; i++) r.advance(1);
  assert.equal(r.state.drivers.sendOutOpen, false, 'route shut by the schedule');
  assert.ok('sendOutOpen' in r.living!.held);
  r.setDrivers({ sendOutOpen: false }); // operator decides to keep it shut afterwards
  r.catchUp(sw.endMs + 60_000);
  assert.equal(r.state.drivers.sendOutOpen, false, "the operator's choice stands after the switch");
  assert.ok(!('sendOutOpen' in r.living!.held));

  const r2 = new TankSimRunner(DEFAULT_DRIVERS);
  r2.startLiving({ clockEpochMs: sw.startMs - 30_000, tzOffsetMin: 0, held: {} });
  r2.catchUp(sw.endMs + 60_000);
  assert.equal(r2.state.drivers.sendOutOpen, true, 'left alone, the route opens again');
});

check('the save schema refuses broken plants', () => {
  assert.ok(LivingPlantSaveSchema.safeParse(saved).success);
  const bad1 = structuredClone(saved) as unknown as { sim: { tanks: { t100: { levelPct: number } } } };
  bad1.sim.tanks.t100.levelPct = Number.NaN;
  assert.equal(parseLivingSave(bad1), null, 'NaN level');
  const bad2 = structuredClone(saved) as unknown as { sim: { events: unknown[] } };
  bad2.sim.events = Array.from({ length: 41 }, () => saved.sim.events[0] ?? { timeS: 1, tank: 't100', tag: 'LAH-100', kind: 'LAH', what: 'raised' });
  assert.equal(parseLivingSave(bad2), null, 'too many events');
  assert.equal(parseLivingSave({ ...saved, v: 2 }), null, 'unknown version');
  assert.equal(parseLivingSave({ ...saved, input: { nope: 1 } }), null, 'bad plant input');
});

console.log('Shift of the day');

const T = (s: number) => Math.round(s / SHIFT_TICK_S);
const ackEvery = (from: number): ShiftAction[] =>
  Array.from({ length: Math.floor((SHIFT_LENGTH_S - from) / 25) }, (_, i) => ({ tick: T(from + i * 25), kind: 'ack' as const }));
const PLAYBOOKS: Record<string, ShiftAction[]> = {
  lic100_manual: [{ tick: T(20), kind: 'loop', tank: 't100', patch: { mode: 'auto' } }],
  storage_switch: [
    { tick: T(20), kind: 'loop', tank: 't102', patch: { tuning: 'tight', setPointPct: 25 } },
    { tick: T(1600), kind: 'loop', tank: 't102', patch: { setPointPct: 50 } },
  ],
  e104_cw_trip: [{ tick: T(230), kind: 'cooler', patch: { cwAvailable: true } }],
  fill_sag: [
    { tick: T(20), kind: 'loop', tank: 't100', patch: { setPointPct: 75 } },
    { tick: T(2420), kind: 'loop', tank: 't100', patch: { setPointPct: 60 } },
  ],
  sump_dump: [{ tick: T(20), kind: 'loop', tank: 't102', patch: { tuning: 'tight' } }],
};

check('every scenario has a playbook here, and the same day gives everyone the same shift', () => {
  assert.deepEqual(Object.keys(PLAYBOOKS).sort(), SHIFT_SCENARIOS.map((s) => s.id).sort());
  assert.equal(shiftForDay('2026-12-13').id, shiftForDay('2026-12-13').id);
  assert.equal(utcDayKey(Date.UTC(2026, 11, 13, 23, 59)), '2026-12-13');
});

check('no shift comes twice in a row, and each comes about once a week', () => {
  const counts = new Map<string, number>();
  let prev = '';
  const n = 730;
  for (let d = 0; d < n; d++) {
    const id = shiftForDay(utcDayKey(Date.UTC(2026, 0, 1) + d * DAY)).id;
    assert.notEqual(id, prev, `same shift two days running on day ${d}`);
    prev = id;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  for (const s of SHIFT_SCENARIOS) close(counts.get(s.id) ?? 0, n / SHIFT_SCENARIOS.length, 3, `${s.id} count`);
});

check('a good shift scores high and a neglected one much lower, in every scenario', () => {
  for (const sc of SHIFT_SCENARIOS) {
    const nothing = replayShift(sc, [])!;
    const good = replayShift(sc, [...PLAYBOOKS[sc.id], ...ackEvery(40)].sort((a, b) => a.tick - b.tick))!;
    assert.ok(good.score >= 90, `${sc.id}: playbook scores ${good.score}`);
    assert.ok(nothing.score <= good.score - 30, `${sc.id}: neglect scores ${nothing.score} vs ${good.score}`);
  }
});

check("the server's replay gives exactly the browser's score", () => {
  for (const sc of SHIFT_SCENARIOS) {
    const browser = new ShiftRunner('2026-12-13', sc);
    // Wall time arrives in uneven browser ticks; the operator acts mid-shift.
    let wall = 0;
    let acted = false;
    while (!browser.done) {
      const dt = 0.07 + ((wall * 7919) % 13) / 100;
      browser.advance(dt);
      wall += dt;
      if (!acted && browser.shift.tick >= T(30)) {
        acted = true;
        const p = PLAYBOOKS[sc.id][0];
        if (p.kind === 'loop') browser.setLoop(p.tank, p.patch);
        else if (p.kind === 'cooler') browser.setCooler(p.patch);
        browser.ack();
      }
      if (browser.shift.tick % T(60) === 0) browser.ack();
    }
    const server = replayShift(sc, browser.actions)!;
    assert.equal(server.score, browser.score, `${sc.id} score`);
    assert.deepEqual(server.penalties, browser.shift.penalties, `${sc.id} penalties`);
    assert.ok(ShiftActionsSchema.safeParse(browser.actions).success, `${sc.id} actions fit the schema`);
  }
});

check('out-of-order, unknown or too many actions are refused', () => {
  const sc = SHIFT_SCENARIOS[0];
  assert.equal(
    replayShift(sc, [
      { tick: 10, kind: 'ack' },
      { tick: 5, kind: 'ack' },
    ]),
    null,
  );
  assert.equal(ShiftActionsSchema.safeParse([{ tick: 1, kind: 'drivers', patch: { sendOutOpen: true } }]).success, false);
  assert.equal(
    ShiftActionsSchema.safeParse([{ tick: 1, kind: 'loop', tank: 't100', patch: { setPointPct: 500 } }]).success,
    false,
  );
  assert.equal(
    ShiftActionsSchema.safeParse(Array.from({ length: MAX_SHIFT_ACTIONS + 1 }, () => ({ tick: 1, kind: 'ack' }))).success,
    false,
  );
});

console.log(`\n${passed} living plant and shift checks passed (Friday to Monday caught up in ${catchUpMs.toFixed(1)} ms)`);
