/**
 * Offline checks for the shared Gibbs engine: the number check, the learner prompt and a full
 * tool-calling turn against a fake Gemini. Run with `bun scripts/test-gibbs-engine.ts`.
 */
import { buildMathReceipt, checkReplyNumbers, runGibbsTurn, selectGibbsModels, whyRefused } from '../src/lib/gibbs/engine';
import { formatGibbsEnvironmentPrompt } from '../src/lib/gibbs/environment';
import { composeGibbsSystemPrompt, GibbsProbesSchema, LearnerProfileSchema } from '../src/lib/gibbs/learner';
import { healthyFirst, restModel } from '../src/lib/gibbs/engine';
import { refuseLabTool, runLabStageTool } from '../src/lib/gibbs/labStage';
import { canRunTryTool } from '../src/lib/gibbs/tryGate';
import { CSTR_OVERVIEW } from '../src/data/cstr/overview';
import fs from 'node:fs';
import * as plantGibbs from '../src/lib/plant/gibbs';
import { executePlantToolCall, PlantGibbsUiContextSchema } from '../src/lib/plant/gibbs';
import { canRunUniversalTryTool } from '../src/lib/machine/gibbsAdapter';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
import { PumpGibbsUiContextSchema } from '../src/lib/pump/gibbs';
import { BASELINE_PUMP_INPUT } from '../src/lib/pump/schema';
import { FlashGibbsUiContextSchema } from '../src/lib/flash/gibbs';
import { BASELINE_FLASH_INPUT } from '../src/lib/flash/schema';
import { probeVolumeHit } from '../src/lib/three/probe';

let failures = 0;
function expect(label: string, ok: boolean, detail?: unknown) {
  if (ok) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label}`, detail ?? '');
  }
}

console.log('number check');
const telemetry = 'Solver: {"tempC":74.62,"conversion":0.8761,"pressureBar":1.84,"qJacketKW":412.3}';
expect('rounded values pass', checkReplyNumbers('R-100 sits at 74.6 °C with X_A 87.6%.', telemetry).length === 0);
expect('fractions as percent pass', checkReplyNumbers('Conversion is 88% now.', telemetry).length === 0);
expect('tags and small counts ignored', checkReplyNumbers('Look at PSV-100 and the 2 baffles on R-100.', telemetry).length === 0);
const bad = checkReplyNumbers('Pressure would reach 3.9 bar and duty 980 kW.', telemetry);
expect('invented numbers caught', bad.includes('3.9') && bad.includes('980'), bad);
const spelled = checkReplyNumbers('It sits three point nine bar, near nine hundred and eighty kilowatts.', telemetry);
expect('numbers spelled in words are checked too', spelled.includes('3.9') && spelled.includes('980'), spelled);
expect('true numbers in words pass', checkReplyNumbers('It runs at seventy-four point six degrees with two baffles.', telemetry).length === 0);
expect('ordinary words are not numbers', checkReplyNumbers('At that point one or two of them often tend to foul.', telemetry).length === 0);
expect('kelvin conversion passes', checkReplyNumbers('That is about 347.8 K.', telemetry).length === 0);

console.log('learner prompt');
const learner = LearnerProfileSchema.parse({
  name: 'Ama',
  labsVisited: ['cstr', 'distillation'],
  recentQuestions: ['why does the column flood'],
  missedChecks: ['What sets the reflux ratio?'],
  turns: 7,
});
const prompt = composeGibbsSystemPrompt('BASE', learner);
expect('includes name', prompt.includes('Ama'));
expect('includes missed check', prompt.includes('reflux ratio'));
expect('includes teaching style', prompt.includes('HOW YOU TEACH'));
expect('empty learner adds no block', !composeGibbsSystemPrompt('BASE', null).includes('STUDENT'));
expect('bad learner rejected', !LearnerProfileSchema.safeParse({ name: 'x'.repeat(80) }).success);

console.log('probes');
const probes = GibbsProbesSchema.parse([
  { title: 'Probe 1: Tray 4 (rectifying)', readings: ['Temperature 97.3 °C'] },
  { title: 'Probe 2: Tray 12 (stripping)', readings: ['Temperature 117.4 °C', 'change from probe 1, Temperature +20.1 °C'] },
]);
const withProbes = composeGibbsSystemPrompt('BASE', null, probes);
expect('probe block in prompt', withProbes.includes('PROBES THE STUDENT PLACED') && withProbes.includes('117.4'));
expect('probe values count as grounded', checkReplyNumbers('Tray 12 reads 117.4 °C, about 20.1 °C hotter.', withProbes).length === 0);
const vol = { axis: 'y' as const, center: [0, 0] as [number, number], radius: 0.5, range: [0.8, 5.3] as [number, number], partId: 'tower_shell' };
const through = probeVolumeHit([0, 3, 10], [0, 0, -1], vol);
expect('ray through the column lands on its axis', Boolean(through) && Math.abs(through!.point[2]) < 1e-6 && through!.point[1] === 3);
expect('ray beside the column misses', probeVolumeHit([2, 3, 10], [0, 0, -1], vol) === null);

console.log('turn with tools and a rewrite');
const replies = [
  { parts: [{ functionCall: { name: 'setCoolant', args: { kgS: 2 } } }] },
  { parts: [{ text: 'Coolant is now 2 kg/s, so R-100 cools to 61.2 °C and pressure is 5.5 bar.' }] },
  { parts: [{ text: 'Coolant is now 2 kg/s, so R-100 cools to 61.2 °C and pressure falls.' }] },
];
let call = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = (async () =>
  new Response(JSON.stringify({ candidates: [{ content: { role: 'model', ...replies[call++] } }] }), {
    status: 200,
  })) as typeof fetch;
const toolCalls: string[] = [];
const turn = await runGibbsTurn({
  apiKey: 'test',
  models: ['fake-model'],
  systemPrompt: telemetry,
  contents: [{ role: 'user', parts: [{ text: 'Drop coolant to 2 kg/s' }] }],
  functionDeclarations: [],
  executeTool: (name, args) => {
    toolCalls.push(name);
    return { coolantKgS: args.kgS, tempC: 61.2 };
  },
  groundingText: 'Drop coolant to 2 kg/s',
});
globalThis.fetch = realFetch;
if ('error' in turn) {
  expect('turn succeeded', false, turn.error);
} else {
  expect('tool executed', toolCalls.join() === 'setCoolant');
  expect('rewrite removed the invented pressure', !turn.text.includes('5.5'), turn.text);
  expect('final reply verified', turn.verified, turn.unmatched);
  expect('caught-and-rewritten receipt recorded', Boolean(turn.caughtAndRewritten?.resolved) && turn.caughtAndRewritten!.caughtNumbers.includes('5.5'), turn.caughtAndRewritten);
  expect('math receipt populated for verified temperature', turn.receipt.some((r) => r.quoted.includes('61.2')), turn.receipt);
  expect('three model calls (tools, answer, rewrite)', call === 3, call);
}

console.log('showing and saying in one go');
for (const [label, name, out, wantCalls] of [
  ['a part is lit while he speaks: one model call', 'point_and_pin', { shown: 'jacket' }, 1],
  ['a changed control is read back before he speaks', 'setCoolant', { tempC: 61.2 }, 2],
  ['a refused show is not talked over', 'point_and_pin', { error: 'Unknown part' }, 2],
] as const) {
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    const parts = calls === 1 ? [{ text: 'The jacket pulls the heat out.' }, { functionCall: { name, args: {} } }] : [{ text: 'Here it is.' }];
    return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts } }] }), { status: 200 });
  }) as typeof fetch;
  const ran: string[] = [];
  const t = await runGibbsTurn({
    apiKey: 'test', models: ['fake-model'], systemPrompt: telemetry, functionDeclarations: [],
    contents: [{ role: 'user', parts: [{ text: 'Why the jacket?' }] }],
    executeTool: (n) => (ran.push(n), out),
  });
  globalThis.fetch = realFetch;
  expect(label, !('error' in t) && calls === wantCalls && ran.length === 1 && t.text === (wantCalls === 1 ? 'The jacket pulls the heat out.' : 'Here it is.'), { calls, t });
}

{
  let n = 0;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    n += 1;
    asked.push(String(url).includes('first') ? 'first' : 'backup');
    if (n === 1) return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'setCoolant', args: {} } }] } }] }));
    if (n === 2) return new Response('{"quotaId": "PerMinute", "retryDelay": "20s"}', { status: 429 });
    return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'It cools down.' }] } }] }));
  }) as unknown as typeof fetch;
  let runs = 0;
  const t = await runGibbsTurn({
    apiKey: 'test', models: ['first-model', 'backup-model'], systemPrompt: telemetry, functionDeclarations: [],
    contents: [{ role: 'user', parts: [{ text: 'Cut the water' }] }],
    executeTool: () => (runs++, { tempC: 61.2 }),
  });
  globalThis.fetch = realFetch;
  expect('out of allowance halfway: a backup finishes, and nothing is changed twice', !('error' in t) && t.text === 'It cools down.' && asked.join() === 'first,first,backup' && runs === 1, { asked, runs });
  expect('the log says which allowance ran out', whyRefused('{"quotaId": "PerMinute", "retryDelay": "20s"}') === 'PerMinute 20s');
}

console.log('math receipt & model tier');
const receipt = buildMathReceipt('R-100 runs at 74.6 °C with 88% conversion.', telemetry, [
  { label: 'R-100 temperature', value: 74.62, display: '74.6 °C' },
  { label: 'R-100 conversion', value: 0.8761, display: '88 %' },
]);
expect('labeled receipt matches temp & conversion', receipt.length === 2 && receipt[0].source === 'R-100 temperature' && receipt[1].source === 'R-100 conversion', receipt);
const hotDay = buildMathReceipt('The power reaching the city drops to 37.8 MW, and the air is at 38 °C.', 'Air outside: 38 °C, Reaches the city: 37.8 MW', [
  { label: 'Air outside', value: 38, display: '38 °C' },
  { label: 'Reaches the city', value: 37.797, display: '37.8 MW' },
]);
expect('a number is traced to a source in its own unit', hotDay[0].source === 'Reaches the city' && hotDay[1].source === 'Air outside', hotDay);
expect('free tier tries Flash before Flash-Lite', selectGibbsModels({ GIBBS_MODEL_TIER: 'free' })[0].includes('flash') && !selectGibbsModels({ GIBBS_MODEL_TIER: 'free' })[0].includes('lite'));
expect('strong tier tries Pro first', selectGibbsModels({ GIBBS_MODEL_TIER: 'strong' })[0].includes('pro'));

console.log('plant Gibbs tool tiers (PR 3)');
expect('tell me about the plant blocks Try tools', !canRunTryTool([{ role: 'user', content: 'tell me about the plant' }]));
expect('what if I cut cooling water blocks Try tools until accepted', !canRunTryTool([{ role: 'user', content: 'what if I cut the cooling water?' }]));
expect('explicit control request enables Try tools', canRunTryTool([{ role: 'user', content: 'cut the cooling water to 2 kg/s' }]));
expect('accepting a prior Gibbs offer enables Try tools', canRunTryTool([
  { role: 'assistant', content: 'Cutting coolant heats R-100. Want me to try cutting it to 3 kg/s?' },
  { role: 'user', content: 'yes please' },
]));
restModel('slow-model', 1_000);
expect('a model that hung is tried last for a while', healthyFirst(['slow-model', 'quick-model'], 2_000).join() === 'quick-model,slow-model');
expect('and gets its turn back later', healthyFirst(['slow-model', 'quick-model'], 1_000 + 6 * 60_000).join() === 'slow-model,quick-model');
expect('one gate for the plant, the labs and the universal adapter', (plantGibbs as { canRunTryTool?: unknown }).canRunTryTool === canRunTryTool && canRunUniversalTryTool === canRunTryTool);
const asks = (content: string) => canRunTryTool([{ role: 'user', content }]);
expect('a question that mentions opening is not a request', !asks('What pressure does the relief valve open at?'));
for (const chip of ['Remove wall baffles at 200 RPM', 'Simulate coolant loss runaway', 'Switch to Auto PID 75 °C', 'Simulate heavy fouling Rf 0.0016', 'Switch to co-current flow', 'Quench the reactor and see what gets through', 'Foul the cooler and see what the column does']) {
  expect(`lab chip still works: ${chip}`, asks(chip));
}
const unasked = { allowTry: false, paused: false };
for (const tool of ['updateReactorInputs', 'toggleDynamicSimulation', 'updateOperatingSliders', 'updateHxSliders', 'update_pump_controls', 'update_flash_controls']) {
  expect(`${tool} asks first`, refuseLabTool(tool, {}, unasked) !== null);
}
expect('a demo that moves a control asks first', refuseLabTool('runChoreographedDemo', { beats: [{ inputPatch: { refluxRatio: 5 } }] }, unasked) !== null);
expect('a look-only demo is free', refuseLabTool('runChoreographedDemo', { beats: [{ explode: 0.7 }] }, unasked) === null);
expect('nothing breaks a paused story', refuseLabTool('navigateMode', {}, { allowTry: true, paused: true }) !== null);
{
  const base = CSTR_OVERVIEW.solve(CSTR_OVERVIEW.baseline);
  const emitted: Array<{ kind: string }> = [];
  const call = (name: string, args: Record<string, unknown>) =>
    runLabStageTool(CSTR_OVERVIEW, new Set(['cooling_jacket']), base, name, args, (a) => emitted.push(a));
  const shown = call('point_and_pin', { partId: 'cooling_jacket', readouts: ['jacketKW', 'nope'] });
  expect('point_and_pin pins only real readouts, with live text', emitted.length === 1 && JSON.stringify(shown).includes('335 kW') && !JSON.stringify(emitted).includes('nope'));
  call('point_and_pin', { partId: 'flux_capacitor' });
  call('play_overview_stop', { stopId: 'stop_99' });
  expect('an unknown part or stop shows nothing', emitted.length === 1);
  expect("other tools are left to the lab's own executor", call('lookupCstrKnowledge', {}) === null);
}
{
  // Prove: they get one go, so he may point and look things up, but not work it out or do it.
  const open = { allowTry: true, paused: false, proving: true };
  for (const [tool, args] of [['runWhatIfSimulation', {}], ['updateHxSliders', {}], ['set_machine_controls', {}], ['run_stress_test', {}], ['update_pump_controls', {}], ['runChoreographedDemo', {}], ['play_overview_stop', { stopId: 'x' }]] as const) {
    expect(`${tool} is refused while a Prove question is open`, refuseLabTool(tool, args, open) !== null);
  }
  expect('pointing at a part is still free', refuseLabTool('point_and_pin', { partId: 'impeller' }, open) === null);
  const q = { question: 'The spare pump is switched on. Where does the flow settle?', open: true };
  const during = composeGibbsSystemPrompt('BASE', null, null, true, q);
  expect('the open question comes last in the prompt, with the rule', during.trimEnd().endsWith('what to think about.') && during.includes(q.question));
  expect('once answered he may explain it', composeGibbsSystemPrompt('BASE', null, null, false, { ...q, open: false }).includes('say why it happened'));
  const inCase = { kind: 'case' as const, question: 'Gravel in the casing. The pump crackles.', open: true };
  const solving = composeGibbsSystemPrompt('BASE', null, null, false, inCase);
  expect('in a fault case he may not name the culprit, quote a reading or send them to a part', ['Never say or hint what is wrong', 'never quote a reading', 'never say which part to check', 'Hint button'].every((w) => solving.includes(w)));
  expect('once the culprit is named he helps mend it', composeGibbsSystemPrompt('BASE', null, null, false, { ...inCase, open: false }).includes('Help them do that'));
  for (const lab of ['arena/MachineLab', 'cstr/CstrLabArena', 'heatExchanger/HeatExchangerLabArena', 'lab/DistillationLabArena']) {
    expect(`${lab} tells him which question is open`, fs.readFileSync(`src/components/${lab}.tsx`, 'utf8').includes('prove: prove.forGibbs ?? fix.forGibbs'));
  }
  for (const lab of ['cstr', 'heatExchanger', 'distillation', 'flash', 'pump']) {
    const src = fs.readFileSync(`src/lib/${lab}/gibbs.ts`, 'utf8');
    expect(`${lab}: his server prompt and his tools both know`, src.includes('req.context.prove,') && src.includes('proving: Boolean(req.context.prove?.open)'));
  }
}
for (const tool of ['set_pump_view', 'set_flash_view']) {
  const paused = { allowTry: true, paused: true };
  expect(`${tool}: looking around is free in a paused story, leaving it is not`, refuseLabTool(tool, { explode: 0.5 }, paused) === null && refuseLabTool(tool, { mode: 'quiz' }, paused) !== null);
}
{
  const shared = fs.readFileSync('src/components/arena/MachineLab.tsx', 'utf8');
  expect('the shared lab screen sends the paused step and handles his stage actions', shared.includes('walkthroughStep: walkthroughStepOf(director)') && shared.includes('if (handleOverviewAction(act, director)) return;'));
}
for (const [arena, schema, input] of [
  ['pump/PumpLabArena', PumpGibbsUiContextSchema, BASELINE_PUMP_INPUT],
  ['flash/FlashLabArena', FlashGibbsUiContextSchema, BASELINE_FLASH_INPUT],
] as const) {
  const step = { title: 'Why it cavitates', index: 2, total: 5, narration: 'The eye is boiling.' };
  const parsed = schema.parse({
    mode: 'lab', workbenchTab: 'operate', drawerOpen: false, inspectorOpen: false, input, baselineInput: null, viewingBaseline: false,
    shellMode: 'cutaway', colorMode: 'temperature', overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
    activePresetId: 'overview', selectedPartId: null, walkthroughStep: step,
  });
  expect(`${arena}: the paused step reaches Gibbs`, (parsed as { walkthroughStep?: { index: number } }).walkthroughStep?.index === 2);
  expect(`${arena}: runs on the shared lab screen`, fs.readFileSync(`src/components/${arena}.tsx`, 'utf8').includes('<MachineLab spec='));
}
for (const [file, exec] of [
  ['cstr', 'executeCstrToolCall'],
  ['distillation', 'executeGibbsToolCall'],
  ['heatExchanger', 'executeHxToolCall'],
  ['pump', 'executePumpToolCall'],
  ['flash', 'executeFlashToolCall'],
] as const) {
  const src = fs.readFileSync(`src/lib/${file}/gibbs.ts`, 'utf8');
  const wired = src.slice(src.indexOf('executeTool: (name, args)'));
  const gate = wired.indexOf('refuseLabTool(');
  expect(`${file}: the gate runs before any lab tool`, gate > 0 && gate < wired.indexOf(`${exec}(`));
}
expect('paused walkthrough always disables Try tools', !canRunTryTool([{ role: 'user', content: 'cut the cooling water to 2 kg/s' }], true));

const plantCtx = PlantGibbsUiContextSchema.parse({
  mode: 'lab', workbenchTab: 'operate', focusedUnit: 'overview', drawerOpen: false,
  input: BASELINE_PLANT_INPUT, baselineInput: null, viewingBaseline: false, shellMode: 'cutaway',
  colorMode: 'temperature', overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 },
  activePresetId: 'overview',
});
const refusedOut = executePlantToolCall(
  'update_plant_controls',
  { narration: 'Cutting coolant.', r100CoolantFlowKgS: 2 },
  { ctx: plantCtx, workingInput: structuredClone(BASELINE_PLANT_INPUT), touchedUnits: [], touchedTopics: [], allowTryTools: false },
  () => {},
);
expect('code-enforced Try gate refuses unrequested control changes', refusedOut.refused === true, refusedOut);

console.log('Gibbs environment & physics audio integration');
const envPrompt = formatGibbsEnvironmentPrompt({
  mode: 'autopsy',
  workbenchTab: 'operate',
  drawerOpen: true,
  inspectorOpen: false,
  cinemaMode: false,
  viewingBaseline: false,
  hasBaseline: true,
  shellMode: 'cutaway',
  colorMode: 'npsh',
  activePresetId: 'overview',
  selectedPartId: 'impeller',
  overlays: { flowPath: true, heatPath: false, isolate: false, ghost: true, pidTags: false, explode: 0.4 },
  physicsAudio: { enabled: true, signature: 'P-100 cavitation gravel & impeller crackle', alertLevel: 'alarm' },
});
expect('environment prompt includes live audio signature & overlays', envPrompt.includes('cavitation gravel') && envPrompt.includes('ghost') && envPrompt.includes('teardown 40%'), envPrompt);

const plantEvents: Array<Record<string, unknown>> = [];
executePlantToolCall(
  'focus_plant_unit',
  { narration: 'Turning on plant sound on R-100.', focusedUnit: 'r100', physicsAudioEnabled: true, cinemaMode: true },
  { ctx: plantCtx, workingInput: structuredClone(BASELINE_PLANT_INPUT), touchedUnits: [], touchedTopics: [] },
  (ev) => plantEvents.push(ev as unknown as Record<string, unknown>),
);
const focusAction = (plantEvents.find((e) => e.type === 'action')?.action ?? {}) as Record<string, unknown>;
expect('plant focus tool passes physicsAudioEnabled & cinemaMode without workbenchTab', focusAction.physicsAudioEnabled === true && focusAction.cinemaMode === true && !('workbenchTab' in focusAction), focusAction);

if (failures > 0) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall Gibbs engine checks passed');
