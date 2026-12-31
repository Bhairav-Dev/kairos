import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createPronouncer, numberWords, readLexicon, sentences, spokenText, wholeWords } from '../server/voice-words.mjs';
import { createConversation, findName, overlap, toSomeoneElse, VOICE_NOTE } from '../server/voice-heard.mjs';
import { createVoiceSetup, hashMatches, VOICE_PARTS } from '../server/voice-setup.mjs';
import { createVoiceEngine, VOICES } from '../server/voice-engine.mjs';
import { createVoiceRoutes } from '../server/voice-routes.mjs';
import { voiceCommand, wavFile } from '../cli/talk.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'kairos-voice-'));

test('numbers, money, times, dates and versions are said as words', () => {
  assert.equal(wholeWords(4812), 'four thousand eight hundred twelve');
  assert.equal(wholeWords(0), 'zero');
  assert.equal(wholeWords(1_000_001), 'one million one');
  assert.equal(numberWords('$24.50'), 'twenty-four dollars and fifty cents');
  assert.equal(numberWords('$1'), 'one dollar');
  assert.equal(numberWords('3:30 pm'), 'three thirty P M');
  assert.equal(numberWords('at 9:05'), 'at nine oh five');
  assert.equal(numberWords('15% off'), 'fifteen percent off');
  assert.equal(numberWords('the 3rd and 21st'), 'the third and twenty-first');
  assert.equal(numberWords('in 2026 and 1999'), 'in twenty twenty-six and nineteen ninety-nine');
  assert.equal(numberWords('12/17'), 'December seventeenth');
  assert.equal(numberWords('1,250 shirts'), 'one thousand two hundred fifty shirts');
  assert.equal(numberWords('v0.2.33'), 'version zero point two point thirty-three');
  assert.equal(numberWords('order #4812'), 'order number four thousand eight hundred twelve');
  assert.equal(numberWords('5551234567'), 'five five five one two three four five six seven');
  assert.equal(numberWords('2.5'), 'two point five');
});

test('a reply is said, not read: code, tables and links stay in the chat', () => {
  const said = spokenText('## Orders\n\nTwo **orders** need labels:\n\n- one\n- two\n\n```js\nx()\n```\n\n```py\ny()\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nSee [the shop](https://x.example). Done — next? `npm test` ran. Visit https://a.example/x now.');
  assert.match(said, /^Orders\. Two orders need labels: one\. two\./);
  assert.equal(said.match(/The code is in the chat/g)?.length, 1, 'once, however many blocks');
  assert.equal(said.match(/table in the chat/g)?.length, 1);
  assert.match(said, /See the shop\. Done, next\? npm test ran\. Visit a link now\./);
  assert.doesNotMatch(said, /[*#|`\[\]]/);
});

test('sentences come out while the reply is written, and the last one when it ends', () => {
  assert.deepEqual(sentences('Hello there. How are', false), { done: ['Hello there.'], rest: 'How are' });
  assert.deepEqual(sentences('Hello there. How are you?', false).done, ['Hello there.'], 'the last stop may not be the end yet');
  assert.deepEqual(sentences('Hello there. How are you?', true).done, ['Hello there.', 'How are you?']);
  assert.deepEqual(sentences('Ask Dr. Lee about it. Then go.', true).done, ['Ask Dr. Lee about it.', 'Then go.']);
  const long = `${'word, '.repeat(60)}end.`;
  assert.ok(sentences(long, true, 120).done.every(p => p.length <= 125), 'a long sentence is cut at commas');
  const first = sentences('Start with the actual cost of the hoodie itself, including blanks, printing, and labor, since that number sets your floor. Then add.', true).done;
  assert.ok(first[0].length <= 80 && first.length >= 3, `the first piece is short: ${JSON.stringify(first)}`);
});

test('the sounds: known words, endings, two words joined, letters, own words, and nothing dropped', () => {
  const lex = readLexicon(['label l ˈ A b ə l', 'want w ˈ ɑ n t', 'ship ʃ ˈ ɪ p', 'screen s k ɹ ˈ i n', 'print p ɹ ˈ ɪ n t', 'the ð i', 'apple ˈ æ p ə l',
    'a A', 'p p ˈ i', 'i ˈ I', 'kiss k ˈ ɪ s', 'stock s t ˈ ɑ k', 'zork z ˈ ɔ ɹ k', 'and ˈ æ n d', 'mak m ˈ A k', 'make m ˈ A k', 'two t ˈ u'].join('\n'));
  const say = createPronouncer(lex);
  assert.equal(say.word('labels'), 'lˈAbəlz');
  assert.equal(say.word('wanted'), 'wˈɑntᵻd');
  assert.equal(say.word('shipped'), 'ʃˈɪpt');
  assert.equal(say.word('shipping'), 'ʃˈɪpɪŋ');
  assert.equal(say.word('kisses'), 'kˈɪsᵻz');
  assert.equal(say.word('making'), 'mˈAkɪŋ');
  assert.equal(say.word('screenprint'), 'skɹˈinpɹˌɪnt');
  assert.equal(say.word('restock'), 'ɹˌistˈɑk');
  assert.equal(say.word('Printify'), 'pɹˈɪntəfˌI');
  assert.equal(say.word('API'), 'ApˈiˈI', 'letters: A, P, I');
  assert.equal(say.word('the', 'ˈæpəl'), 'ði', '"the" before a vowel');
  assert.equal(say.word('the', 'lˈAbəl'), 'ðə');
  assert.ok(say.word('zorkapple').length > 0, 'an unknown word is built from pieces, not left out');
  assert.equal(say.sentence('The labels, and 2 apples.'), 'ðə lˈAbəlz, ənd tˈu ˈæpəlz.');
});

test('was it said to Kairos: its name, a conversation, someone else, its own voice, listening sounds, stop, bye', () => {
  let t = 1_000_000;
  const c = createConversation({ openSeconds: 30, now: () => t });
  assert.equal(c.judge('What time is it?').for, 'other', 'no name, no conversation');
  const named = c.judge('Kairos, how many orders came in today?');
  assert.deepEqual([named.for, named.act, named.text], ['me', 'answer', 'How many orders came in today?']);
  t += 5000;
  assert.equal(c.judge('And yesterday?').for, 'me', 'a follow-up in the conversation');
  assert.equal(c.judge('Honey, can you grab the mail?').for, 'other');
  assert.equal(c.judge('Sam, did you feed the dog?').for, 'other');
  assert.equal(c.judge('Honey did you feed the dog?').for, 'other', 'without the comma too');
  assert.equal(c.judge('Okay, print them.').for, 'me', '"Okay," is not a name');
  c.saying('Two of them still need shipping labels.', 3);
  t += 500;
  assert.equal(c.judge('two of them still need shipping labels', { speaking: true }).for, 'echo');
  assert.equal(c.judge('mm-hm', { speaking: true }).for, 'listening');
  const stop = c.judge('Wait.', { speaking: true });
  assert.deepEqual([stop.for, stop.act], ['me', 'stop']);
  const cut = c.judge('Dob.', { speaking: true });
  assert.deepEqual([cut.for, cut.act], ['me', 'stop'], 'one word over its voice is someone cutting in');
  assert.equal(c.judge('Yeah.', { speaking: true }).for, 'listening');
  assert.equal(c.judge('Thanks, that\'s all.').closes, true);
  t += 60_000;
  assert.equal(c.judge('What about tomorrow?').for, 'other', 'the conversation closed after a while');
  const onlyName = c.judge('Kairos?');
  assert.deepEqual([onlyName.for, onlyName.act], ['me', 'none']);
  assert.equal(findName('Hey Kyros what is up')?.rest, 'What is up');
  assert.equal(findName('I told Kairos about it')?.rest, 'I told Kairos about it', 'inside a sentence the name stays');
  assert.equal(findName('Is it raining, Kairos?')?.rest, 'Is it raining?');
  assert.equal(findName('Carlos, come here'), null);
  assert.equal(toSomeoneElse('Yes, do it'), false);
  assert.ok(overlap('need shipping labels', 'two of them still need shipping labels') === 1);
  assert.match(VOICE_NOTE, /Said out loud/);
});

/* -------------------------------------------------------------- setup */

function fakeServer(files, { failFirst = new Set(), truncateFirst = new Set() } = {}) {
  const seen = [];
  const fetchImpl = async (url, { headers = {} } = {}) => {
    seen.push({ url, range: headers.range ?? null });
    const body = files.get(url);
    if (!body) return new Response('missing', { status: 404 });
    if (failFirst.has(url)) { failFirst.delete(url); return new Response(Buffer.from('not the file at all'), { status: 200 }); }
    if (truncateFirst.has(url)) { truncateFirst.delete(url); return new Response(body.subarray(0, Math.floor(body.length / 2)), { status: 200 }); }
    const m = /bytes=(\d+)-/.exec(headers.range ?? '');
    return m ? new Response(body.subarray(Number(m[1])), { status: 206 }) : new Response(body, { status: 200 });
  };
  return { fetchImpl, seen };
}
const sha = b => `sha256:${createHash('sha256').update(b).digest('hex')}`;

test('setup: every file checked, a cut download goes on from where it stopped, a wrong file is never kept', async () => {
  const dir = temp();
  try {
    const parts = VOICE_PARTS.filter(p => p.id === 'vad');
    const body = Buffer.alloc(643854, 7);
    const url = parts[0].files[0].url;
    // The real Silero file's checksum cannot match fake bytes: a wrong file is removed after two tries.
    const { fetchImpl } = fakeServer(new Map([[url, body]]));
    const setup = createVoiceSetup({ dir, fetchImpl, platform: 'win32-x64' });
    await setup.start(['vad']);
    assert.match(setup.status().error, /did not match its checksum twice/);
    assert.equal(existsSync(join(dir, 'vad', 'silero_vad.onnx')), false);
    assert.equal(existsSync(join(dir, 'vad', 'silero_vad.onnx.part')), false);
    assert.equal(setup.status().parts.find(p => p.id === 'vad').state, 'missing');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('setup with matching files: resumes a part file, refuses one that grew too big, unpacks the engine, and says it is ready', async () => {
  const dir = temp();
  try {
    const original = VOICE_PARTS.map(p => ({ ...p, files: p.files.map(f => ({ ...f })) }));
    const files = new Map();
    // Swap in small fake files with their own checksums (the list is shared module state: put it back after).
    for (const p of VOICE_PARTS) for (const f of p.files) {
      const b = Buffer.from(`${p.id}:${f.name}:`.repeat(50));
      files.set(f.url, b); f.size = b.length; f.hash = sha(b);
    }
    try {
      const listen = VOICE_PARTS.find(p => p.id === 'listen'), enc = listen.files[0];
      mkdirSync(join(dir, listen.dir), { recursive: true });
      writeFileSync(join(dir, listen.dir, `${enc.name}.part`), files.get(enc.url).subarray(0, 100));
      const unpacked = [];
      const { fetchImpl, seen } = fakeServer(files, { truncateFirst: new Set([listen.files[1].url]) });
      const setup = createVoiceSetup({ dir, fetchImpl, platform: 'win32-x64', unpack: (tgz, to) => { unpacked.push(to); mkdirSync(to, { recursive: true }); } });
      await setup.start();
      assert.equal(setup.status().error, null, setup.status().error ?? '');
      assert.equal(seen.find(s => s.url === enc.url)?.range, 'bytes=100-', 'went on from 100 bytes');
      assert.equal(readFileSync(join(dir, listen.dir, enc.name)).length, enc.size);
      assert.ok(seen.filter(s => s.url === listen.files[1].url).length >= 2, 'a cut file was fetched again');
      assert.equal(unpacked.length, 2);
      assert.equal(setup.ready(), true);
      assert.equal(setup.status().ready, true);
      assert.equal(existsSync(join(dir, 'downloads')), false, 'the npm packages are not kept');
      // Not for another system.
      assert.equal(createVoiceSetup({ dir, fetchImpl, platform: 'linux-arm64' }).status().parts.find(p => p.id === 'engine').state, 'unavailable');
      setup.remove();
      assert.equal(existsSync(join(dir, listen.dir)), false);
    } finally { VOICE_PARTS.splice(0, VOICE_PARTS.length, ...original); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('checksums: sha256, npm sha512 and a Hugging Face git blob', async () => {
  const dir = temp();
  try {
    const f = join(dir, 'x'); writeFileSync(f, 'hello\n');
    assert.equal(await hashMatches(f, 'sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03'), true);
    assert.equal(await hashMatches(f, `sha512-${createHash('sha512').update('hello\n').digest('base64')}`), true);
    assert.equal(await hashMatches(f, 'git:ce013625030ba8dba906f756967f9e9ca394464a'), true);
    assert.equal(await hashMatches(f, 'sha256:00'), false);
    assert.equal(statSync(f).size, 6);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ------------------------------------------------------ engine and routes */

class FakeWorker {
  constructor() { this.handlers = new Map(); this.sent = []; }
  on(e, f) { (this.handlers.get(e) ?? this.handlers.set(e, new Set()).get(e)).add(f); }
  once(e, f) { const w = (...a) => { this.off(e, w); f(...a); }; this.on(e, w); }
  off(e, f) { this.handlers.get(e)?.delete(f); }
  emit(e, m) { for (const f of [...(this.handlers.get(e) ?? [])]) f(m); }
  postMessage(m) {
    this.sent.push(m);
    if (m.type === 'init') queueMicrotask(() => this.emit('message', { type: 'ready', voices: 54, rate: 24000 }));
    if (m.type === 'say') queueMicrotask(() => { const pcm = new Int16Array([1, 2, 3]); this.emit('message', { type: 'audio', req: m.req, pcm: pcm.buffer, rate: 24000 }); this.emit('message', { type: 'said', req: m.req, seconds: 1, ms: 5 }); });
  }
  terminate() { this.terminated = true; }
}

test('the engine: started when first needed, hears and judges, speaks, and is let go when idle', async () => {
  let worker = null;
  const engine = createVoiceEngine({ setup: { ready: () => true, path: (id, f = '') => `/v/${id}/${f}` }, makeWorker: () => (worker = new FakeWorker()), idleMinutes: 0.0005 });
  assert.equal(engine.state().loaded, false);
  const id = await engine.open();
  assert.equal(engine.state().loaded, true);
  engine.hear(id, new Uint8Array(3200));
  assert.equal(worker.sent.filter(m => m.type === 'audio').length, 1);
  worker.emit('message', { type: 'hearing', id });
  worker.emit('message', { type: 'heard', id, text: 'Kairos, what is new?', seconds: 1.2, ms: 90 });
  const { events } = engine.hear(id, new Uint8Array(0));
  assert.deepEqual(events.map(e => e.type), ['hearing', 'heard']);
  assert.deepEqual([events[1].for, events[1].text], ['me', 'What is new?']);
  const got = [];
  const r = await engine.say({ text: 'Hello there.', listener: id, onAudio: b => got.push(b) }).done;
  assert.equal(r.seconds, 1); assert.equal(got[0].length, 6);
  // Its own words heard back are its own.
  engine.hear(id, new Uint8Array(0), { speaking: true });
  worker.emit('message', { type: 'heard', id, text: 'hello there', seconds: 0.4, ms: 10 });
  assert.equal(engine.hear(id, new Uint8Array(0), { speaking: true }).events.at(-1).for, 'echo');
  assert.throws(() => engine.hear('nope', new Uint8Array(0)), /closed/);
  engine.close(id);
  await new Promise(r => setTimeout(r, 80));
  assert.equal(worker.terminated, true, 'let go when nobody talks');
  // Not set up: says so.
  await assert.rejects(createVoiceEngine({ setup: { ready: () => false } }).open(), /not set up/);
});

test('the routes: settings kept in range, the speech streamed as audio, listening by raw audio', async () => {
  let saved = { voice: 3, speed: 1, openSeconds: 30, speakReplies: true, mic: null, thinking: 'low' };
  const heard = [];
  const engine = { VOICES, state: () => ({ loaded: true }), unload() {}, open: async () => 'L1', touch() {}, close() {},
    hear: (id, pcm, o) => { heard.push([id, pcm.length, o.speaking]); return { events: [{ type: 'heard', for: 'me' }], open: true }; },
    say: ({ onAudio }) => ({ done: (async () => { onAudio(Buffer.from([1, 0, 2, 0]), 24000); return { seconds: 0.1 }; })(), stop() {} }) };
  const route = createVoiceRoutes({ setup: { status: () => ({ ready: true, parts: [] }), start: () => Promise.resolve(), stop() {}, remove() {} }, engine, settings: () => saved, saveSettings: v => { saved = v; } });
  const req = async body => Readable.from([Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]);
  await route(await req({ voice: 999, speed: 9, openSeconds: 1, mic: 'USB Microphone' }), null, 'PATCH', '/api/voice/settings', new URLSearchParams());
  assert.deepEqual(saved, { voice: 3, speed: 1.4, openSeconds: 5, speakReplies: true, mic: 'USB Microphone', thinking: 'low' });
  await route(await req({ thinking: 'off' }), null, 'PATCH', '/api/voice/settings', new URLSearchParams());
  assert.equal(saved.thinking, 'off');
  await route(await req({ thinking: 'loud' }), null, 'PATCH', '/api/voice/settings', new URLSearchParams());
  assert.equal(saved.thinking, 'off', 'an unknown value keeps the setting');
  const listened = await route(await req(Buffer.alloc(320)), null, 'POST', '/api/voice/listen/L1', new URLSearchParams('speaking=1'));
  assert.deepEqual(heard[0], ['L1', 320, true]);
  assert.equal(listened.body.events[0].for, 'me');
  const out = { head: null, chunks: [], ended: false, writableEnded: false, on() {}, writeHead(s, h) { this.head = [s, h]; }, write(b) { this.chunks.push(b); }, end() { this.ended = true; this.writableEnded = true; } };
  assert.equal(await route(await req({ text: 'Hi.' }), out, 'POST', '/api/voice/say', new URLSearchParams()), null);
  assert.equal(out.head[1]['x-sample-rate'], '24000');
  assert.equal(Buffer.concat(out.chunks).length, 4);
  await assert.rejects(route(await req({ text: '  ' }), out, 'POST', '/api/voice/say', new URLSearchParams()), /Nothing to say/);
});

test('kairos voice: what is set up, and a voice picked by name', async () => {
  const lines = [];
  const state = { ready: true, missingBytes: 0, parts: [{ id: 'speak', label: 'Text to speech (Kokoro v1.0)', size: 4e8, license: 'Apache-2.0', state: 'ready' }], settings: { voice: 3, speed: 1, openSeconds: 30, speakReplies: true }, voices: VOICES, engine: { loaded: false }, error: null };
  const api = { get: async () => state, patch: async (_, b) => ({ ...state, settings: { ...state.settings, ...b } }), post: async () => ({}) };
  const p = new Proxy({}, { get: () => s => String(s) });
  assert.equal(await voiceCommand([], { api, p, print: l => lines.push(l) }), 0);
  assert.match(lines.join('\n'), /Heart \(American woman, warm\)/);
  assert.equal(await voiceCommand(['set', 'voice', 'george'], { api, p, print: l => lines.push(l) }), 0);
  assert.match(lines.at(-1), /voice: George/);
  await assert.rejects(voiceCommand(['set', 'voice', 'nobody'], { api, p, print: () => {} }), /kairos voice set/);
  const wav = wavFile(Buffer.alloc(48000), 24000);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF'); assert.equal(wav.readUInt32LE(24), 24000); assert.equal(wav.length, 48044);
});

/* -------------------------------------------------- the real engine, when set up */

const VOICE_DIR = process.env.KAIROS_VOICE_DIR;
test('the real voice: Kokoro speaks a question, Silero hears it, Parakeet writes it down, and it is judged for Kairos', { skip: !VOICE_DIR && 'KAIROS_VOICE_DIR names a set-up voice folder' }, async () => {
  const setup = createVoiceSetup({ dir: VOICE_DIR });
  assert.equal(setup.ready(), true, 'the folder is a whole, checked voice');
  const engine = createVoiceEngine({ setup });
  try {
    const id = await engine.open();
    const chunks = []; let rate = 24000;
    await engine.say({ text: ['Kairos, how many hoodies shipped on 12/17?'], voice: 16, onAudio: (b, r) => { chunks.push(b); rate = r; } }).done;
    const said = new Int16Array(Buffer.concat(chunks).buffer.slice(0));
    const n = Math.floor(said.length * 16000 / rate), pcm = new Int16Array(n + 32000);
    for (let i = 0; i < n; i++) pcm[8000 + i] = said[Math.floor(i * rate / 16000)];
    const events = [];
    for (let i = 0; i < pcm.length; i += 1600) { events.push(...engine.hear(id, new Uint8Array(pcm.buffer, i * 2, Math.min(1600, pcm.length - i) * 2)).events); await new Promise(r => setTimeout(r, 5)); }
    for (let k = 0; k < 40 && !events.some(e => e.type === 'heard'); k++) { await new Promise(r => setTimeout(r, 100)); events.push(...engine.hear(id, new Uint8Array(0)).events); }
    const heard = events.find(e => e.type === 'heard');
    assert.ok(heard, 'it heard the speech');
    assert.equal(heard.for, 'me');
    assert.match(heard.text, /hoodies/i);
    assert.match(heard.text, /December/i);
  } finally { engine.unload(); }
});
