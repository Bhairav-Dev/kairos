/** Undo points on real folders with the real git: nothing is lost, nothing of the project's own repository is touched. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createUndo } from '../server/undo.mjs';

const skip = spawnSync('git', ['--version']).status !== 0;
function setup(files = {}) {
  const base = mkdtempSync(join(tmpdir(), 'kairos-undo-')), folder = join(base, 'my project'), put = (n, t) => { mkdirSync(dirname(join(folder, n)), { recursive: true }); writeFileSync(join(folder, n), t); };
  mkdirSync(folder); for (const [n, t] of Object.entries(files)) put(n, t);
  const undo = createUndo({ dir: join(base, 'store'), forbidden: () => [join(base, 'store')] });
  return { base, folder, put, undo, get: n => readFileSync(join(folder, n), 'utf8'), has: n => existsSync(join(folder, n)), turn: async (title, work) => { const p = await undo.before(folder, { title, chatId: 'c1' }); assert.ok(p.id, p.why); work(); await undo.after(folder, p.id); return p.id; }, done: () => rmSync(base, { recursive: true, force: true, maxRetries: 5 }) };
}

test('a turn is taken back whole: changed, deleted and new files, odd names, line ends and binary bytes', { skip }, async () => {
  const s = setup({ 'a.txt': 'one\r\ntwo\r\n', 'old.bin': Buffer.from([0, 1, 13, 10, 255]), 'sub/ünï [x].md': 'hi' });
  try {
    const id = await s.turn('edit things', () => { s.put('a.txt', 'one\nTWO\n'); rmSync(join(s.folder, 'old.bin')); s.put('sub/ünï [x].md', 'bye'); s.put('made/new #1.txt', 'new'); });
    const [p] = s.undo.list(s.folder).points; assert.equal(p.title, 'edit things'); assert.deepEqual(p.files.map(f => [f.path, f.change]).sort(), [['a.txt', 'changed'], ['made/new #1.txt', 'added'], ['old.bin', 'deleted'], ['sub/ünï [x].md', 'changed']].sort());
    assert.match((await s.undo.diff(s.folder, id, 'a.txt')).diff, /-two\r\n\+TWO|\+TWO/);
    const done = await s.undo.undo(s.folder, id); assert.equal(done.files, 4);
    assert.equal(s.get('a.txt'), 'one\r\ntwo\r\n'); assert.deepEqual([...readFileSync(join(s.folder, 'old.bin'))], [0, 1, 13, 10, 255]); assert.equal(s.get('sub/ünï [x].md'), 'hi'); assert.ok(!s.has('made'), 'the empty folder goes too');
    await s.undo.undo(s.folder, done.point); assert.equal(s.get('a.txt'), 'one\nTWO\n', 'taking back can be taken back'); assert.equal(s.get('made/new #1.txt'), 'new'); assert.ok(!s.has('old.bin'));
  } finally { s.done(); }
});

test('what the person changed since is asked about, and one file can be taken back alone', { skip }, async () => {
  const s = setup({ 'a.txt': '1', 'b.txt': '1' });
  try {
    const id = await s.turn('t', () => { s.put('a.txt', '2'); s.put('b.txt', '2'); }); s.put('a.txt', 'mine');
    assert.deepEqual(await s.undo.undo(s.folder, id), { ask: ['a.txt'] }); assert.equal(s.get('b.txt'), '2', 'nothing happened yet');
    await s.undo.undo(s.folder, id, { files: ['b.txt'] }); assert.equal(s.get('b.txt'), '1'); assert.equal(s.get('a.txt'), 'mine');
    const back = await s.undo.undo(s.folder, id, { anyway: true }); assert.equal(s.get('a.txt'), '1'); await s.undo.undo(s.folder, back.point); assert.equal(s.get('a.txt'), 'mine', 'the person\'s own version is not lost');
  } finally { s.done(); }
});

test('the project\'s own repository is not touched, and what it ignores is left alone', { skip }, async () => {
  const s = setup({ '.gitignore': 'secret.txt\n', 'secret.txt': 'x', 'a.txt': '1', 'node_modules/p/i.js': 'x' }), git = (...a) => spawnSync('git', a, { cwd: s.folder, encoding: 'utf8' }).stdout;
  try {
    git('init', '-q'); git('add', '.gitignore'); const before = [git('status', '--porcelain'), readdirSync(join(s.folder, '.git')).join()];
    const id = await s.turn('t', () => { s.put('a.txt', '2'); s.put('secret.txt', 'y'); s.put('node_modules/p/i.js', 'y'); }); assert.deepEqual(s.undo.list(s.folder).points[0].files.map(f => f.path), ['a.txt']);
    await s.undo.undo(s.folder, id); assert.equal(s.get('secret.txt'), 'y'); assert.deepEqual([git('status', '--porcelain'), readdirSync(join(s.folder, '.git')).join()], before);
  } finally { s.done(); }
});

test('a turn that changed nothing leaves no point; big files are left out and said so', { skip }, async () => {
  const s = setup({ 'a.txt': '1' });
  try {
    await s.turn('looked', () => {}); assert.equal(s.undo.list(s.folder).points.length, 0);
    s.put('movie file.mp4', Buffer.alloc(41 * 1024 * 1024)); await s.turn('t', () => s.put('a.txt', '2')); const [p] = s.undo.list(s.folder).points; assert.deepEqual(p.left, ['movie file.mp4']); assert.equal(p.leftCount, 1); assert.deepEqual(p.files.map(f => f.path), ['a.txt']);
  } finally { s.done(); }
});

test('a drive, a home folder and Kairos\'s own data get no points, with the reason', { skip }, async () => {
  const s = setup(); try {
    for (const f of [dirname(dirname(dirname(homedir()))), homedir(), join(homedir(), 'Documents'), join(s.base, 'store', 'x'), s.base]) { const r = await s.undo.before(f); assert.ok(r.why && !r.id, f); }
    assert.match(s.undo.list(homedir()).why, /everything of yours/);
  } finally { s.done(); }
});
