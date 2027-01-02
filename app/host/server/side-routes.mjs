/**
 * /api/side/…: what the side panel shows beside a chat. Files and changes of the chat's folder, its project's apps, terminals, the agent's browser in
 * the person's hands, the safety feed and the record of past runs. Everything is about the chat's own folder (`root(chatId)`), so a page cannot ask for
 * any other place; a terminal or an app only starts from a person's click.
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const HIDE = /^(\.git|node_modules|\.venv|venv|__pycache__|\.next|\.cache|\$RECYCLE\.BIN|System Volume Information)$/i;

/** One level of a folder for the tree: folders first, at most 2,000 entries. `path` is relative to the chat's folder and must stay inside it. */
export function listFolder(root, rel = '') {
  const base = resolve(root), target = resolve(base, rel);
  if (target !== base && !target.startsWith(base + sep)) throw fail('That is outside the chat\'s folder.', 403);
  let entries; try { entries = readdirSync(target, { withFileTypes: true }); } catch { throw fail('This folder cannot be opened.', 404); }
  const rows = [];
  for (const e of entries) {
    if (e.isSymbolicLink()) continue;
    const path = relative(base, join(target, e.name)).replaceAll('\\', '/');
    if (e.isDirectory()) rows.push({ name: e.name, path, folder: true, hidden: HIDE.test(e.name) });
    else if (e.isFile()) { let size = 0, at = 0; try { const s = statSync(join(target, e.name)); size = s.size; at = s.mtimeMs; } catch { /* gone */ } rows.push({ name: e.name, path, folder: false, size, at }); }
  }
  rows.sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  return { root: base, path: relative(base, target).replaceAll('\\', '/'), entries: rows.slice(0, 2000), more: Math.max(0, rows.length - 2000) };
}

/** The project's own git, read only: what is changed and not committed. Null when the folder is not in a repository. */
export function gitStatus(folder, { timeoutMs = 15_000 } = {}) {
  return new Promise(yes => {
    const p = spawn('git', ['-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: folder, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
    const out = []; const timer = setTimeout(() => p.kill(), timeoutMs);
    p.stdout.on('data', d => out.push(d)); p.on('error', () => { clearTimeout(timer); yes(null); });
    p.on('close', code => {
      clearTimeout(timer); if (code) return yes(null);
      const parts = Buffer.concat(out).toString('utf8').split('\0').filter(Boolean), files = [];
      for (let i = 0; i < parts.length; i++) { const x = parts[i], state = x.slice(0, 2), path = x.slice(3); files.push({ path, change: state.includes('?') ? 'new' : state.includes('D') ? 'deleted' : state.includes('A') ? 'added' : state.includes('R') ? 'renamed' : 'changed' }); if (state[0] === 'R') i++; }
      yes(files.slice(0, 1000));
    });
  });
}

export function createSideRoutes({ root, undo, activity, apps, terminals, browser, workspaceOf = () => null }) {
  return async function handle(method, path, body, query, res) {
    const [area, a, b] = path.split('/').filter(Boolean).slice(2), chat = String(query.get('chat') ?? body.chat ?? '');
    const typed = String(query.get('folder') ?? body.folder ?? '');
    const folder = () => { if (typed && ['changes', 'apps'].includes(area)) return resolve(typed); if (!chat) throw fail('Which chat?'); return root(chat); };
    const ok = x => ({ body: x });
    if (area === 'files' && method === 'GET' && !a) return ok(listFolder(folder(), query.get('path') ?? ''));
    if (area === 'changes' && method === 'GET' && !a) { const f = folder(); return ok({ ...undo.list(f, { chatId: query.get('all') === '1' ? null : chat }), git: await gitStatus(f) }); }
    if (area === 'changes' && a && !b && method === 'GET') return ok(await undo.diff(folder(), a, String(query.get('file') ?? '')));
    if (area === 'changes' && a && method === 'POST' && b === 'undo') return ok(await undo.undo(folder(), a, { files: Array.isArray(body.files) ? body.files.map(String) : null, anyway: body.anyway === true }));
    if (area === 'apps' && method === 'GET' && !a) return ok(await apps.list(folder()));
    if (area === 'apps' && method === 'POST' && ['start', 'stop'].includes(a)) return ok(await apps[a](folder(), String(body.name ?? '')));
    if (area === 'apps' && a === 'log' && method === 'GET') return ok({ log: apps.log(folder(), String(query.get('name') ?? '')) });
    if (area === 'feed' && method === 'GET') return ok({ feed: activity.feed({ days: Number(query.get('days')) || 3, chatId: query.get('mine') === '1' ? chat : null, only: query.get('only') }) });
    if (area === 'runs' && method === 'GET' && !a) return ok({ runs: activity.runs({ chatId: query.get('mine') === '1' ? chat : null }) });
    if (area === 'runs' && a && !b && method === 'GET') return ok(activity.run(a));
    if (area === 'runs' && a && b && method === 'GET') { const jpg = activity.picture(a, b); res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': jpg.length, 'cache-control': 'private, max-age=86400' }); res.end(jpg); return null; }
    if (area === 'terminals') {
      if (method === 'GET' && !a) return ok({ available: terminals.available(), terminals: terminals.list() });
      if (method === 'POST' && !a) return ok(terminals.start({ cwd: body.cwd && workspaceOf(body.cwd) ? body.cwd : folder(), cols: body.cols, rows: body.rows, command: typeof body.command === 'string' ? body.command.slice(0, 2000) : null }));
      if (method === 'GET' && b === 'stream') {
        res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
        const send = x => { if (!res.writableEnded) res.write(`${JSON.stringify(x)}\n`); }, beat = setInterval(() => send({ beat: 1 }), 20_000);
        let stop = () => {}; try { stop = terminals.follow(a, x => { send(x); if (x.closed) res.end(); }); } catch (e) { send({ error: e.message }); res.end(); }
        res.on('close', () => { clearInterval(beat); stop(); }); return null;
      }
      if (method === 'GET' && b === 'text') return ok({ text: terminals.text(a, Number(query.get('lines')) || 200) });
      if (method === 'POST' && b === 'input') { terminals.write(a, body.data ?? ''); return ok({ ok: true }); }
      if (method === 'POST' && b === 'size') { terminals.resize(a, body.cols, body.rows); return ok({ ok: true }); }
      if (method === 'DELETE' && a) return ok(terminals.close(a));
    }
    if (area === 'browser' && method === 'POST') return ok(await browser(chat || 'side', body, chat ? folder() : null));
    throw fail('Not found.', 404);
  };
}
