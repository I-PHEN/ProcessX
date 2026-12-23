/**
 * Headless validator for the shared industrial MachineBlockSpec contract,
 * Failure Envelopes & Break-It stress presets, universal acoustic channel mapper,
 * PlantPackSpec graph validator, UniversalGibbsAdapter, and Ollama provider hook.
 *
 * Run with `npm run validate:blocks` (or `bun scripts/validate-machine-blocks.ts`).
 */

import {
  buildOpenAiCompatRequest,
  isGibbsConfigured,
  parseOpenAiCompatResponse,
  resolveGibbsProvider,
  runGibbsTurn,
} from '../src/lib/gibbs/engine';
import { universalChannelsToPhysicsAudio } from '../src/lib/machine/acousticChannels';
import { type PlantPackSpec, validatePlantPackGraph } from '../src/lib/machine/blockSpec';
import {
  buildUniversalMachineBrief,
  buildUniversalReceiptSources,
  canRunUniversalTryTool,
  createUniversalGibbsHandler,
} from '../src/lib/machine/gibbsAdapter';
import { LAB_OVERVIEWS } from '../src/data/labOverviews';
import { getMachineBlock, listMachineBlocks } from '../src/lib/machine/registry';

let failures = 0;
function expect(label: string, ok: boolean, detail?: unknown) {
  if (ok) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label}`, detail ?? '');
  }
}

const blocks = listMachineBlocks();

console.log('1. registry completeness & baseline health');
expect('at least the 5 first blocks, each registered once', blocks.length >= 5 && new Set(blocks.map((b) => b.slug)).size === blocks.length, blocks.map((b) => b.id));
for (const block of blocks) {
  const parsed = block.inputSchema.safeParse(block.baselineInput);
  expect(`${block.id} (${block.slug}) baseline parses`, parsed.success, parsed.success ? undefined : parsed.error.issues);
  expect(
    `${block.id} declares ports, controls, readouts, >=3 stressPresets`,
    block.ports.length >= 3 && block.controls.length >= 5 && block.readouts.length >= 4 && block.stressPresets.length >= 3,
    { ports: block.ports.length, controls: block.controls.length, readouts: block.readouts.length, stress: block.stressPresets.length },
  );

  const result = block.solve(block.baselineInput);
  const report = block.evaluateFailures(result);
  expect(
    `${block.id} baseline solves normal ($0, 0 h, no trip)`,
    report.severity === 'normal' && report.totalRepairUsd === 0 && report.totalDowntimeHrs === 0 && !report.interlockTripped,
    report,
  );

  const ports = block.evaluatePorts(result);
  expect(
    `${block.id} port readings all finite`,
    ports.length === block.ports.length && ports.every((p) => Number.isFinite(p.value)),
    ports,
  );
  expect(
    `${block.id} readout values all finite`,
    block.readouts.every((r) => Number.isFinite(r.getValue(result))),
  );
}

console.log('\n1b. views and parts exist in the lab (the universal Gibbs adapter offers these by name)');
/** Names the block offers that its lab's camera views or 3D parts do not have. */
function unknownNames(block: { slug: string; cameraPresets: readonly string[]; partIds: readonly string[] }): string[] {
  const lab = LAB_OVERVIEWS.find((e) => e.overview.slug === block.slug);
  if (!lab) return [`no lab vocabulary for "${block.slug}" in src/data/labOverviews.ts`];
  const parts = lab.vocab.partsAt(0);
  return [
    ...block.cameraPresets.filter((v) => !lab.vocab.views.has(v)).map((v) => `view "${v}"`),
    ...block.partIds.filter((p) => !parts.has(p)).map((p) => `part "${p}"`),
  ];
}
for (const block of blocks) {
  const unknown = unknownNames(block);
  expect(
    `${block.id} offers only real views and parts`,
    unknown.length === 0 && block.partIds.length > 0 && block.cameraPresets.length > 0,
    unknown,
  );
}
{
  const bad = { ...blocks[0], cameraPresets: ['no_such_view'], partIds: ['no_such_part'] };
  expect('an unknown view and an unknown part are both caught', unknownNames(bad).length === 2, unknownNames(bad));
}

console.log('\n2. Break-It stress presets & acoustic bounds');
let totalPresets = 0;
for (const block of blocks) {
  for (const preset of block.stressPresets) {
    totalPresets += 1;
    const candidate = { ...block.baselineInput, ...preset.patch };
    const parsed = block.inputSchema.safeParse(candidate);
    expect(`${block.id}/${preset.id} validates against inputSchema`, parsed.success, parsed.success ? undefined : parsed.error.issues);
    if (!parsed.success) continue;

    const result = block.solve(parsed.data);
    const report = block.evaluateFailures(result);
    expect(
      `${block.id}/${preset.id} triggers trip/damage with positive cost & downtime`,
      (report.severity === 'trip' || report.severity === 'damage') &&
        report.totalRepairUsd > 0 &&
        report.totalDowntimeHrs > 0,
      { severity: report.severity, repairUsd: report.totalRepairUsd, downtimeHrs: report.totalDowntimeHrs, codes: report.consequences.map((c) => c.code) },
    );

    const channels = block.toAcousticChannels(result);
    const audio = universalChannelsToPhysicsAudio(channels);
    const boundsOk =
      Number.isFinite(audio.motorHumHz) && audio.motorHumHz >= 14 && audio.motorHumHz <= 90 &&
      Number.isFinite(audio.bladePassHz) && audio.bladePassHz >= 60 && audio.bladePassHz <= 520 &&
      Number.isFinite(audio.motorHumGain) && audio.motorHumGain >= 0 && audio.motorHumGain <= 0.3 &&
      Number.isFinite(audio.flowWhooshGain) && audio.flowWhooshGain >= 0 && audio.flowWhooshGain <= 0.18 &&
      Number.isFinite(audio.cavitationIntensity) && audio.cavitationIntensity >= 0 && audio.cavitationIntensity <= 1 &&
      Number.isFinite(audio.vaporHissGain) && audio.vaporHissGain >= 0 && audio.vaporHissGain <= 0.16 &&
      Number.isFinite(audio.floodChugRateHz) && audio.floodChugRateHz >= 0.8 && audio.floodChugRateHz <= 5.0 &&
      Number.isFinite(audio.floodChugGain) && audio.floodChugGain >= 0 && audio.floodChugGain <= 0.34 &&
      Number.isFinite(audio.weepDripGain) && audio.weepDripGain >= 0 && audio.weepDripGain <= 0.14 &&
      Number.isFinite(audio.agitatorRumbleHz) && audio.agitatorRumbleHz >= 16 && audio.agitatorRumbleHz <= 80 &&
      Number.isFinite(audio.agitatorGain) && audio.agitatorGain >= 0 && audio.agitatorGain <= 0.18 &&
      Number.isFinite(audio.thermalBoilGain) && audio.thermalBoilGain >= 0 && audio.thermalBoilGain <= 0.34 &&
      Number.isFinite(audio.psvShriekGain) && audio.psvShriekGain >= 0 && audio.psvShriekGain <= 0.4 &&
      Number.isFinite(audio.psvPitchHz) && audio.psvPitchHz >= 1200 && audio.psvPitchHz <= 3600;
    expect(`${block.id}/${preset.id} audio params strictly clamped`, boundsOk, audio);
    expect(
      `${block.id}/${preset.id} acoustic alert elevated (${channels.alertLevel})`,
      channels.alertLevel === 'caution' || channels.alertLevel === 'alarm',
      channels,
    );
  }
}
expect('every block had its stress presets tested', totalPresets >= 3 * blocks.length, totalPresets);

console.log('\n3. PlantPackSpec graph validation');
const validBiodieselPack: PlantPackSpec = {
  id: 'biodiesel-partner-1',
  name: 'Biodiesel Train Alpha',
  industry: 'biodiesel',
  description: 'Declarative graph reusing ProcessX blocks for Ghana Biodiesel Partner #1.',
  units: [
    { id: 'P-100', blockSlug: 'pump', label: 'Feed Pump' },
    { id: 'R-100', blockSlug: 'cstr', label: 'Reactor' },
    { id: 'E-100', blockSlug: 'heat-exchanger', label: 'Effluent Cooler' },
    { id: 'V-102', blockSlug: 'flash-drum', label: 'Methanol Flash Drum' },
    { id: 'T-101', blockSlug: 'distillation', label: 'Purification Column' },
  ],
  connections: [
    { id: 'S-1', fromUnit: 'P-100', fromPort: 'discharge_out', toUnit: 'R-100', toPort: 'feed_in', kind: 'material' },
    { id: 'S-2', fromUnit: 'R-100', fromPort: 'effluent_out', toUnit: 'E-100', toPort: 'hot_in', kind: 'material' },
    { id: 'S-3', fromUnit: 'E-100', fromPort: 'hot_out', toUnit: 'V-102', toPort: 'feed_in', kind: 'material' },
    { id: 'S-7', fromUnit: 'V-102', fromPort: 'liquid_out', toUnit: 'T-101', toPort: 'feed_in', kind: 'material' },
  ],
};
const validCheck = validatePlantPackGraph(validBiodieselPack, getMachineBlock);
expect('valid 5-unit biodiesel pack passes', validCheck.ok, validCheck.errors);

const badPack: PlantPackSpec = {
  ...validBiodieselPack,
  connections: [
    { id: 'BAD-KIND', fromUnit: 'E-100', fromPort: 'duty_transfer', toUnit: 'R-100', toPort: 'feed_in', kind: 'material' },
    { id: 'BAD-PORT', fromUnit: 'P-100', fromPort: 'no_such_port', toUnit: 'R-100', toPort: 'feed_in', kind: 'material' },
  ],
};
const badCheck = validatePlantPackGraph(badPack, getMachineBlock);
expect('mismatched port kind and missing port rejected', !badCheck.ok && badCheck.errors.length >= 2, badCheck.errors);

console.log('\n4. UniversalGibbsAdapter');
const pumpBlock = getMachineBlock('pump')!;
const pumpHandler = createUniversalGibbsHandler(pumpBlock);
const pumpRes = pumpBlock.solve(pumpBlock.baselineInput);
const pumpFail = pumpBlock.evaluateFailures(pumpRes);
const brief = buildUniversalMachineBrief(pumpBlock, pumpBlock.baselineInput, pumpRes, pumpFail);
const sources = buildUniversalReceiptSources(pumpBlock, pumpRes, pumpFail);
expect('machine brief lists unit, ports, stress presets', brief.includes('P-100') && brief.includes('TYPED PORTS:') && brief.includes('deadhead'), brief);
expect('receipt sources include labeled readouts & ports', sources.some((s) => s.label === 'P-100 Flow') && sources.some((s) => s.label === 'P-100 Suction Flow'), sources);

expect('blocks unrequested Try edits', !canRunUniversalTryTool([{ role: 'user', content: 'what if I shut the discharge valve?' }]));
expect('allows explicit Break-It request', canRunUniversalTryTool([{ role: 'user', content: 'run the deadhead stress test' }]));
expect('blocks Try edits during paused walkthrough', !canRunUniversalTryTool([{ role: 'user', content: 'run the deadhead stress test' }], true));

const emitted: Array<Record<string, unknown>> = [];
const refusedOut = pumpHandler.executeTool(
  'set_machine_controls',
  { narration: 'Shutting valve.', patch: { valveOpeningPct: 0 } },
  { workingInput: { ...pumpBlock.baselineInput }, baselineInput: { ...pumpBlock.baselineInput }, allowTryTools: false, autopsyLocked: false },
  (ev) => emitted.push(ev as unknown as Record<string, unknown>),
);
expect('executeTool refuses unrequested control mutation', refusedOut.refused === true && emitted.length === 0, refusedOut);

const stressOut = pumpHandler.executeTool(
  'run_stress_test',
  { narration: 'Deadheading P-100.', presetId: 'deadhead' },
  { workingInput: { ...pumpBlock.baselineInput }, baselineInput: { ...pumpBlock.baselineInput }, allowTryTools: true, autopsyLocked: false },
  (ev) => emitted.push(ev as unknown as Record<string, unknown>),
);
const stressFailures = (stressOut.failures ?? {}) as Record<string, unknown>;
expect(
  'executeTool applies deadhead stress preset with repair cost',
  stressOut.ok === true && Number(stressFailures.totalRepairUsd) > 0 && emitted.length === 1,
  stressOut,
);

console.log('\n4b. the adapter follows a paused story and shares the lab stage tools');
{
  const pump = LAB_OVERVIEWS.find((e) => e.overview.slug === 'pump')!.overview;
  const handler = createUniversalGibbsHandler(pumpBlock, pump);
  const names = handler.functionDeclarations.map((d) => (d as { name: string }).name);
  expect('offers point_and_pin and play_overview_stop', names.includes('point_and_pin') && names.includes('play_overview_stop'), names);
  expect('without an overview it offers neither', pumpHandler.functionDeclarations.length === 3);

  const state = (paused: boolean) => ({
    workingInput: { ...pumpBlock.baselineInput }, baselineInput: { ...pumpBlock.baselineInput }, allowTryTools: true, autopsyLocked: false, paused,
  });
  const run = (name: string, args: Record<string, unknown>, paused = false) => {
    const events: Array<Record<string, unknown>> = [];
    const out = handler.executeTool(name, args, state(paused), (ev) => events.push(ev as unknown as Record<string, unknown>));
    return { out, events };
  };
  const pinned = run('point_and_pin', { partId: 'impeller', readouts: ['head', 'made_up'] });
  const action = pinned.events[0]?.action as { kind?: string; labels?: unknown[] } | undefined;
  expect('point_and_pin lights a real part with real readouts only', action?.kind === 'lab_stage' && action.labels?.length === 1, pinned);
  expect('point_and_pin refuses an unknown part', 'error' in run('point_and_pin', { partId: 'nope' }).out);
  for (const [name, args] of [
    ['set_machine_controls', { patch: { valveOpeningPct: 0 } }],
    ['run_stress_test', { presetId: 'deadhead' }],
    ['play_overview_stop', { stopId: pump.story.beats[0].id }],
    ['focus_machine_view', { narration: 'x', mode: 'quiz' }],
  ] as const) {
    const { out, events } = run(name, args, true);
    expect(`a paused story refuses ${name}`, out.refused === true && events.length === 0, out);
  }
  expect('a paused story still lets Gibbs point', run('point_and_pin', { partId: 'impeller' }, true).events.length === 1);

  const step = { title: 'Speed into pressure', index: 3, total: 5, narration: 'Liquid slips in at the centre.' };
  const paused = handler.buildSystemPrompt({ mode: 'lab', input: pumpBlock.baselineInput, walkthroughStep: step }, [{ role: 'user', content: 'why?' }]);
  expect('the prompt says which step is paused', paused.includes('WALKTHROUGH PAUSED') && paused.includes(step.title));
  // The number checker reads digits: "two point three" would pass unchecked.
  expect('the last word on numbers is digits, so the checker can read them', paused.lastIndexOf('in digits') > paused.indexOf('HOW YOU ACT'), 'no digits rule');
  expect('the prompt always carries the Show, Try and Teach rules', handler.buildSystemPrompt({ mode: 'lab', input: pumpBlock.baselineInput }, [{ role: 'user', content: 'hi' }]).includes('HOW YOU ACT'));
}

console.log('\n5. Ollama / OpenAI-compatible provider hook');
expect('defaults to Gemini provider', resolveGibbsProvider({}).kind === 'gemini');
const ollamaCfg = resolveGibbsProvider({
  GIBBS_LLM_PROVIDER: 'ollama',
  GIBBS_OLLAMA_URL: 'http://localhost:11434/v1',
  GIBBS_OLLAMA_MODEL: 'qwen2.5:14b',
});
expect('switches to Ollama when env configured', ollamaCfg.kind === 'ollama' && ollamaCfg.model === 'qwen2.5:14b', ollamaCfg);
expect(
  'isGibbsConfigured passes for Ollama without GOOGLE_API_KEY',
  isGibbsConfigured({ GIBBS_LLM_PROVIDER: 'ollama', GIBBS_OLLAMA_URL: 'http://localhost:11434/v1' }).ok,
);
expect(
  'isGibbsConfigured fails for Gemini without GOOGLE_API_KEY',
  !isGibbsConfigured({}).ok,
);

const compatReq = buildOpenAiCompatRequest(
  'qwen2.5:14b',
  'SYS',
  [{ role: 'user', parts: [{ text: 'hello' }] }],
  pumpHandler.functionDeclarations,
  true,
  0.2,
);
const compatTools = (compatReq.tools ?? []) as Array<{ function: { parameters: { type: string } } }>;
expect('OpenAI-compat request lowercases schema types', compatTools.length === 3 && compatTools[0].function.parameters.type === 'object', compatTools[0]);

const parsedCompat = parseOpenAiCompatResponse({
  choices: [
    {
      message: {
        content: null,
        tool_calls: [{ id: 'c1', type: 'function', function: { name: 'run_stress_test', arguments: '{"presetId":"deadhead","narration":"Testing"}' } }],
      },
    },
  ],
});
expect(
  'parseOpenAiCompatResponse maps tool_calls back to GeminiContent',
  parsedCompat?.parts[0]?.functionCall?.name === 'run_stress_test',
  parsedCompat,
);

// End-to-end mocked Ollama tool call + catch-and-rewrite + Math Receipt
const realFetch = globalThis.fetch;
const ollamaReplies = [
  { choices: [{ message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'run_stress_test', arguments: '{"presetId":"deadhead"}' } }] } }] },
  { choices: [{ message: { content: 'Deadhead pushed repair cost to $6800 and pressure to 999 bar.' } }] },
  { choices: [{ message: { content: 'Deadhead pushed repair cost to $6800 with 18 h downtime.' } }] },
];
let oCall = 0;
globalThis.fetch = (async () =>
  new Response(JSON.stringify(ollamaReplies[oCall++]), { status: 200 })) as typeof fetch;

const oTurn = await runGibbsTurn({
  apiKey: '',
  models: ['ignored'],
  provider: { kind: 'ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:14b' },
  systemPrompt: 'UNIT P-100',
  contents: [{ role: 'user', parts: [{ text: 'Run deadhead stress test' }] }],
  functionDeclarations: pumpHandler.functionDeclarations,
  executeTool: () => ({ totalRepairUsd: 6800, totalDowntimeHrs: 18 }),
  getReceiptSources: () => [
    { label: 'P-100 estimated repair cost', value: 6800, display: '$6,800' },
    { label: 'P-100 estimated downtime', value: 18, display: '18 h' },
  ],
});
globalThis.fetch = realFetch;

if ('error' in oTurn) {
  expect('mocked Ollama turn succeeded', false, oTurn.error);
} else {
  expect('Ollama turn ran tool, caught 999, rewrote & verified', oTurn.verified && !oTurn.text.includes('999') && oTurn.toolsUsed.includes('run_stress_test') && Boolean(oTurn.caughtAndRewritten?.resolved), oTurn);
  expect('Ollama turn populated Math Receipt', oTurn.receipt.some((r) => r.source === 'P-100 estimated repair cost'), oTurn.receipt);
}

if (failures > 0) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nall machine block checks passed');
