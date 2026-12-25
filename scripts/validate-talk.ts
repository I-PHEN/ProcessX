/**
 * Live talk: Gibbs hears when a student has finished, does not cut off someone who pauses to think,
 * and does not mistake a noisy room for a voice.
 *
 *   bun scripts/validate-talk.ts
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { backWords } from '../src/lib/gibbs/aiRest';
import { limitCodeOf, limitFrom, limitWords, LIMIT_WORDS, nextAllowanceAt } from '../src/lib/gibbs/limits';
import { runGibbsTurn } from '../src/lib/gibbs/engine';
import { voiceSecret } from '../src/lib/server/gibbsVoice';
import { onlyLooks, pagesFor, withNote } from '../src/lib/gibbs/notebook';
import { STORY_MORE, STORY_OFFER, storyWish } from '../src/lib/gibbs/backToStory';
import { PUMP_PARTS } from '../src/data/pump/partNotes';
import { askableParts, partsAskedFor, shownName } from '../src/lib/gibbs/showParts';
import { BASELINE_PUMP_INPUT } from '../src/lib/pump/schema';
import { solvePump } from '../src/lib/pump/solver';
import { buildPumpSpatialTargets } from '../src/lib/three/pumpSpatial';
import { HEAD_START_MS, SPEECH_END, SpeechEnd, type SpeechState } from '../src/lib/audio/speechEnd';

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

/** Plays [loudness, ms] pieces at 50 ms steps; returns the final state and when it came. */
function hear(pieces: Array<[number, number]>): { state: SpeechState; atMs: number } {
  const ear = new SpeechEnd();
  let t = 0;
  let state: SpeechState = 'waiting';
  let n = 0;
  for (const [level, ms] of pieces) {
    for (const end = t + ms; t < end; t += 50) {
      n += 1;
      // A real voice rises and falls; so does the wobble of a room.
      state = ear.push(level * (0.75 + 0.5 * Math.abs(Math.sin(n * 0.9))), t);
      if (state === 'finished' || state === 'nothing') return { state, atMs: t };
    }
  }
  return { state, atMs: t };
}

const QUIET = 0.002;
const VOICE = 0.08;

console.log('Out of questions');
const day = { status: 429, detail: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier 20 41s' };
const minute = { status: 429, detail: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier 5 20s' };
check('the day is over only when every model says so', () => {
  assert.equal(limitFrom([day, day, day]), 'DAY_LIMIT');
  assert.equal(limitFrom([day, minute]), 'BUSY');
  assert.equal(limitFrom([day, { status: 0, detail: 'too slow' }]), null);
  assert.equal(limitFrom([day, { status: 503, detail: '' }]), null);
  assert.equal(limitFrom([]), null);
});
check('a student never reads a raw error', () => {
  for (const r of [[day], [minute], [{ status: 500, detail: 'INTERNAL' }], [{ status: 0, detail: 'fetch failed' }]]) assert.doesNotMatch(limitWords(r), /HTTP|Gemini|429|quota|FreeTier|fetch/i);
  assert.equal(limitCodeOf(limitWords([day])), 'DAY_LIMIT');
  assert.equal(limitCodeOf(limitWords([minute])), 'BUSY');
  assert.equal(limitCodeOf(LIMIT_WORDS.failed), null);
});
check('he is back at midnight in California: 8 am in Ghana in winter, 7 am in summer', () => {
  assert.equal(new Date(nextAllowanceAt(Date.UTC(2026, 11, 25, 9, 30))).toISOString(), '2026-12-26T08:00:00.000Z');
  assert.equal(new Date(nextAllowanceAt(Date.UTC(2026, 11, 25, 7, 59, 59))).toISOString(), '2026-12-25T08:00:00.000Z');
  assert.equal(new Date(nextAllowanceAt(Date.UTC(2026, 6, 1, 12))).toISOString(), '2026-07-02T07:00:00.000Z');
  // The nights the clocks change there.
  assert.equal(new Date(nextAllowanceAt(Date.UTC(2027, 2, 14, 9))).toISOString(), '2027-03-15T07:00:00.000Z');
  assert.equal(new Date(nextAllowanceAt(Date.UTC(2026, 10, 1, 8))).toISOString(), '2026-11-02T08:00:00.000Z');
});
check('the time reads like a person would say it', () => {
  const noon = new Date(2026, 11, 25, 12).getTime();
  assert.match(backWords(new Date(2026, 11, 25, 20).getTime(), noon, 'en-US'), /^at 8:00\sPM$/);
  assert.match(backWords(new Date(2026, 11, 26, 8).getTime(), noon, 'en-US'), /^tomorrow at 8:00\sAM$/);
});
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(`{"error":{"code":429,"details":[{"quotaId":"${day.detail.split(' ')[0]}","quotaValue":"20"}]}}`, { status: 429 })) as unknown as typeof fetch;
  const t = await runGibbsTurn({ apiKey: 'test', models: ['a', 'b'], systemPrompt: '', functionDeclarations: [], contents: [{ role: 'user', parts: [{ text: 'Why?' }] }], executeTool: () => ({}) });
  globalThis.fetch = realFetch;
  check('a real refusal from Google comes out as those words', () => assert.deepEqual(t, { error: LIMIT_WORDS.day }));
}

console.log('Hearing the end of a question');
check('a question then silence ends about 1.3 s after the last word', () => {
  const r = hear([[QUIET, 600], [VOICE, 2000], [QUIET, 4000]]);
  assert.equal(r.state, 'finished');
  assert.ok(r.atMs >= 2600 + 1200 && r.atMs <= 2600 + 1600, `${r.atMs}`);
});
check('a one second pause to think does not cut them off', () => {
  const r = hear([[QUIET, 400], [VOICE, 900], [QUIET, 1000], [VOICE, 900], [QUIET, 3000]]);
  assert.equal(r.state, 'finished');
  assert.ok(r.atMs > 3200, `ended at ${r.atMs}`);
});
check('talking straight away works', () => {
  assert.equal(hear([[VOICE, 1500], [QUIET, 3000]]).state, 'finished');
});
check('a soft voice in a quiet room is heard', () => {
  assert.equal(hear([[0.001, 500], [0.02, 1500], [0.001, 3000]]).state, 'finished');
});
check('a steady fan is not a voice', () => {
  assert.equal(hear([[0.02, 12_000]]).state, 'nothing');
});
check('a voice over that fan is heard, and its end too', () => {
  assert.equal(hear([[0.015, 1500], [0.12, 1800], [0.015, 3000]]).state, 'finished');
});
check('a knock on the desk is not a question', () => {
  assert.equal(hear([[QUIET, 1000], [0.3, 100], [QUIET, 12_000]]).state, 'nothing');
});
check('saying nothing gives up after nine seconds', () => {
  const r = hear([[QUIET, 20_000]]);
  assert.deepEqual([r.state, r.atMs], ['nothing', SPEECH_END.idleMs]);
});
check('a speech without end is taken at 25 seconds', () => {
  const r = hear([[VOICE, 60_000]]);
  assert.deepEqual([r.state, r.atMs], ['finished', SPEECH_END.maxMs]);
});

check('a head start: quiet is counted from the last word, and speaking again resets it', () => {
  const ear = new SpeechEnd();
  let t = 0;
  const play = (level: number, ms: number) => {
    for (const end = t + ms; t < end; t += 50) ear.push(level, t);
  };
  play(QUIET, 600);
  assert.equal(ear.quietFor(t), 0, 'silence before the first word is not a pause');
  play(VOICE, 1000);
  play(QUIET, HEAD_START_MS + 50);
  assert.ok(ear.quietFor(t) >= HEAD_START_MS && HEAD_START_MS < SPEECH_END.pauseMs);
  play(VOICE, 100);
  assert.ok(ear.quietFor(t) < 100, 'they carried on');
});

console.log('You and Gibbs');
const note = (id: string, machine: string, question: string, answer = 'Because.') => ({ id, machine, question, answer, shown: [] });
check('the machine in front of the student comes first, the others by last asked', () => {
  const pages = pagesFor([note('4', 'boiler', 'd'), note('3', 'pump', 'c'), note('2', 'cstr', 'b'), note('1', 'pump', 'a')], 'cstr');
  assert.deepEqual(pages.map((p) => [p.machine, p.notes.length]), [['cstr', 1], ['boiler', 1], ['pump', 2]]);
  assert.deepEqual(pagesFor([note('1', 'pump', 'a')], 'cstr').map((p) => p.machine), ['pump'], 'no empty page');
});
check('asking the same thing again keeps one note, with the new answer', () => {
  const notes = withNote([note('1', 'pump', 'Why does it rattle?', 'old')], note('2', 'pump', 'why does it rattle? ', 'new'));
  assert.deepEqual(notes.map((n) => n.answer), ['new']);
  assert.equal(withNote([note('1', 'cstr', 'Why?')], note('2', 'pump', 'Why?')).length, 2, 'another machine is another question');
});
check('the notebook never outgrows the device', () => {
  let notes: ReturnType<typeof withNote> = [];
  for (let i = 0; i < 200; i++) notes = withNote(notes, note(String(i), 'pump', `q${i}`, 'x'.repeat(9000)));
  assert.ok(notes.length <= 80 && notes[0].question === 'q199' && notes[0].answer.length <= 1200);
});
check('"Show me again" can look but never change the machine or walk the student away', () => {
  const kept = onlyLooks([
    { kind: 'lab_stage', narration: '', partId: 'jacket' },
    { kind: 'update_sliders', narration: '', nextInput: {} },
    { kind: 'play_overview_stop', narration: '', stopId: 'x' },
    { kind: 'pump_view', narration: '', selectPartId: 'impeller', mode: 'quiz', drawerOpen: true },
  ] as unknown as Array<{ kind: string; narration: string }>);
  assert.deepEqual(kept, [
    { kind: 'lab_stage', narration: '', partId: 'jacket' },
    { kind: 'pump_view', narration: '', selectPartId: 'impeller' },
  ]);
});

console.log('One spoken question, one trip');
process.env.GOOGLE_API_KEY = 'test';
check('a story waits: "I am fine", "no more questions" or "continue" goes back to it, asked or not', () => {
  for (const said of [
    "Okay, now I'm fine, it can go back to the walkthrough now.", "I'm good, you can continue.", "That's all, thank you.", 'No more questions.',
    "I don't have any questions.", "Let's go back to the story.", 'Can we go back to the walkthrough please?', 'Continue with the story.', 'Okay, got it.', "No, I'm fine.", 'Never mind.', 'I understand now, thanks.', "Sure, let's go.",
  ]) for (const offered of [true, false]) assert.equal(storyWish(said, offered), 'back', said);
});
check('a bare yes or no only answers him once he has asked', () => {
  for (const said of ['Yes', 'Yh', 'Yeah sure.', 'Okay.']) assert.deepEqual([storyWish(said, true), storyWish(said, false)], ['back', null], said);
  assert.deepEqual([storyWish('No.', true), storyWish('No.', false)], ['more', null]);
  for (const said of ['Not yet.', 'Wait.', 'I have another question.', 'Hold on, one more question.']) assert.equal(storyWish(said, true), 'more', said);
});
check('a real question is never taken for an answer', () => {
  for (const said of [
    'Okay, but why is it hot?', 'Go back to the reactor.', 'Continue explaining the valve.', 'I see steam coming out.', 'Yes, and how hot does it get?',
    'So the pressure is fine now?', 'No, I mean the other valve.', 'What is the story behind this machine?', 'Is it fine to shut the valve?', '',
  ]) for (const offered of [true, false]) assert.equal(storyWish(said, offered), null, said);
});
check('his own two lines are recorded', () => {
  for (const line of [STORY_OFFER, STORY_MORE]) assert.ok(existsSync(`public${line.url}`), line.url);
});
check('"show me" lights every part they named, in any lab, before the AI says a word', () => {
  const pump = askableParts(buildPumpSpatialTargets({ explode: 0 }), PUMP_PARTS, solvePump(BASELINE_PUMP_INPUT));
  const ids = (said: string) => partsAskedFor(said, pump).map((p) => p.id);
  assert.deepEqual(ids('so they say every pump has two part, the suction and the discharge, can u show me here on this pump'), ['suction_line', 'discharge_line']);
  assert.deepEqual(ids('Show me the discharge valve.'), ['fv100']);
  assert.deepEqual(ids('Where is the impeller?'), ['impeller']);
  assert.deepEqual(ids('point to the inlet valve and the check valve'), ['hv101', 'check_valve']);
  // Not asking to see a part, or only naming the machine.
  for (const said of ['Why does the suction matter?', 'Show me how the pump works', 'What is the flow?', 'Show me']) assert.deepEqual(ids(said), [], said);
  assert.equal(shownName('suction', 'inlet pipe'), 'Suction: the inlet pipe');
  assert.equal(shownName('impeller', 'impeller'), 'Impeller');
});
const { BASELINE_CSTR_INPUT } = await import('../src/lib/cstr/schema');
const talk = await import('../src/app/api/talk/route');
const realFetch = globalThis.fetch;
const context = {
  mode: 'lab', workbenchTab: 'operate', drawerOpen: false, inspectorOpen: false, dynamicMode: false, input: BASELINE_CSTR_INPUT,
  baselineInput: null, viewingBaseline: false, shellMode: 'cutaway', colorMode: 'temperature',
  overlays: { flowPath: false, heatPath: false, isolate: false, explode: 0 }, activePresetId: 'overview', selectedPartId: null,
};

async function ask(who: string, replies: Array<{ text: string; finishReason?: string }>, signal?: AbortSignal, extra: object = {}) {
  const models: string[] = [];
  globalThis.fetch = (async (url: string) => {
    models.push(String(url).split('/models/')[1].split(':')[0]);
    const { text, finishReason } = replies[models.length - 1];
    return Response.json({ candidates: [{ finishReason, content: { role: 'model', parts: [{ text }] } }] });
  }) as unknown as typeof fetch;
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(900)], { type: 'audio/webm;codecs=opus' }), 'question');
  form.append('ask', JSON.stringify({ equipment: 'cstr', messages: [], context, talking: true, speak: true, ...extra }));
  const res = await talk.POST(new Request('http://localhost/api/talk', { method: 'POST', body: form, signal, headers: { 'x-forwarded-for': who } }));
  const body = await res.text();
  globalThis.fetch = realFetch;
  return { res, body, models };
}
async function checkAsync(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    throw err;
  }
}

await checkAsync('the reply carries what was heard, his words, and a voice event for them', async () => {
  const { res, body } = await ask('10.0.0.1', [{ text: 'Why the jacket?' }, { text: 'It takes the heat away. Then the tank stays calm.' }]);
  assert.equal(res.status, 200);
  assert.equal(decodeURIComponent(res.headers.get('X-Gibbs-Heard') ?? ''), 'Why the jacket?');
  const events = body.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
  assert.equal(events.filter((e) => e.type === 'delta').map((e) => e.text).join(''), 'It takes the heat away. Then the tank stays calm.');
  assert.deepEqual(events.filter((e) => e.type === 'voice').map((e) => e.text), ['It takes the heat away.', 'Then the tank stays calm.']);
});
check('the voice stays locked to this site, and its key never leaves for another host', () => {
  assert.equal(voiceSecret({ GIBBS_VOICE_SECRET: 'own', BETTER_AUTH_SECRET: 'x' }), 'own');
  // The same sum in Python: hmac.new(b"x", b"gibbs-voice", "sha256").hexdigest()
  assert.equal(voiceSecret({ BETTER_AUTH_SECRET: 'x' }), '23440675d8e0a8d1c25cde18f8b4da9fcf6d7ccf5e7d4c27c8ac0cf836b7d766');
  assert.equal(voiceSecret({ BETTER_AUTH_SECRET: 'x', GIBBS_VOICE_URL: 'https://elsewhere.example' }), '');
  assert.equal(voiceSecret({}), '');
});
await checkAsync('a recording with no words is not a question', async () => {
  const { res, body, models } = await ask('10.0.0.2', [{ text: '' }]);
  assert.deepEqual([res.status, JSON.parse(body).code, models.length], [422, 'NOT_HEARD', 1]);
});
await checkAsync('half a transcript is never acted on, and a lite model never listens', async () => {
  const half = { text: 'Turn the cooling water', finishReason: 'MAX_TOKENS' };
  const { res, models } = await ask('10.0.0.3', [half, half]);
  assert.equal(res.status, 503);
  assert.ok(models.length === 2 && models.every((m) => !m.includes('lite')), models.join());
});
await checkAsync('out of allowance: he says so at once, and it is not a question', async () => {
  globalThis.fetch = (async () => new Response('{"quotaId": "PerDay"}', { status: 429 })) as unknown as typeof fetch;
  const form = new FormData();
  form.append('audio', new Blob([new Uint8Array(900)], { type: 'audio/webm' }), 'question');
  form.append('ask', JSON.stringify({ equipment: 'cstr', messages: [], context }));
  const res = await talk.POST(new Request('http://localhost/api/talk', { method: 'POST', body: form, headers: { 'x-forwarded-for': '10.0.0.5' } }));
  globalThis.fetch = realFetch;
  const said = (await res.json()) as { code: string; backAt: number; error: string };
  assert.deepEqual([res.status, said.code, said.error], [429, 'VOICE_DAY', LIMIT_WORDS.hearDay]);
  assert.ok(said.backAt > Date.now() && said.backAt <= Date.now() + 25 * 3_600_000);
});
await checkAsync('heard, but the day is used up: he says when he is back, and gives every question back', async () => {
  // More tries than anyone may ask in a day or a minute's burst allows, a minute apart.
  const realNow = Date.now;
  for (let i = 0; i < 25; i++) {
    Date.now = () => realNow() + i * 61_000;
    let n = 0;
    globalThis.fetch = (async () => {
      n += 1;
      if (n === 1) return new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: 'Why is it hot?' }] } }] }));
      return new Response('{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}', { status: 429 });
    }) as unknown as typeof fetch;
    const form = new FormData();
    form.append('audio', new Blob([new Uint8Array(900)], { type: 'audio/webm' }), 'question');
    form.append('ask', JSON.stringify({ equipment: 'cstr', messages: [], context }));
    const res = await talk.POST(new Request('http://localhost/api/talk', { method: 'POST', body: form, headers: { 'x-forwarded-for': '10.0.0.9' } }));
    const events = (await res.text()).split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)) as { type: string; code?: string; backAt?: number; message?: string });
    const err = events.find((e) => e.type === 'error');
    assert.deepEqual([res.status, err?.code, err?.message], [200, 'DAY_LIMIT', LIMIT_WORDS.day], `try ${i + 1}`);
    assert.ok((err?.backAt ?? 0) > Date.now());
  }
  Date.now = realNow;
  globalThis.fetch = realFetch;
});
await checkAsync('"I am fine, go back" while a story waits: one listen, no answer from the AI, no question used up', async () => {
  for (let i = 0; i < 25; i++) {
    const { res, models } = await ask('10.0.0.6', [{ text: "I'm fine now, go back to the story." }], undefined, { story: 'paused' });
    assert.deepEqual([res.status, res.headers.get('X-Gibbs-Story'), models.length], [204, 'back', 1]);
  }
  const { res } = await ask('10.0.0.6', [{ text: 'Yes, but why does it bang?' }, { text: 'Because the gas runs back.' }], undefined, { story: 'offered' });
  assert.deepEqual([res.status, res.headers.get('X-Gibbs-Story')], [200, null], 'a question still gets its answer');
});
await checkAsync('carrying on after a pause does not use up a question', async () => {
  for (let i = 0; i < 25; i++) {
    const { res, models } = await ask('10.0.0.4', [{ text: 'Turn the' }], AbortSignal.abort());
    assert.ok(res.status === 499 && models.length <= 1);
  }
  const { res } = await ask('10.0.0.4', [{ text: 'Turn the water down.' }, { text: 'Done.' }]);
  assert.equal(res.status, 200, 'a real question still goes through');
});

console.log(`\n${passed} talk checks passed.`);
