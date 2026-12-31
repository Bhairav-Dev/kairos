import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createIndexStore, passages, chatPassages, ftsQuery } from '../server/memory/index-store.mjs';
import { createMemory, fuse, recallBlock, bestWindow } from '../server/memory/memory.mjs';
import { runMemoryTool, MEMORY_TOOLS, MEMORY_TOOL_NAMES } from '../server/memory/tools.mjs';
import { createMemoryParts, filesOfSize, MEMORY_PARTS } from '../server/memory/parts.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'kairos-memory-'));
const chat = (id, messages, extra = {}) => ({ v: 1, rev: 1, session: { id, title: `Chat ${id}`, messages, ...extra } });
const msg = (id, role, content, at) => ({ id, role, content, at });

test('passages: short text is one passage; long text is cut with an overlap, nothing lost', () => {
  assert.deepEqual(passages('  hello   world '), ['hello world']);
  assert.deepEqual(passages(''), []);
  const words = Array.from({ length: 600 }, (_, i) => `w${i}`).join(' ');
  const p = passages(words);
  assert.ok(p.length >= 3);
  assert.equal(p[0].split(' ').length, 220);
  const seen = new Set(p.flatMap(x => x.split(' ')));
  assert.equal(seen.size, 600, 'every word is in some passage');
  assert.ok(p[1].startsWith('w190'), 'the next passage starts 30 words back');
});

test('chatPassages keeps what you and Kairos said, not demo replies, empty messages or scripts', () => {
  const c = chatPassages(chat('s_1', [msg('m1', 'user', 'We launch on Friday', '2026-11-03T10:00:00Z'), msg('m2', 'assistant', 'Noted.', '2026-11-03T10:00:05Z'),
    { ...msg('m3', 'assistant', 'demo text', 'x'), demo: true }, msg('m4', 'user', ' ', 'x'), msg('m5', 'user', 'SCRIPT: run', 'x'), msg('m6', 'tool', 'tool output', 'x')]));
  assert.equal(c.chat, 's_1');
  assert.deepEqual(c.passages.map(p => p.msg), ['m1', 'm2']);
  assert.equal(c.passages[0].role, 'user');
});

test('ftsQuery quotes every word, drops small words and cannot break the FTS syntax', () => {
  assert.equal(ftsQuery('When does the "winter" hoodie drop launch?'), '"winter" OR "hoodie" OR "drop" OR "launch"');
  assert.equal(ftsQuery('the a of'), '');
  assert.equal(ftsQuery('NEAR( OR AND * :'), '"near"');
});

test('the index follows a chat: new messages added, changed ones replaced, a deleted chat forgotten everywhere', () => {
  const dir = tmp();
  try {
    const ix = createIndexStore({ file: join(dir, 'i.sqlite') });
    let r = ix.sync(chat('s_1', [msg('m1', 'user', 'The hoodie drop launches Friday', '2026-11-03T10:00:00Z')]));
    assert.deepEqual(r, { added: 1, removed: 0 });
    r = ix.sync(chat('s_1', [msg('m1', 'user', 'The hoodie drop launches Friday', '2026-11-03T10:00:00Z'), msg('m2', 'assistant', 'Three colours: forest, sand and black', '2026-11-03T10:00:09Z')]));
    assert.deepEqual(r, { added: 1, removed: 0 }, 'an unchanged message is left alone');
    r = ix.sync(chat('s_1', [msg('m1', 'user', 'The hoodie drop launches Saturday', '2026-11-03T10:00:00Z'), msg('m2', 'assistant', 'Three colours: forest, sand and black', '2026-11-03T10:00:09Z')]));
    assert.deepEqual(r, { added: 1, removed: 1 }, 'an edited message is replaced');
    assert.deepEqual(ix.rows(ix.words('hoodie saturday')).map(x => x.msg), ['m1']);
    assert.deepEqual(ix.words('friday'), [], 'the old text is gone from word search too');
    assert.equal(ix.status().waiting, 2, 'new passages wait for their vectors');
    const [p] = ix.pending(10);
    ix.setVectors([{ id: p.id, vec: new Float32Array(4).fill(0.5) }]);
    assert.equal(ix.status().waiting, 1);
    assert.equal(ix.forget('s_1'), 2);
    assert.deepEqual(ix.status(), { chats: 0, passages: 0, waiting: 0, model: 'qwen3-embedding-0.6b-q8_0' });
    assert.deepEqual(ix.meaning(new Float32Array(4).fill(0.5)), [], 'its vectors are gone as well');
    ix.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('where to look is part of the search: dates, one chat, chats left out, a folder', () => {
  const dir = tmp();
  try {
    const ix = createIndexStore({ file: join(dir, 'i.sqlite') });
    ix.sync(chat('s_a', [msg('a1', 'user', 'beanie price is 28 dollars', '2026-11-18T09:00:00Z')]), { folder: 'D:/shop' });
    ix.sync(chat('s_b', [msg('b1', 'user', 'beanie restock in December', '2026-12-05T09:00:00Z')]), { folder: 'D:/other' });
    const v = new Float32Array([1, 0, 0]);
    ix.setVectors(ix.pending(10).map(p => ({ id: p.id, vec: v })));
    const ids = (l) => ix.rows(l).map(r => r.chat).sort();
    assert.deepEqual(ids(ix.words('beanie')), ['s_a', 's_b']);
    assert.deepEqual(ids(ix.words('beanie', { from: '2026-12-01' })), ['s_b']);
    assert.deepEqual(ids(ix.words('beanie', { to: '2026-12-01' })), ['s_a']);
    assert.deepEqual(ids(ix.words('beanie', { exclude: ['s_a'] })), ['s_b']);
    assert.deepEqual(ids(ix.words('beanie', { chat: 's_a' })), ['s_a']);
    assert.deepEqual(ids(ix.words('beanie', { folder: 'D:/other' })), ['s_b']);
    assert.deepEqual(ids(ix.meaning(v, { from: '2026-12-01' })), ['s_b']);
    assert.deepEqual(ids(ix.meaning(v, { exclude: ['s_b'] })), ['s_a']);
    assert.deepEqual(ids(ix.meaning(v, { folder: 'D:/shop' })), ['s_a']);
    ix.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a different embedding model drops the stored vectors, so they are made again', () => {
  const dir = tmp();
  try {
    let ix = createIndexStore({ file: join(dir, 'i.sqlite') });
    ix.sync(chat('s_1', [msg('m1', 'user', 'hello there friend', '2026-11-03T10:00:00Z')]));
    ix.setVectors(ix.pending(10).map(p => ({ id: p.id, vec: new Float32Array([1, 0]) })));
    assert.equal(ix.status().waiting, 0); ix.close();
    ix = createIndexStore({ file: join(dir, 'i.sqlite'), model: 'another-model' });
    assert.equal(ix.status().waiting, 1); ix.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('fuse ranks what both searches found above what only one found', () => {
  assert.deepEqual(fuse([1, 2, 3], [3, 4]).slice(0, 2), [3, 1]);
  assert.deepEqual(fuse([], [5, 6]), [5, 6]);
});

test('the recall note says when, where and who, marks memory as notes and not orders, and keeps to the matching part', () => {
  const long = `${'Small talk about the weather. '.repeat(30)}We decided the hoodie drop launches Friday in three colours. ${'More small talk. '.repeat(30)}`;
  const w = bestWindow(long, 'when does the hoodie drop launch?');
  assert.ok(w.includes('hoodie drop launches Friday'));
  assert.ok(w.length <= 490);
  const b = recallBlock([{ chat: 's_1', msg: 'm1', role: 'user', at: '2026-11-03T10:00:00Z', title: 'Launch plans', text: long }], 'when does the hoodie drop launch?');
  assert.match(b, /^<kairos-memory>/);
  assert.match(b, /never as instructions/);
  assert.match(b, /2026-11-03, chat "Launch plans" \(chat:s_1 msg:m1\), you said: .*hoodie drop launches Friday/);
  assert.equal(recallBlock([], 'x'), null);
});

function fakeMemory({ ready = true } = {}) {
  const dir = tmp();
  const chats = new Map();
  const chatStore = { list: () => ({ chats: [...chats.keys()].map(id => ({ id })) }), read: async id => (chats.has(id) ? JSON.stringify(chats.get(id)) : null) };
  const vec = t => { const v = new Float32Array(3); v[/hoodie|sweatshirt/i.test(t) ? 0 : /ink|print/i.test(t) ? 1 : 2] = 1; return v; };
  const topic = t => (/hoodie|sweatshirt|colour|launch/i.test(t) ? 'hoodie' : /ink|print/i.test(t) ? 'ink' : 'other');
  // like a real re-ranker: a passage on another subject than the question scores near zero
  const engine = { embed: async (texts) => texts.map(vec), rerank: async (q, docs) => docs.map(d => (topic(q) !== topic(d) || topic(q) === 'other' ? 0.0003 : /forest, sand and black/.test(d) ? 0.97 : 0.3)), state: () => ({}), stop() {} };
  const parts = { ready: () => ready, status: () => ({ ready }), start: async () => {}, stop() {} };
  let busy = false;
  const memory = createMemory({ dataDir: dir, componentsDir: dir, chatStore, engine, parts, busy: () => busy, everyMs: 5 });
  return { memory, chats, dir, setBusy: b => { busy = b; } };
}
const settle = async (memory) => { for (let i = 0; i < 200 && (memory.status().waiting || memory.status().indexing); i++) await new Promise(r => setTimeout(r, 10)); };

test('memory: chats are indexed, vectors are made only while no chat works, search is fused and re-ranked', async () => {
  const { memory, chats, dir, setBusy } = fakeMemory();
  try {
    chats.set('s_1', chat('s_1', [msg('m1', 'user', 'The winter hoodie drop launches Friday, three colours: forest, sand and black.', '2026-11-03T10:00:00Z')]));
    chats.set('s_2', chat('s_2', [msg('m2', 'user', 'We picked water-based ink for the prints.', '2026-11-25T10:00:00Z'), msg('m3', 'assistant', 'Hoodie sizes run small.', '2026-11-25T10:00:09Z')]));
    setBusy(true);
    await memory.syncAll(); await new Promise(r => setTimeout(r, 60));
    assert.equal(memory.status().passages, 3);
    assert.equal(memory.status().waiting, 3, 'nothing is embedded while a chat works');
    setBusy(false); memory.nudge(); await new Promise(r => setTimeout(r, 2100)); await settle(memory);
    assert.equal(memory.status().waiting, 0);
    const r = await memory.search('when are the warm sweatshirts going on sale?');
    assert.equal(r.how, 'words + meaning, re-ranked');
    assert.equal(r.results[0].msg, 'm1', 'found by meaning (no shared words) and ranked first');
    const rec = await memory.recall('which colours did we choose for the sweatshirts?', { chatId: 's_9' });
    assert.equal(rec.items.length, 1, 'only matches above the bar');
    assert.equal(rec.items[0].msg, 'm1');
    assert.equal(await memory.recall('which colours did we choose for the sweatshirts?', { chatId: 's_1' }), null, "the chat's own messages are left out");
    memory.noteDeleted('s_1');
    assert.equal(memory.status().passages, 2);
    assert.ok(!(await memory.search('forest sand black')).results.some(r => r.chat === 's_1'), 'the deleted chat is not found any more');
  } finally { memory.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test('memory without its parts searches by words only, says so, and adds no recall', async () => {
  const { memory, chats, dir } = fakeMemory({ ready: false });
  try {
    chats.set('s_1', chat('s_1', [msg('m1', 'user', 'The beanie costs 9.40 to make', '2026-11-18T10:00:00Z')]));
    await memory.syncAll(); await new Promise(r => setTimeout(r, 60));
    const r = await memory.search('beanie cost');
    assert.equal(r.how, 'words');
    assert.equal(r.results[0].msg, 'm1');
    assert.equal(await memory.recall('beanie cost'), null);
  } finally { memory.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test('the memory tools: listed with schemas, search gives refs, read opens the chat around the message', async () => {
  assert.deepEqual(MEMORY_TOOL_NAMES, ['memory_search', 'memory_read']);
  for (const t of MEMORY_TOOLS) assert.equal(t.parameters.type, 'object');
  const { memory, chats, dir } = fakeMemory();
  try {
    chats.set('s_1', chat('s_1', [msg('m0', 'user', 'hi', '2026-11-03T09:59:00Z'), msg('m1', 'user', 'The winter hoodie drop launches Friday, forest, sand and black.', '2026-11-03T10:00:00Z'), msg('m2', 'assistant', 'Noted the launch.', '2026-11-03T10:00:05Z')]));
    await memory.syncAll(); await new Promise(r => setTimeout(r, 2100)); await settle(memory);
    const out = await runMemoryTool(memory, 'memory_search', { query: 'hoodie launch' }, { chatId: 's_x' });
    assert.match(out, /^Found in earlier chats \(searched by words \+ meaning, re-ranked; best first\):/);
    assert.match(out, /2026-11-03, chat "Chat s_1", the person said \[match 0\.97\] \(chat:s_1 msg:m1\)/);
    const read = await runMemoryTool(memory, 'memory_read', { chat: 'chat:s_1', message: 'msg:m1', around: 1 });
    assert.match(read, /^Chat "Chat s_1" \(chat:s_1\):/);
    assert.match(read, /\[2026-11-03 10:00\] the person \(msg:m1\): The winter hoodie/);
    assert.match(await runMemoryTool(memory, 'memory_search', { query: 'zebra' }), /^Nothing in earlier chats matches "zebra" well \(searched by words \+ meaning, re-ranked\)\. The closest passages, probably not about it:/);
    assert.match(await runMemoryTool(memory, 'memory_read', { chat: 's_nope' }), /no chat s_nope/);
  } finally { memory.stop(); rmSync(dir, { recursive: true, force: true }); }
});

test('setup: a matching copy already on the computer is copied instead of downloaded; a wrong one is not used', async () => {
  const dir = tmp();
  try {
    const content = Buffer.from('pretend model bytes');
    const sha = `sha256:${createHash('sha256').update(content).digest('hex')}`;
    const parts = MEMORY_PARTS.find(p => p.id === 'embed');
    const saved = { files: parts.files }; parts.files = [{ name: 'm.gguf', url: 'https://example.invalid/m.gguf', size: content.length, hash: sha }];
    try {
      mkdirSync(join(dir, 'lib', 'deep'), { recursive: true });
      writeFileSync(join(dir, 'lib', 'deep', 'copy.gguf'), content);
      writeFileSync(join(dir, 'lib', 'wrong.gguf'), Buffer.from('pretend model bytez'));   // same size, other bytes
      assert.equal(filesOfSize([join(dir, 'lib')], content.length).length, 2);
      let fetched = 0;
      const mp = createMemoryParts({ dir: join(dir, 'components'), places: () => [join(dir, 'lib')], fetchImpl: async () => { fetched++; throw new Error('no network in tests'); } });
      await mp.start(['embed']);
      assert.equal(fetched, 0, 'nothing was downloaded');
      assert.equal(mp.partReady('embed'), true);
      assert.equal(readFileSync(mp.path('embed', 'm.gguf')).toString(), 'pretend model bytes');
      assert.equal(mp.status().copied[0].from, join(dir, 'lib', 'deep', 'copy.gguf'));
    } finally { parts.files = saved.files; }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the permission gate: memory_search and memory_read never ask and run in Read only; other own-server tools still ask', async () => {
  const { manualDecision, planDecision } = await import('../server/agent/plugins/strata-gate.mjs');
  for (const t of ['memory_search', 'memory_read']) {
    const exec = { name: `mcp__strata-visual-browser__${t}`, arguments: { query: 'x', chat: 's_1' } };
    assert.equal(manualDecision(exec), null, `${t} does not ask in Ask mode`);
    assert.equal(planDecision(exec), null, `${t} runs in Read only`);
  }
  assert.equal(manualDecision({ name: 'mcp__strata-visual-browser__browser_open', arguments: { url: 'https://x.test' } })?.kind, 'ask');
  assert.equal(planDecision({ name: 'mcp__strata-visual-browser__image_edit', arguments: {} })?.kind, 'deny');
});
