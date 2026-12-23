/**
 * "Start with Gibbs" in every lab: each claim is true in the solver, each number is a live readout,
 * each part, view and control is real, and each your-turn is a fault that costs something.
 *
 *   bun scripts/validate-overviews.ts
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { LAB_OVERVIEWS } from '../src/data/labOverviews';
import type { GuideAudioManifest } from '../src/lib/arena/directorTypes';
import { checkLabOverview, replayOverview, scoreOverview } from '../src/lib/arena/labOverview';
import { toSpoken } from '../src/lib/audio/spoken';
import { GIBBS_LIVE_VOICE } from '../src/lib/server/gibbsVoice';

let passed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

for (const { overview, vocab } of LAB_OVERVIEWS) {
  check(`${overview.tag}: every claim, number, part, view and control is real`, () => {
    assert.deepEqual(checkLabOverview(overview, vocab), []);
  });
}

console.log('\nThe story hands over to the student');
check('every story ends on "You call it."', () => {
  for (const { overview } of LAB_OVERVIEWS) {
    assert.match(replayOverview(overview, overview.story).at(-1)!.narration, /You call it\.$/, overview.tag);
  }
});

console.log('\nRecorded voice');
check('live answers use the same voice as the recordings', () => {
  for (const { dataDir } of LAB_OVERVIEWS) {
    const m = JSON.parse(fs.readFileSync(`src/data/${dataDir}/overview-audio-manifest.json`, 'utf8')) as GuideAudioManifest;
    assert.equal(`${m.model}/${m.voice}`, GIBBS_LIVE_VOICE, dataDir);
  }
  assert.doesNotMatch(fs.readFileSync('src/app/api/tts/route.ts', 'utf8'), /gemini|GOOGLE/i, 'no second voice in /api/tts');
});
for (const { dataDir, overview: o } of LAB_OVERVIEWS) {
  check(`${o.tag}: every step has an entry made from these exact words`, () => {
    const file = `src/data/${dataDir}/overview-audio-manifest.json`;
    const m = JSON.parse(fs.readFileSync(file, 'utf8')) as GuideAudioManifest;
    const steps = [o.story, o.followUp].flatMap((s) =>
      replayOverview(o, s).map((x) => ({ key: `${s.id}/${x.beatId}`, narration: x.narration })),
    );
    assert.deepEqual(Object.keys(m.beats).sort(), steps.map((s) => s.key).sort());
    for (const s of steps) {
      const hash = createHash('sha256').update(`${m.voice}:${toSpoken(s.narration)}`).digest('hex').slice(0, 16);
      assert.equal(m.beats[s.key].textHash, hash, `${s.key}: words changed, run npm run generate:overview-audio`);
      const url = m.beats[s.key].audioUrl;
      if (url) assert.ok(fs.existsSync(`public${url}`), `${url} is missing`);
    }
    const silent = steps.filter((s) => !m.beats[s.key].audioUrl).length;
    if (silent > 0) console.warn(`  ⚠ ${o.tag}: ${silent} of ${steps.length} steps have captions only`);
  });
}

console.log('\nThe checker catches lies');
const { overview: ov, vocab } = LAB_OVERVIEWS[0];
const [first, ...rest] = ov.story.beats;
const withFirst = (patch: Partial<typeof first>) => ({
  ...ov,
  story: { ...ov.story, beats: [{ ...first, ...patch }, ...rest] },
});
check('a typed number', () => {
  const bad = withFirst({ buildNarration: () => 'It converts 91 % of the feed.' });
  assert.match(checkLabOverview(bad, vocab).join('\n'), /typed number\(s\) 91/);
});
check('a part the 3D model does not have', () => {
  const bad = withFirst({ targetPartId: 'flux_capacitor' });
  assert.match(checkLabOverview(bad, vocab).join('\n'), /no part "flux_capacitor"/);
});
check('a drawing tag read aloud', () => {
  const bad = withFirst({ buildNarration: () => 'R-100 makes glycol.' });
  assert.match(checkLabOverview(bad, vocab).join('\n'), /say the machine's name, not its tag/);
});
check('a teardown that would leak into the next step', () => {
  assert.match(checkLabOverview(withFirst({ overlays: {} }), vocab).join('\n'), /set explode/);
});
check('a fault too weak to cost anything', () => {
  const bad = { ...ov, challenge: { ...ov.challenge, patch: { coolantFlowKgS: 6.9 } } };
  assert.match(checkLabOverview(bad, vocab).join('\n'), /costs nothing/);
});
check('an unanswered prediction is never marked right', () => {
  for (const e of LAB_OVERVIEWS) for (const r of scoreOverview(e.overview, {})) assert.equal(r.right, false);
});

console.log(`\n${passed} overview checks passed.`);
