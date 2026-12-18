/** The side panel's back end: files stay inside the chat's folder, project apps come from launch.json, terminals are real, and the record of runs. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { gitStatus, listFolder, createSideRoutes } from '../server/side-routes.mjs';
import { commandLine, createProjectApps, findLaunchFile, readApps } from '../server/project-apps.mjs';
import { createTerminals, loadPty, shellEnvironment } from '../server/terminals.mjs';
import { createActivity, stepOf } from '../server/activity.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'kairos-side-'));
const wait = (until, ms = 8000) => new Promise((yes, no) => { const t0 = Date.now(), tick = () => (until() ? yes() : Date.now() - t0 > ms ? no(new Error('waited too long')) : setTimeout(tick, 40)); tick(); });

test('the file tree shows one level, folders first, and never leaves the chat\'s folder', () => {
  const dir = temp();
  try {
    mkdirSync(join(dir, 'src')); mkdirSync(join(dir, 'node_modules')); writeFileSync(join(dir, 'b.txt'), 'x'); writeFileSync(join(dir, 'A10.md'), 'x'); writeFileSync(join(dir, 'A9.md'), 'x'); writeFileSync(join(dir, 'src', 'i.js'), 'x');
    const top = listFolder(dir); assert.deepEqual(top.entries.map(e => e.name), ['node_modules', 'src', 'A9.md', 'A10.md', 'b.txt']); assert.equal(top.entries[0].hidden, true);
    assert.deepEqual(listFolder(dir, 'src').entries.map(e => e.path), ['src/i.js']);
    for (const bad of ['..', '../x', 'C:\\Windows', '/etc']) assert.throws(() => listFolder(dir, bad), e => e.status === 403 || e.status === 404, bad);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('apps come from the nearest .claude/launch.json, not from above the project', async () => {
  const dir = temp();
  try {
    mkdirSync(join(dir, '.claude')); mkdirSync(join(dir, 'proj', 'sub'), { recursive: true }); mkdirSync(join(dir, 'proj', '.git'));
    writeFileSync(join(dir, '.claude', 'launch.json'), JSON.stringify({ configurations: [{ name: 'outer' }] }));
    assert.equal(findLaunchFile(join(dir, 'proj', 'sub')), null, 'the project stops the search');
    mkdirSync(join(dir, 'proj', '.claude')); writeFileSync(join(dir, 'proj', '.claude', 'launch.json'), JSON.stringify({ configurations: [{ name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev', '--', '--host', 'a b'], port: 5173 }, { name: 'web' }, { name: 'docs', url: 'https://example.com/x' }, { nope: 1 }] }));
    const r = readApps(join(dir, 'proj', 'sub')); assert.deepEqual(r.apps.map(a => [a.name, a.url, a.cwd]), [['web', 'http://localhost:5173', join(dir, 'proj')], ['docs', 'https://example.com/x', join(dir, 'proj')]]);
    assert.equal(commandLine(r.apps[0]), 'npm run dev -- --host "a b"');
    const started = [], apps = createProjectApps({ probe: async () => false, run: app => { started.push(app); const p = new EventEmitter(); p.pid = 1; return p; }, kill: async () => {} });
    void started; const l = await apps.list(join(dir, 'proj')); assert.deepEqual(l.apps.map(a => a.state), ['stopped', 'stopped']);
    await assert.rejects(apps.start(join(dir, 'proj'), 'docs'), /no command/); await assert.rejects(apps.start(join(dir, 'proj'), 'zzz'), /not in the project/);
    writeFileSync(join(dir, 'proj', '.claude', 'launch.json'), '{'); assert.match(readApps(join(dir, 'proj')).problem, /cannot be read/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a project app really starts, says what it prints, and stops', async () => {
  const dir = temp(), apps = createProjectApps({ probe: async () => false });
  try {
    mkdirSync(join(dir, '.claude')); writeFileSync(join(dir, '.claude', 'launch.json'), JSON.stringify({ configurations: [{ name: 'tick', runtimeExecutable: process.execPath, runtimeArgs: ['-e', 'console.log("hello from the app");setInterval(()=>{},1000)'] }] }));
    await apps.start(dir, 'tick'); await wait(() => apps.log(dir, 'tick').includes('hello from the app'));
    assert.equal((await apps.list(dir)).apps[0].state, 'running'); await apps.stop(dir, 'tick'); assert.equal((await apps.list(dir)).apps[0].state, 'stopped');
  } finally { await apps.closeAll(); rmSync(dir, { recursive: true, force: true }); }
});

// node-pty ships with an installed app's harness, not with this checkout: KAIROS_HARNESS_DIR names one; without it the test is skipped.
const harnessDirs = [process.env.KAIROS_HARNESS_DIR];
test('a terminal is a real shell in the folder, without the host\'s own settings', { skip: !loadPty(harnessDirs) }, async () => {
  const pty = loadPty(harnessDirs), dir = temp(), t = createTerminals({ pty });
  try {
    const one = t.start({ cwd: dir, cols: 90, rows: 20 }); let got = ''; const stop = t.follow(one.id, x => { got += x.data ?? ''; });
    await wait(() => /PS .*>|\$ $/.test(got), 15_000); t.write(one.id, 'echo kairos-$((6*7))\r'.replace('$((6*7))', '42')); await wait(() => got.includes('kairos-42'), 10_000);
    assert.match(t.text(one.id), /kairos-42/); assert.equal(t.list()[0].cwd, dir); t.resize(one.id, 120, 30); stop(); t.close(one.id); assert.equal(t.list().length, 0);
    assert.throws(() => t.start({ cwd: join(dir, 'nope') }), /not there/);
  } finally { t.closeAll(); await new Promise(r => setTimeout(r, 800)); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  const env = shellEnvironment({ PATH: 'C:\\x', STRATA_API_KEY: 's', DSH_TOKEN: 't', HOME: 'h' }, { bin: 'C:\\k\\bin' }); assert.deepEqual(Object.keys(env).sort(), ['COLORTERM', 'HOME', 'PATH', 'TERM']); assert.equal(env.PATH, 'C:\\k\\bin;C:\\x');
});

test('the record of a run: steps, who said yes or no, what was refused, pictures', () => {
  const dir = temp(); let clock = Date.parse('2026-12-17T10:00:00Z'); const a = createActivity({ dir, now: () => clock });
  try {
    const id = a.begin({ chatId: 'c1', title: 'Fix the page', folder: dir, mode: 'manual' });
    a.frame(id, { type: 'agent-tool', tool: { id: 't1', name: 'write', verb: 'Write', target: 'a.txt', state: 'proposed' } }); clock += 2000;
    a.frame(id, { type: 'agent-tool', tool: { id: 't1', state: 'denied', effect: 'You said no.' } });
    a.frame(id, { type: 'agent-tool', tool: { id: 't2', name: 'bash', verb: 'Run', target: 'rm -rf /', state: 'denied', effect: 'Plan mode does not run commands.' } });
    a.frame(id, { type: 'agent-tool', tool: { id: 't3', name: 'mcp__strata-browser__browser_open', verb: 'Open', target: 'x.com', state: 'done' } }, { picture: `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}` });
    a.frame(id, { type: 'agent-tool', tool: { id: 't3', name: 'mcp__strata-browser__browser_open', state: 'done' } });
    a.frame(id, { type: 'delta', text: 'Done.' }); a.end(id, { outcome: 'done', undo: { id: 'p', files: 2 } });
    const run = a.run(id); assert.deepEqual(run.steps.map(s => [s.what, s.outcome, s.by]), [['Write a.txt', 'asks', null], ['Write a.txt', 'refused', 'you'], ['Run rm -rf /', 'refused', 'rules'], ['Open x.com', 'done', null]]);
    assert.equal(run.steps[3].picture, 1); assert.equal(a.picture(id, 1).toString(), 'jpg'); assert.equal(run.text, 'Done.');
    assert.deepEqual(a.feed({ only: 'refused' }).map(f => f.what), ['Run rm -rf /', 'Write a.txt']); assert.equal(a.feed().length, 4); assert.deepEqual(a.runs()[0].refused, 2);
    assert.throws(() => a.run('../x'), /No such run/); assert.throws(() => a.picture(id, '../1'), /No such picture/);
    assert.deepEqual(stepOf({ name: 'x', state: 'done' }, { asked: true }).by, 'you');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the routes: a chat is needed, git status is read only, and the panel\'s browser gets the person\'s action', async () => {
  const dir = temp(), calls = [];
  try {
    const routes = createSideRoutes({ root: () => dir, undo: { list: () => ({ points: [] }) }, activity: {}, apps: {}, terminals: {}, browser: async (chat, action, folder) => { calls.push([chat, action.kind, folder]); return { ok: 1 }; } }), q = s => new URLSearchParams(s);
    await assert.rejects(routes('GET', '/api/side/files', {}, q('')), /Which chat/);
    assert.deepEqual((await routes('GET', '/api/side/changes', {}, q('chat=c1'))).body.git, null);
    await routes('POST', '/api/side/browser', { chat: 'c1', kind: 'open', url: 'x' }, q('')); await routes('POST', '/api/side/browser', { kind: 'back' }, q('')); assert.deepEqual(calls, [['c1', 'open', dir], ['side', 'back', null]]);
    assert.equal(await gitStatus(join(dir, 'nope')), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
