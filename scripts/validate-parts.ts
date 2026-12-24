/**
 * The parts bar: every button lights real parts that its own view shows, and names them the way a
 * person would. Every part has a plain note with a live reading, and "Ask Gibbs about this part"
 * keeps out of the way when it should.
 *
 *   bun scripts/validate-parts.ts
 */
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LAB_OVERVIEWS, type LabOverviewEntry } from '../src/data/labOverviews';
import { ASK_BUBBLE_TIRES_AFTER, askBubbleAllowed } from '../src/lib/arena/askBubble';
import { ARENA_MODES } from '../src/lib/arena/modes';
import { capital, plainNameProblem, spokenNote, WHOLE_MACHINE_VIEWS } from '../src/lib/arena/partNotes';
import { toSpoken } from '../src/lib/audio/spoken';
import { listMachineBlocks } from '../src/lib/machine/registry';
import { wholePartPull } from '../src/lib/three/partFit';
import { partFocus } from '../src/lib/three/partFocus';
import type { CameraPreset } from '../src/lib/three/types';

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

/** Everything wrong with one bar button. */
function buttonProblems(entry: LabOverviewEntry, view: CameraPreset): string[] {
  if (WHOLE_MACHINE_VIEWS.has(view.id)) return view.partIds ? [`"${view.id}" shows the whole machine, so it lights no part`] : [];
  if (!view.partIds?.length) return [`"${view.label}" lights nothing`];
  const problems: string[] = [];
  const parts = entry.vocab.partsAt(0);
  const cam = new THREE.PerspectiveCamera(view.fov ?? 40, 1.3, 0.05, 200);
  cam.position.set(...view.position);
  cam.lookAt(...view.target);
  cam.updateMatrixWorld();
  for (const id of view.partIds) {
    const at = parts.get(id);
    if (!at) {
      problems.push(`"${view.label}" lights "${id}", which this machine does not have`);
      continue;
    }
    const p = new THREE.Vector3(...at).project(cam);
    // The part it is named after sits well inside, clear of the header and the card.
    const edge = id === view.partIds[0] ? 0.62 : 0.95;
    if (Math.abs(p.x) > edge || Math.abs(p.y) > edge || p.z > 1) problems.push(`"${id}" is out of sight in "${view.label}" (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
  }
  const naming = plainNameProblem(view.label);
  if (naming) problems.push(`"${view.label}" ${naming}`);
  const { overview: o } = entry;
  const card = entry.parts.card(view.partIds[0], o.solve(o.baseline));
  if (card && capital(card.name) !== view.label) problems.push(`the button says "${view.label}" but its part is the ${card.name}`);
  return problems;
}

console.log('The bar');
for (const entry of LAB_OVERVIEWS) {
  check(`${entry.overview.tag}: every button names and shows a real part`, () => {
    assert.deepEqual(entry.presets.flatMap((v) => buttonProblems(entry, v)), []);
    assert.ok(entry.presets.filter((v) => v.partIds).length >= 4, 'too few parts on the bar');
  });
}

console.log('\nThe notes');
for (const { overview: o, vocab, parts } of LAB_OVERVIEWS) {
  check(`${o.tag}: every part has a plain name, one sentence and a reading that survives every breakdown`, () => {
    const block = listMachineBlocks().find((b) => b.slug === o.slug)!;
    const results = [o.baseline, ...block.stressPresets.map((p) => ({ ...o.baseline, ...p.patch }))].map((i) => o.solve(i));
    for (const id of vocab.partsAt(0).keys()) {
      for (const r of results) {
        const card = parts.card(id, r);
        assert.ok(card, `${id} has no note`);
        assert.equal(plainNameProblem(card.name), null, `${id}: ${card.name}`);
        assert.match(card.line, /^(It|They) [^.!?]+[.]$/, `${id}: one sentence starting with It or They`);
        // A number in a sentence nobody recomputes will be wrong one day: numbers belong in the reading.
        assert.doesNotMatch(card.line, /\d/, `${id}: number in the sentence`);
        assert.equal(plainNameProblem(card.line), null, `${id}: ${card.line}`);
        assert.equal(plainNameProblem(card.reading.label), null, `${id}: ${card.reading.label}`);
        assert.ok(card.reading.value && !/NaN|undefined|Infinity|null/.test(card.reading.value), `${id}: ${card.reading.value}`);
        const said = toSpoken(spokenNote(card));
        assert.doesNotMatch(said, /\b(rpm|kW|kPa|bar g)\b|[/%°³]/, `${id}: he cannot say "${said}"`);
      }
    }
    const names = [...vocab.partsAt(0).keys()].map((id) => parts.card(id, results[0])!.name);
    assert.equal(new Set(names).size, names.length, 'two parts share a name');
  });
}
check('spoken like a person', () => {
  const card = { id: 'x', name: 'baffles', line: 'They make it zigzag.', reading: { label: 'Slipping past them', value: '26 %' } };
  assert.equal(spokenNote(card), 'Those are the baffles. They make it zigzag. Slipping past them right now: 26 %.');
  assert.match(spokenNote({ ...card, name: 'tray 7', line: 'It bubbles.' }), /^That is tray 7\. /);
});

console.log('\nThe checker catches lies');
const lab = LAB_OVERVIEWS.find((e) => e.dataDir === 'decanter')!;
const plates = lab.presets.find((v) => v.id === 'plates')!;
for (const [what, patch, expected] of [
  ['a part that does not exist', { partIds: ['flux_capacitor'] }, /does not have/],
  ['a part out of sight', { partIds: ['lt101'] }, /out of sight/],
  ['a drawing tag', { label: 'Vacuum & PV-105' }, /drawing tag/],
  ['an abbreviation', { label: 'Suction & NPSH' }, /abbreviation/],
  ['a name that is not the part', { label: 'Weir' }, /but its part is/],
  ['a button that lights nothing', { partIds: undefined }, /lights nothing/],
] as const) {
  check(what, () => assert.match(buttonProblems(lab, { ...plates, ...patch } as CameraPreset).join('\n'), expected));
}

console.log('\nWhat is lit');
check('a button lights its whole set; a pointing Gibbs wins; a stale set is ignored', () => {
  const set = ['drum', 'separators'];
  const picked = partFocus(null, 'drum', set);
  assert.deepEqual([picked.id, picked.has('drum'), picked.has('separators'), picked.has('fan')], ['drum', true, true, false]);
  const pointed = partFocus('fan', 'drum', set);
  assert.deepEqual([pointed.id, pointed.has('fan'), pointed.has('drum'), pointed.has('separators')], ['fan', true, false, false]);
  assert.equal(partFocus(null, 'fan', set).has('drum'), false);
  assert.equal(partFocus(null, null, set).has('drum'), false);
});

check('on a phone the camera steps back until a long part fits, and no further', () => {
  const at = new THREE.Vector3(0, 0, 0);
  const pos = new THREE.Vector3(0, 0, 5);
  const drum = { anchor: [0, 0, 0], boundsSize: [4, 1, 1] } as const;
  const share = (pull: number, x: number, aspect: number) => {
    const cam = new THREE.PerspectiveCamera(40, aspect, 0.05, 100);
    cam.position.copy(pos).multiplyScalar(pull);
    cam.lookAt(at);
    cam.updateMatrixWorld();
    return new THREE.Vector3(x, 0, 0.5).project(cam).x;
  };
  const pull = wholePartPull(pos, at, 40, 0.8, drum);
  assert.ok(share(1, 2, 0.8) > 1, 'cut off before');
  assert.ok(Math.abs(share(pull, 2, 0.8) - 0.92) < 0.01, `fits exactly: ${share(pull, 2, 0.8)}`);
  assert.equal(wholePartPull(pos, at, 40, 0.8, { ...drum, boundsSize: [0.5, 0.5, 0.5] }), 1);
  assert.equal(wholePartPull(pos, at, 40, 2, drum), 1);
});

console.log('\n"Ask Gibbs about this part"');
check('shows in Learn and Explore, never where it gives the answer away or over something else', () => {
  const calm = { mode: 'lab', storyOn: false, talking: false, gibbsPanelOpen: false, inspectorOpen: false, uses: 0 } as const;
  assert.equal(askBubbleAllowed(calm), true);
  assert.equal(askBubbleAllowed({ ...calm, mode: 'guide' }), true);
  for (const busy of [{ mode: 'autopsy' }, { mode: 'quiz' }, { storyOn: true }, { talking: true }, { gibbsPanelOpen: true }, { inspectorOpen: true }, { uses: ASK_BUBBLE_TIRES_AFTER }] as const) {
    assert.equal(askBubbleAllowed({ ...calm, ...busy }), false, JSON.stringify(busy));
  }
});

console.log('\nThe four modes');
check('are Learn, Explore, Fix, Prove, in that order, and no story sends a student to an old name', () => {
  assert.deepEqual(ARENA_MODES.map((m) => m.label), ['Learn', 'Explore', 'Fix', 'Prove']);
  assert.deepEqual(ARENA_MODES.map((m) => m.id), ['guide', 'lab', 'autopsy', 'quiz'], 'ids are in links and saved progress');
  for (const entry of LAB_OVERVIEWS) {
    assert.doesNotMatch(JSON.stringify(entry.overview), /\b(in|to|open|try) (Guide|Lab|Autopsy|Quiz)\b/);
  }
});

console.log(`\n${passed} part checks passed.`);
