/** The model library on real small files: what it finds, and that renaming, moving and deleting cannot lose a model. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { cleanName, createLibrary, pathsIn, renamed, windowsBin } from '../server/library.mjs';
import { modelId, quantOf, scanFolder } from '../server/library-scan.mjs';

/** A GGUF file that is whole: the header, the named values and one small tensor. */
function gguf(values, pad = 0) {
  const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }, str = s => Buffer.concat([u64(Buffer.byteLength(s)), Buffer.from(s)]);
  const kv = Object.entries(values).map(([k, v]) => Buffer.concat([str(k), typeof v === 'string' ? Buffer.concat([u32(8), str(v)]) : Buffer.concat([u32(4), u32(v)])]));
  const head = Buffer.concat([Buffer.from('GGUF'), u32(3), u64(1), u64(kv.length), ...kv, str('a.weight'), u32(1), u64(8), u32(0), u64(0)]);
  return Buffer.concat([head, Buffer.alloc((32 - (head.length % 32)) % 32), Buffer.alloc(32 + pad, 7)]);
}
const chat = (name, type = 'qwen4exp', pad = 0) => gguf({ 'general.architecture': type, 'general.name': name, 'general.file_type': 15, [`${type}.context_length`]: 131072 }, pad);
const reader = gguf({ 'general.architecture': 'clip', 'general.type': 'mmproj' });

function place(files) {
  const dir = mkdtempSync(join(tmpdir(), 'kairos-lib-'));
  for (const [name, data] of Object.entries(files)) { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), data); }
  return dir;
}
/** Two watched folders and a Recycle Bin that only remembers. */
async function library(files, more = {}) {
  const dir = place(files), sent = []; for (const n of ['a', 'b']) mkdirSync(join(dir, n), { recursive: true });
  const lib = createLibrary({ file: join(dir, 'library.json'), configFolders: () => [{ folder: join(dir, 'configs'), by: 'Kairos' }], scan: async root => { try { return scanFolder(root); } catch { return { root, error: 'missing' }; } }, bin: { ask: async () => ({ max: 1e12, off: false }), send: async paths => { for (const p of paths) { sent.push(p); rmSync(p); } } }, ...more });
  await lib.addFolder(join(dir, 'a')); await lib.addFolder(join(dir, 'b'));
  const find = async name => (await lib.view({ fresh: true })).items.find(i => i.name === name);
  return { dir, lib, sent, find, a: join(dir, 'a'), b: join(dir, 'b'), done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('what a scan finds: parts together, readers with their model, image parts, leftovers, and not Ollama or LM Studio', () => {
  const dir = place({
    'q/Big-Q2_0-00001-of-00002.gguf': chat('Big One'), 'q/Big-Q2_0-00002-of-00002.gguf': gguf({ 'split.no': 1 }), 'q/mmproj-Big.gguf': reader,
    'half/Half-00001-of-00003.gguf': chat('Half', 'gemma4'), 'sd/checkpoints/photo_fp16.safetensors': Buffer.concat([Buffer.from([2, 0, 0, 0, 0, 0, 0, 0]), Buffer.from('{}')]),
    'bad.gguf': 'not a model', 'repo/.cache/huggingface/download/x.incomplete': 'abc', 'ollama/blobs/sha256-1': 'x', 'ollama/manifests/y': 'x', 'LM-Studio/m.gguf': chat('Hidden'), 'node_modules/z.gguf': chat('Z'), 'notes.txt': 'x', 'trunk40-Big.gguf': chat('Big One'),
  });
  try {
    const s = scanFolder(dir), by = n => s.items.find(i => i.name === n);
    assert.deepEqual(s.items.map(i => i.name).sort(), ['Big-Q2_0', 'Half', 'bad', 'mmproj-Big', 'photo_fp16', 'trunk40-Big']);
    assert.deepEqual([by('Big-Q2_0').files.length, by('Big-Q2_0').title, by('Big-Q2_0').quant, by('Big-Q2_0').engine, by('Big-Q2_0').context], [2, 'Big One', 'Q2_0', true, 131072]);
    assert.deepEqual(by('Big-Q2_0').readers, [by('mmproj-Big').id]); assert.equal(by('mmproj-Big').kind, 'reader');
    assert.equal(by('Half').problem, '2 of 3 parts are missing'); assert.equal(by('Half').engine, false);
    assert.equal(by('photo_fp16').kind, 'image'); assert.match(by('bad').problem, /not a GGUF/); assert.equal(by('trunk40-Big').kind, 'prepared');
    assert.equal(s.leftovers.length, 1); assert.equal(s.leftovers[0].bytes, 3); assert.equal(s.leftovers[0].folder, join(dir, 'repo'));
    assert.deepEqual(s.skipped.map(x => x.why).sort(), ['LM Studio', 'Ollama']);
    assert.deepEqual(['a-UD-Q4_K_M.gguf', 'b-IQ2_S-00001-of-00002.gguf', 'c.Q8_0.gguf', 'plain.gguf'].map(quantOf), ['UD-Q4_K_M', 'IQ2_S', 'Q8_0', null]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('folders: named once, one is the main one, whole drives and other programs\' stores are refused, and dropping one touches nothing', async () => {
  const l = await library({ 'a/m.gguf': chat('M'), 'o/blobs/x': 'x', 'o/manifests/x': 'x' });
  try {
    await l.lib.addFolder(l.a.toUpperCase()); let v = await l.lib.view();
    assert.equal(v.folders.length, 2); assert.equal(v.folders.find(f => f.main).path, l.a);
    await assert.rejects(l.lib.addFolder('C:\\'), /not the whole drive/); await assert.rejects(l.lib.addFolder('models'), /full path/); await assert.rejects(l.lib.addFolder(join(l.dir, 'nope')), /no such folder/i); await assert.rejects(l.lib.addFolder(join(l.dir, 'o')), /Ollama/);
    l.lib.dropFolder(l.a); v = await l.lib.view(); assert.equal(v.folders.length, 1); assert.equal(v.main, l.b); assert.ok(existsSync(join(l.a, 'm.gguf')));
  } finally { l.done(); }
});

test('renaming keeps the part numbers, never writes over a name, and refuses what Windows refuses', async () => {
  const l = await library({ 'a/Old-00001-of-00002.gguf': chat('O'), 'a/Old-00002-of-00002.gguf': 'part two', 'a/Taken.gguf': chat('T'), 'a/x.v1.gguf': chat('X') });
  try {
    await assert.rejects(l.lib.rename((await l.find('x.v1')).id, 'Taken'), /already there/);
    await l.lib.rename((await l.find('Old')).id, 'New name');
    assert.deepEqual(readdirSync(l.a).sort(), ['New name-00001-of-00002.gguf', 'New name-00002-of-00002.gguf', 'Taken.gguf', 'x.v1.gguf']);
    await l.lib.rename((await l.find('Taken')).id, 'TAKEN.gguf'); assert.ok(readdirSync(l.a).includes('TAKEN.gguf'));
    for (const bad of ['', 'a/b', '..\\x', 'con', 'end.', 'a:b']) assert.throws(() => cleanName(bad)); assert.equal(renamed(join('d', 'x.v1.gguf'), 'y.v2'), join('d', 'y.v2.gguf'));
  } finally { l.done(); }
});

test('a model Kairos runs is left alone, also when its settings name it by another path to the same file', async () => {
  const l = await library({ 'a/Used.gguf': chat('U'), 'configs/strata-x.json': '{}' });
  try {
    linkSync(join(l.a, 'Used.gguf'), join(l.dir, 'second-name.gguf'));
    writeFileSync(join(l.dir, 'configs', 'strata-x.json'), JSON.stringify({ model_name: 'my-model', args: ['--native', join(l.dir, 'second-name.gguf')] }));
    const m = await l.find('Used'); assert.equal(m.usedBy, 'my-model in Kairos'); assert.equal(m.linked, true);
    await assert.rejects(l.lib.rename(m.id, 'z'), /in use: my-model in Kairos/); await assert.rejects(l.lib.move(m.id, l.b), /in use/); await assert.rejects(l.lib.plan(m.id), /in use/);
    assert.deepEqual([...pathsIn({ a: ['--x', 'C:\\m\\a.gguf'], b: { c: 'rel/b.gguf' } })], ['C:\\m\\a.gguf']);
  } finally { l.done(); }
});

test('moving: on one drive by name, to another one by a compared copy; its reader goes along and a shared one stays', async () => {
  const l = await library({ 'a/set/One.gguf': chat('1'), 'a/set/Two.gguf': chat('2'), 'a/set/mmproj.gguf': reader, 'a/solo/Three.gguf': chat('3') });
  try {
    await l.lib.move((await l.find('One')).id, l.b); await l.lib.settled();
    assert.deepEqual(readdirSync(join(l.b, 'set')).sort(), ['One.gguf', 'mmproj.gguf']); assert.deepEqual(readdirSync(join(l.a, 'set')).sort(), ['Two.gguf', 'mmproj.gguf'], 'the other model keeps its reader');
    await l.lib.move((await l.find('Three')).id, l.b); await l.lib.settled(); assert.ok(!existsSync(join(l.a, 'solo')), 'the empty folder goes'); assert.ok(existsSync(join(l.b, 'solo', 'Three.gguf')));
    await assert.rejects(l.lib.move((await l.find('Three')).id, l.b), /already there/); await assert.rejects(l.lib.move((await l.find('Three')).id, 'C:\\other'), /one of your/);
    const tight = await library({ 'a/T/T.gguf': chat('T'), 'a/T/mmproj.gguf': reader, 'a/T/U.gguf': chat('U') }, { space: async () => ({ free: 10, total: 100 }) });
    try { await assert.rejects(tight.lib.move((await tight.find('T')).id, tight.b), /not enough room/); assert.equal(readdirSync(join(tight.a, 'T')).length, 3); } finally { tight.done(); }
  } finally { l.done(); }
});

test('deleting: only with the plan that was shown, only those files, to the bin or for good', async () => {
  const l = await library({ 'a/set/One.gguf': chat('1', 'qwen4exp', 500), 'a/set/mmproj.gguf': reader, 'a/set/README.md': 'mine', 'a/set/Two.gguf': chat('2') });
  try {
    await assert.rejects(l.lib.remove('made-up'), /once more/);
    let p = await l.lib.plan((await l.find('One')).id); assert.deepEqual(p.files.map(f => f.path), [join(l.a, 'set', 'One.gguf')]); assert.deepEqual(p.kept, ['mmproj']); assert.equal(p.recycle, true); assert.equal(p.back, p.bytes);
    writeFileSync(join(l.a, 'set', 'One.gguf'), chat('1', 'qwen4exp', 900)); await assert.rejects(l.lib.remove(p.token), /changed meanwhile/); assert.ok(existsSync(join(l.a, 'set', 'One.gguf')));
    p = await l.lib.plan((await l.find('One')).id); await l.lib.remove(p.token); assert.deepEqual(l.sent, [join(l.a, 'set', 'One.gguf')]); await assert.rejects(l.lib.remove(p.token), /once more/);
    p = await l.lib.plan((await l.find('Two')).id); assert.equal(p.files.length, 2, 'the last model takes its reader with it'); await l.lib.remove(p.token, { forever: true });
    assert.deepEqual(readdirSync(join(l.a, 'set')), ['README.md'], 'a file that is not part of the model stays'); assert.equal(l.sent.length, 1);
    const small = await library({ 'a/L.gguf': chat('L') }, { bin: { ask: async () => ({ max: 3, off: false }), send: async () => { throw new Error('no'); } } });
    try { const q = await small.lib.plan((await small.find('L')).id); assert.equal(q.recycle, false); await assert.rejects(small.lib.remove(q.token), /too big for the Recycle Bin/); assert.ok(existsSync(join(small.a, 'L.gguf'))); } finally { small.done(); }
  } finally { l.done(); }
});

test('a drive that stops answering keeps its models on the list, as away', async () => {
  let gone = false, clock = 0; const l = await library({ 'a/M.gguf': chat('M') }, { now: () => clock });
  const lib = createLibrary({ file: join(l.dir, 'library.json'), now: () => clock, scan: async root => (gone ? { root, error: 'no-answer' } : scanFolder(root)) });
  try {
    assert.equal((await lib.view()).items.length, 1); gone = true; clock = 60_000; const v = await lib.view();
    assert.equal(v.items.length, 1); assert.equal(v.items[0].away, true); assert.equal(v.folders[0].away, 'no-answer'); await assert.rejects(lib.plan(v.items[0].id), /does not answer/);
  } finally { l.done(); }
});

// leaves a small file in the person's own Recycle Bin, so only when asked for
test('the real Recycle Bin takes a file', { skip: process.platform !== 'win32' || !process.env.KAIROS_TEST_BIN }, async () => {
  const dir = place({ 'kairos-recycle-test.gguf': chat('R') }), file = join(dir, 'kairos-recycle-test.gguf');
  try { const box = await windowsBin.ask(file); assert.equal(typeof box.max, 'number'); if (!box.off) { await windowsBin.send([file]); assert.ok(!existsSync(file)); } assert.equal(modelId('A'), modelId('a')); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
