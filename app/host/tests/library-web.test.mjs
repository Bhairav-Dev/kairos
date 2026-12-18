/** Hugging Face, the /api/library routes and `kairos library`, against stand-ins: no network, no real models. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHuggingFace, fitOf, repoOf, versionsOf } from '../server/hugging-face.mjs';
import { createLibraryRoutes, ownModelFolder } from '../server/library-routes.mjs';
import { findModel, libraryCommand } from '../cli/library.mjs';
import { palette } from '../cli/render.mjs';

const p = palette(false), file = (path, size, oid = 'a'.repeat(64)) => ({ type: 'file', path, size, lfs: { oid, size } });
const info = { id: 'maker/Model-GGUF', gguf: { architecture: 'qwen35moe', context_length: 262144, total: 35e9 }, downloads: 1774438, likes: 42, tags: ['license:apache-2.0', 'uncensored'], lastModified: '2026-11-19T00:00:00Z', gated: false, pipeline_tag: 'image-text-to-text' };
const tree = [file('Model-Q4_K_M.gguf', 20e9), file('big/Model-Q8_0-00001-of-00002.gguf', 30e9), file('big/Model-Q8_0-00002-of-00002.gguf', 25e9), file('mmproj-Model-F16.gguf', 1e9), file('part/Odd-00001-of-00002.gguf', 1e9), { type: 'file', path: 'README.md', size: 10 }];
const web = (answers = {}) => { const asked = []; return { asked, fetcher: async url => { asked.push(url); if (answers.throw) throw answers.throw; const status = answers.status ?? 200; return { ok: status < 400, status, json: async () => (url.includes('/tree/') ? tree : url.includes('search=') ? [info, { ...info, id: 'x/Gemma', gguf: { architecture: 'gemma4' } }] : { ...info, ...answers.info }) }; } }; };

test('a name, an address or words', () => {
  assert.equal(repoOf('maker/Model-GGUF'), 'maker/Model-GGUF'); assert.equal(repoOf('https://huggingface.co/maker/Model-GGUF/blob/main/x.gguf?download=1'), 'maker/Model-GGUF'); assert.equal(repoOf('hf.co/a/b'), 'a/b');
  for (const not of ['qwen uncensored', 'https://evil.example/a/b/c', 'https://huggingface.co/datasets/x', '../../etc', 'a/b/c', '']) assert.equal(repoOf(not), null, not);
});

test('versions: parts together, readers and helper files last, and how each sits in memory', () => {
  const v = versionsOf(tree, { memory: 64e9 });
  assert.deepEqual(v.map(x => [x.name, x.bytes, x.fit, x.whole, x.helper]), [['Odd', 1e9, 'fits', false, false], ['Model-Q4_K_M', 20e9, 'fits', true, false], ['Model-Q8_0', 55e9, 'tight', true, false], ['mmproj-Model-F16', 1e9, 'fits', true, true]]);
  assert.equal(fitOf(70e9, 64e9), 'too-big');
});

test('search sends the words only, hides nothing, and says plainly what went wrong', async () => {
  const w = web(), hf = createHuggingFace({ fetcher: w.fetcher });
  const { models } = await hf.search('qwen uncensored & more', { sort: 'new' }); assert.equal(models.length, 2); assert.deepEqual([models[0].engine, models[1].engine, models[0].license, models[0].pictures], [true, false, 'apache-2.0', true]);
  assert.match(w.asked[0], /^https:\/\/huggingface\.co\/api\/models\?search=qwen%20uncensored%20%26%20more&filter=gguf&sort=lastModified/);
  assert.equal((await hf.search('x', { engineOnly: true })).models.length, 1); await assert.rejects(hf.search(' '), /Type what/);
  await assert.rejects(createHuggingFace({ fetcher: web({ throw: new TypeError('fetch failed') }).fetcher }).search('x'), /internet connection/);
  await assert.rejects(createHuggingFace({ fetcher: web({ status: 404 }).fetcher }).versions('a/b'), /no such model/i);
});

test('the download plan names each file, its size, checksum and address; a model with terms to accept is not fetched', async () => {
  const hf = createHuggingFace({ fetcher: web().fetcher }), plan = await hf.plan('maker/Model-GGUF', ['big/Model-Q8_0|00002'], 'D:\\m');
  assert.equal(plan.bytes, 55e9); assert.equal(plan.files[0].to, join('D:\\m', 'maker__Model-GGUF', 'Model-Q8_0-00001-of-00002.gguf')); assert.equal(plan.files[0].url, 'https://huggingface.co/maker/Model-GGUF/resolve/main/big/Model-Q8_0-00001-of-00002.gguf'); assert.equal(plan.files[0].sha256.length, 64);
  await assert.rejects(hf.plan('maker/Model-GGUF', ['nope'], 'D:\\m'), /Choose a version/); await assert.rejects(createHuggingFace({ fetcher: web({ info: { gated: 'manual' } }).fetcher }).plan('a/b', ['Model-Q4_K_M.gguf'], 'D:\\m'), /accept their terms/);
});

test('a download starts only into a watched folder, with room for it, and after a yes', async () => {
  const fetched = [], library = { main: () => 'D:\\m', folders: () => ['D:\\m'], refresh() {} }; let free = 1e12;
  const routes = createLibraryRoutes({ library, huggingFace: createHuggingFace({ fetcher: web().fetcher }), downloads: { fetch: async s => { fetched.push(s); return { id: 'd1' }; } }, room: () => free }), q = new URLSearchParams(), body = { repo: 'maker/Model-GGUF', versions: ['Model-Q4_K_M.gguf'] };
  const asked = await routes('POST', '/api/library/download', body, q); assert.equal(fetched.length, 0); assert.equal(asked.body.confirm.bytes, 20e9);
  assert.equal((await routes('POST', '/api/library/download', { ...body, confirm: true }, q)).status, 202); assert.equal(fetched[0].files.length, 1);
  await assert.rejects(routes('POST', '/api/library/download', { ...body, folder: 'C:\\Windows', confirm: true }, q), /one of your model folders/); free = 21e9; await assert.rejects(routes('POST', '/api/library/download', { ...body, confirm: true }, q), /not enough room/); assert.equal(fetched.length, 1);
  await assert.rejects(routes('POST', '/api/library/nope', {}, q), e => e.status === 404);
  await assert.rejects(createLibraryRoutes({ library, pick: async () => ({ unavailable: true, message: 'no window' }) })('POST', '/api/library/folders/pick', {}, q), e => e.code === 'folder-chooser-unavailable');
});

test('Kairos finds its own folder in its settings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kairos-own-'));
  try { assert.equal(ownModelFolder(dir), null); writeFileSync(join(dir, 'strata-x.json'), JSON.stringify({ args: ['--pack', 'C:\\d\\packs\\x', '--native', 'C:\\d\\models\\q\\a.gguf'] })); assert.equal(ownModelFolder(dir).replace(/\//g, '\\'), 'C:\\d\\models'); mkdirSync(join(dir, 'x')); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('`kairos library`: the list, picking a model, and a delete that needs a typed yes', async () => {
  const item = (id, name, more = {}) => ({ id, name, root: 'D:\\m', bytes: 20e9, kind: 'chat', engine: true, problem: null, usedBy: null, ...more });
  const view = { folders: [{ path: 'D:\\m', main: true, away: null, bytes: 41e9, count: 2, free: 2e11, skipped: [{ path: 'D:\\m\\ol', why: 'Ollama' }] }], items: [item('1', 'Alpha-Q4'), item('2', 'Beta-Q4', { engine: false, readers: ['3'] }), item('3', 'mmproj', { kind: 'reader' })], leftovers: [{ id: '9', name: 'm\\half', root: 'D:\\m', bytes: 31e9 }], job: null };
  const calls = [], out = []; const api = { get: async path => { calls.push(['GET', path]); return path.includes('/delete') ? { token: 't', name: 'Alpha-Q4', files: [{ path: 'D:\\m\\Alpha-Q4.gguf', bytes: 20e9 }], bytes: 20e9, back: 20e9, kept: [], recycle: true } : view; }, post: async (path, b) => { calls.push(['POST', path, b]); return {}; }, patch: async (path, b) => { calls.push(['PATCH', path, b]); return {}; } };
  const run = (line, more = {}) => libraryCommand(line, { api, p, folder: 'C:\\here', ask: async () => 'y', interactive: true, print: t => out.push(t), ...more });
  await run([]); assert.match(out.at(-1), /D:\\m  main  41\.0 GB in models · 200\.0 GB free\n +1  Alpha-Q4 .*engine runs this type\n +2  Beta-Q4 .*needs another engine · reads pictures\n +unfinished download 31\.0 GB m\\half\n +left out: D:\\m\\ol \(Ollama\)/);
  assert.equal(findModel(view, '2').id, '2'); assert.equal(findModel(view, 'alp').id, '1'); assert.throws(() => findModel(view, 'q4'), /2 models match/); assert.throws(() => findModel(view, 'zzz'), /No model/);
  await run(['rm', 'alpha'], { ask: async () => '' }); await run(['rm', 'alpha'], { interactive: false }); assert.ok(!calls.some(c => c[1] === '/api/library/delete'));
  await run(['rm', 'alpha']); assert.deepEqual(calls.at(-1), ['POST', '/api/library/delete', { token: 't', forever: false }]);
  await run(['rm', 'half'], { ask: async () => 'n' }); assert.equal(calls.at(-1)[1], '/api/library/models/9/delete');
  await run(['rename', '1', 'New', 'name']); assert.deepEqual(calls.filter(c => c[0] === 'PATCH')[0], ['PATCH', '/api/library/models/1', { name: 'New name' }]);
  await assert.rejects(run(['dance']), /There is no/);
});
