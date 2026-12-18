/**
 * The apps of a project: what its `.claude/launch.json` names, so an app set up for Claude Code can be started in Kairos too. Read again every time,
 * never written. Starting one runs the command that file holds, so only the person's click (or `kairos apps start`) does it, never the agent.
 */
import { spawn } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, parse, resolve } from 'node:path';
import { endTree } from './process-tree.mjs';
import { shellEnvironment } from './terminals.mjs';

const KEEP = 60_000;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** The nearest launch.json at or above a folder, not above the project (the folder with .git) and at most five steps up. */
export function findLaunchFile(folder) {
  for (let dir = resolve(folder), n = 0; n < 5; dir = dirname(dir), n++) {
    const file = join(dir, '.claude', 'launch.json');
    try { if (statSync(file).isFile()) return { file, root: dir }; } catch { /* one up */ }
    try { statSync(join(dir, '.git')); return null; } catch { /* not the top of a project */ }
    if (dir === parse(dir).root) return null;
  }
  return null;
}

export function readApps(folder) {
  const found = findLaunchFile(folder); if (!found) return { file: null, root: folder, apps: [], problem: null };
  let list; try { list = JSON.parse(readFileSync(found.file, 'utf8')).configurations; } catch (e) { return { ...found, apps: [], problem: `launch.json cannot be read: ${e.message}` }; }
  const seen = new Set(), apps = [];
  for (const c of Array.isArray(list) ? list : []) {
    const name = typeof c?.name === 'string' ? c.name.trim().slice(0, 100) : ''; if (!name || seen.has(name)) continue; seen.add(name);
    const port = Number.isInteger(c.port) && c.port > 0 && c.port < 65536 ? c.port : null;
    const url = typeof c.url === 'string' && /^https?:\/\//i.test(c.url) ? c.url : port ? `http://localhost:${port}` : null;
    const command = typeof c.runtimeExecutable === 'string' && c.runtimeExecutable.trim() ? c.runtimeExecutable.trim() : null;
    apps.push({ name, command, args: Array.isArray(c.runtimeArgs) ? c.runtimeArgs.map(String) : [], cwd: typeof c.cwd === 'string' ? resolve(found.root, c.cwd.replace(/\$\{workspaceFolder\}/g, found.root)) : found.root, port, url, env: c.env && typeof c.env === 'object' ? Object.fromEntries(Object.entries(c.env).map(([k, v]) => [k, String(v)])) : {} });
  }
  return { ...found, apps, problem: null };
}

/** A command as cmd reads it: `npm`, `yarn` and the like are .cmd files on Windows and need the shell. */
const quote = a => (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`);
export const commandLine = app => [app.command, ...app.args].map(quote).join(' ');

const answers = port => new Promise(yes => { const s = connect({ port, host: '127.0.0.1' }); s.setTimeout(600, () => { s.destroy(); yes(false); }); s.once('connect', () => { s.destroy(); yes(true); }); s.once('error', () => yes(false)); });

export function createProjectApps({ changed = () => {}, run = null, probe = answers, kill = endTree, now = Date.now } = {}) {
  const live = new Map();     // root + name -> { proc, log, state, code, startedAt }
  const key = (root, name) => `${resolve(root).toLowerCase()}|${name}`;
  const start_ = run ?? (app => spawn(commandLine(app), { cwd: app.cwd, shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...shellEnvironment(), ...app.env, ...(app.port ? { PORT: String(app.port) } : {}), FORCE_COLOR: '0' } }));

  async function list(folder) {
    const found = readApps(folder);
    const apps = await Promise.all(found.apps.map(async a => {
      const r = live.get(key(found.root, a.name)), up = a.port ? await probe(a.port) : false;
      const state = r && r.code === null ? (a.port && !up ? 'starting' : 'running') : up ? 'elsewhere' : r?.code ? 'failed' : 'stopped';   // elsewhere: something already answers on its port
      return { name: a.name, command: a.command ? commandLine(a) : null, port: a.port, url: a.url, state, code: r?.code ?? null, startedAt: r?.startedAt ?? null };
    }));
    return { file: found.file, root: found.root, problem: found.problem, apps };
  }
  const find = (folder, name) => { const found = readApps(folder), app = found.apps.find(a => a.name === name); if (!app) throw fail('This app is not in the project\'s launch.json.', 404); return { root: found.root, app }; };
  async function start(folder, name) {
    const { root, app } = find(folder, name), k = key(root, name), before = live.get(k);
    if (before && before.code === null) return list(folder);
    if (!app.command) throw fail('launch.json names no command for this app. It can only be opened.');
    if (app.port && await probe(app.port)) throw fail(`Something already answers on port ${app.port}. Open it, or close that program first.`, 409);
    const r = { log: '', code: null, startedAt: new Date(now()).toISOString(), proc: null }; live.set(k, r);
    const note = text => { r.log = (r.log + text).slice(-KEEP); };
    note(`> ${commandLine(app)}\n`); r.proc = start_(app);
    r.proc.stdout?.on('data', d => note(String(d))); r.proc.stderr?.on('data', d => note(String(d)));
    r.proc.once('error', e => { note(`${e.message}\n`); r.code ??= 1; changed(); }); r.proc.once('exit', c => { r.code = r.stopping ? 0 : c ?? 1; note(`\n(ended${r.stopping ? '' : `, code ${c}`})\n`); changed(); });
    changed(); return list(folder);
  }
  async function stop(folder, name) {
    const { root } = find(folder, name), r = live.get(key(root, name)); if (!r || r.code !== null) throw fail('Kairos did not start this app, or it has ended.', 409);
    r.stopping = true; await kill(r.proc); r.code ??= 0; changed(); return list(folder);
  }
  return { list, start, stop, log: (folder, name) => { const { root } = find(folder, name); return live.get(key(root, name))?.log ?? ''; }, closeAll: () => Promise.allSettled([...live.values()].filter(r => r.code === null && r.proc?.pid).map(r => { r.stopping = true; return kill(r.proc); })) };
}
