/**
 * Offline checks for the shared Gibbs engine: the number check, the learner prompt and a full
 * tool-calling turn against a fake Gemini. Run with `bun scripts/test-gibbs-engine.ts`.
 */
import { buildMathReceipt, checkReplyNumbers, runGibbsTurn, selectGibbsModels } from '../src/lib/gibbs/engine';
import { formatGibbsEnvironmentPrompt } from '../src/lib/gibbs/environment';
import { composeGibbsSystemPrompt, GibbsProbesSchema, LearnerProfileSchema } from '../src/lib/gibbs/learner';
import { canRunTryTool, executePlantToolCall, PlantGibbsUiContextSchema } from '../src/lib/plant/gibbs';
import { BASELINE_PLANT_INPUT } from '../src/lib/plant/schema';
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

console.log('math receipt & model tier');
const receipt = buildMathReceipt('R-100 runs at 74.6 °C with 88% conversion.', telemetry, [
  { label: 'R-100 temperature', value: 74.62, display: '74.6 °C' },
  { label: 'R-100 conversion', value: 0.8761, display: '88 %' },
]);
expect('labeled receipt matches temp & conversion', receipt.length === 2 && receipt[0].source === 'R-100 temperature' && receipt[1].source === 'R-100 conversion', receipt);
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
