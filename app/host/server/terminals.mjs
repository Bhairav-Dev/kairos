/**
 * The terminals of the side panel: real shells of this computer, for the person. The agent has its own way to run commands and never sees these.
 *
 * A terminal lives in the host, so a reload of the page finds it again with what it showed. Output goes out as a stream, keys come in as requests;
 * both only from Kairos's own page (the request guard, and the client header the routes ask for). node-pty is the one the agent component ships.
 */
import { createRequire } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const KEEP = 400_000, MAX = 8;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** PowerShell 7 when it is here, else the one every Windows has; on other systems the person's own shell. */
export function defaultShell({ env = process.env, platform = process.platform, find = name => { const r = spawnSync('where.exe', [name], { encoding: 'utf8', windowsHide: true, timeout: 5000 }); return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : null; } } = {}) {
  if (platform !== 'win32') return { file: env.SHELL || '/bin/sh', args: ['-l'], name: (env.SHELL || 'sh').split('/').pop() };
  const pwsh = find('pwsh.exe');
  return { file: pwsh ?? 'powershell.exe', args: ['-NoLogo'], name: 'PowerShell' };
}

/** What a shell of the person gets: their own settings, without what the host was started with for itself. */
export function shellEnvironment(env = process.env, { bin = null } = {}) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (!/^(STRATA_|DSH_|KAIROS_PARENT|NODE_OPTIONS$|PYTHONHOME$|PYTHONPATH$)/i.test(k)) out[k] = v;
  if (bin) { const key = Object.keys(out).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'; if (!String(out[key] ?? '').toLowerCase().includes(bin.toLowerCase())) out[key] = `${bin};${out[key] ?? ''}`; }
  out.TERM = 'xterm-256color'; out.COLORTERM = 'truecolor';
  return out;
}

export function loadPty(harnessDirs) {
  for (const dir of harnessDirs.filter(Boolean)) { try { if (existsSync(join(dir, 'node_modules', 'node-pty'))) return createRequire(join(dir, 'package.json'))('node-pty'); } catch { /* the next one */ } }
  return null;
}

export function createTerminals({ pty, shell = defaultShell, environment = shellEnvironment, changed = () => {}, now = Date.now }) {
  const open = new Map();
  let count = 0;
  const view = t => ({ id: t.id, title: t.title, cwd: t.cwd, running: t.code === null, code: t.code, startedAt: t.startedAt });
  const get = id => { const t = open.get(String(id)); if (!t) throw fail('This terminal is closed.', 404); return t; };
  const size = (n, low, high, usual) => { const v = Math.round(Number(n)); return v >= low && v <= high ? v : usual; };

  return {
    available: () => Boolean(pty),
    list: () => [...open.values()].map(view),
    /** `command` is typed in as the person would: it can be seen and repeated in the shell. */
    start({ cwd, cols, rows, title = null, command = null }) {
      if (!pty) throw fail('The terminal part is missing. Reinstall Kairos.', 501);
      if ([...open.values()].filter(t => t.code === null).length >= MAX) throw fail(`At most ${MAX} terminals at a time. Close one first.`, 409);
      let folder = cwd; try { if (!statSync(cwd).isDirectory()) throw new Error(); } catch { throw fail('This folder is not there any more.'); }
      const sh = shell(), id = randomBytes(8).toString('hex');
      const proc = pty.spawn(sh.file, sh.args, { name: 'xterm-256color', cols: size(cols, 2, 500, 100), rows: size(rows, 2, 300, 30), cwd: folder, env: environment() });
      const t = { id, title: title ?? `${sh.name} ${++count}`, cwd: folder, proc, code: null, buffer: '', readers: new Set(), startedAt: new Date(now()).toISOString() };
      open.set(id, t);
      proc.onData(data => { t.buffer = (t.buffer + data).slice(-KEEP); for (const r of t.readers) r({ data }); });
      proc.onExit(({ exitCode }) => { t.code = exitCode ?? 0; for (const r of t.readers) r({ exit: t.code }); changed(); });
      if (command) proc.write(`${command}\r`);
      changed(); return view(t);
    },
    write(id, data) { const t = get(id); if (t.code === null) t.proc.write(String(data).slice(0, 1_000_000)); },
    resize(id, cols, rows) { const t = get(id); if (t.code === null) { try { t.proc.resize(size(cols, 2, 500, 100), size(rows, 2, 300, 30)); } catch { /* it ended at this moment */ } } },
    /** What it showed so far, then what comes. Returns the way to stop listening. */
    follow(id, reader) { const t = get(id); reader({ data: t.buffer, first: true }); if (t.code !== null) reader({ exit: t.code }); t.readers.add(reader); return () => t.readers.delete(reader); },
    /** The last lines as plain text, for `kairos` and for the person to copy. */
    text(id, lines = 200) { return get(id).buffer.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b./g, '').replace(/\r\n/g, '\n').split('\n').slice(-lines).join('\n'); },
    close(id) { const t = get(id); open.delete(t.id); if (t.code === null) { try { t.proc.kill(); } catch { /* gone */ } } for (const r of t.readers) r({ closed: true }); changed(); return { closed: t.id }; },
    closeAll() { for (const t of open.values()) if (t.code === null) { try { t.proc.kill(); } catch { /* gone */ } } open.clear(); },
  };
}
