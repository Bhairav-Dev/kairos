/**
 * The model library: the folders a person names, the models in them, and renaming, moving and deleting those.
 *
 * Rules that keep weights safe:
 * - A model Kairos runs is never touched here: its settings name the files. (Compared by the file itself, not only by its path: the same file can
 *   have a second name in another folder.)
 * - A name that is taken is never written over. A move to another drive copies, reads the copy back, compares, and only then removes the original.
 * - A delete says first which files go, how much space comes back, and whether they go to the Recycle Bin. Without that plan's token nothing is deleted.
 * - Only files the scan found are ever touched, never a whole folder. A folder is removed only when it is empty afterwards.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { statfs, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const SCAN_MS = 45_000, FRESH_MS = 20_000, KEEP_FREE = 5e9;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const same = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();
const inside = (parent, child) => { const r = relative(resolve(parent), resolve(child)); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
export const gb = n => (n >= 1e8 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

/** A file name a person typed: no path, no characters Windows refuses, none of its reserved names. */
export function cleanName(value) {
  const name = String(value ?? '').trim().replace(/\.(gguf|safetensors|strata)$/i, '').trim();
  if (!name) throw fail('Type a name.');
  if (/[<>:"/\\|?*\x00-\x1f]/.test(name)) throw fail('A name cannot have any of these: < > : " / \\ | ? *');
  if (/[. ]$/.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) || name.length > 180) throw fail('Windows does not allow this name.');
  return name;
}
/** The same file under its new name; the part number and the ending stay. */
export const renamed = (path, name) => join(dirname(path), name + (/(-\d{5}-of-\d{5})?\.[^.]+$/.exec(basename(path))?.[0] ?? ''));

/** Every full path a run config names, wherever it stands. */
export function pathsIn(value, out = new Set()) {
  if (typeof value === 'string') { if (isAbsolute(value) && value.length < 1000) out.add(value); }
  else if (Array.isArray(value)) value.forEach(v => pathsIn(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach(v => pathsIn(v, out));
  return out;
}

/** Sends files to Windows' Recycle Bin, one by one. */
const RECYCLE = `$ErrorActionPreference='Stop'
$in = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName Microsoft.VisualBasic
foreach ($f in $in.files) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($f, 'OnlyErrorDialogs', 'SendToRecycleBin') }
'{"ok":true}'`;
function powershell(input) {
  return new Promise((yes, no) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(RECYCLE, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
    const timer = setTimeout(() => p.kill(), 120_000);
    p.on('error', no); p.on('close', () => { clearTimeout(timer); try { yes(JSON.parse(out.trim().split('\n').pop())); } catch { no(new Error(err.replace(/#< CLIXML[\s\S]*/, '').trim().slice(0, 200) || 'The Recycle Bin did not answer.')); } });
    p.stdin.end(JSON.stringify(input));
  });
}
const run = (program, args) => new Promise(yes => { execFile(program, args, { timeout: 10_000, windowsHide: true }, (e, out) => yes(e ? '' : String(out))); });
/** The most a drive's Recycle Bin takes, and whether it is on: two small programs of Windows, because PowerShell needs seconds to start. */
async function binOf(path) {
  const id = /\{[0-9a-f-]+\}/i.exec(await run('mountvol.exe', [parse(resolve(path)).root.slice(0, 2), '/L']))?.[0];
  const set = id ? await run('reg.exe', ['query', `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\BitBucket\\Volume\\${id}`]) : '', value = name => parseInt(new RegExp(`${name}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i').exec(set)?.[1] ?? '', 16);
  return { max: (value('MaxCapacity') || 0) * 1024 * 1024, off: !set || value('NukeOnDelete') === 1 };
}
export const windowsBin = {
  ask: path => (process.platform === 'win32' ? binOf(path) : Promise.resolve({ max: 0, off: true })),
  send: files => powershell({ files }),
};

const scanApart = root => new Promise(yes => {
  execFile(process.execPath, [join(import.meta.dirname, 'library-scan.mjs'), root], { timeout: SCAN_MS, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (e, out) => {
    try { yes(JSON.parse(out)); } catch { yes({ root, error: e?.killed ? 'no-answer' : 'failed' }); }
  });
});
const spaceOf = root => Promise.race([statfs(root).then(s => ({ free: s.bavail * s.bsize, total: s.blocks * s.bsize, type: s.type }), () => null), new Promise(r => setTimeout(r, 2000, null))]);

/**
 * @param {object} deps
 * @param {string} deps.file          where the list of folders is kept
 * @param {() => string|null} deps.ownFolder      Kairos's own model folder: shown, and only Kairos's own Models page changes it
 * @param {() => {folder: string, by: string}[]} deps.configFolders   where run configs (strata-*.json) name files in use, and whose they are
 */
export function createLibrary({ file, ownFolder = () => null, configFolders = () => [], scan = scanApart, bin = windowsBin, space = spaceOf, changed = () => {}, now = Date.now }) {
  let saved = { folders: [], main: null };
  try { const s = JSON.parse(readFileSync(file, 'utf8')); if (Array.isArray(s.folders)) saved = { folders: s.folders.filter(f => typeof f === 'string' && isAbsolute(f)), main: s.main ?? null }; } catch { /* no folders yet */ }
  const save = () => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.new`, JSON.stringify(saved, null, 1)); renameSync(`${file}.new`, file); };
  const scans = new Map();    // folder (lower case) -> { at, busy: promise|null, result }
  const plans = new Map();    // token -> { files, until }
  let job = null;

  const look = (root, fresh) => {
    const key = resolve(root).toLowerCase(), known = scans.get(key);
    if (known?.busy) return known.busy;
    if (known?.result && !fresh && now() - known.at < FRESH_MS) return Promise.resolve(known.result);
    const busy = scan(root).then(result => { scans.set(key, { at: now(), busy: null, result: result.error && result.error !== 'missing' && known?.result && !known.result.error ? { ...known.result, away: result.error } : result }); return scans.get(key).result; });
    scans.set(key, { ...known, busy }); return busy;
  };
  const roots = () => { const own = ownFolder(); return [...saved.folders.map(path => ({ path, own: false })), ...(own && existsSync(own) && !saved.folders.some(f => same(f, own)) ? [{ path: own, own: true }] : [])]; };

  /** What each run config holds on to: files by what they are (drive and number), so a second name of the same file counts too. */
  function usage() {
    const used = new Map();
    for (const { folder, by } of configFolders()) for (const name of (() => { try { return readdirSync(folder).filter(n => /^strata-.*\.json$/.test(n)); } catch { return []; } })()) {
      let config; try { config = JSON.parse(readFileSync(join(folder, name), 'utf8')); } catch { continue; }
      const label = `${config.model_name ?? name.replace(/^strata-|\.json$/g, '')} in ${by}`;
      const mark = path => { try { const s = statSync(path, { bigint: true }); const key = `${s.dev}:${s.ino}`; if (s.isFile() && !used.has(key)) used.set(key, label); } catch { /* gone */ } };
      for (const path of pathsIn(config)) mark(path);
    }
    return used;
  }

  async function view({ fresh = false } = {}) {
    const used = usage(), folders = [], items = [], cuts = new Map(), leftovers = [], seen = new Map();
    const looked = await Promise.all(roots().map(async r => ({ ...r, result: await look(r.path, fresh), room: await space(r.path) })));
    for (const r of looked) {
      const { result } = r, away = result.away ?? (result.error || null);
      let bytes = 0, count = 0;
      for (const i of result.items ?? []) {
        if (seen.has(i.id)) continue;                   // a folder inside another one
        const usedBy = i.files.map(f => used.get(f.key)).find(Boolean) ?? null;
        seen.set(i.id, true); bytes += i.bytes; count += i.kind === 'chat' || i.kind === 'image' ? 1 : 0;
        items.push({ ...i, root: r.path, own: r.own, usedBy, problem: usedBy || r.own ? null : i.problem, linked: i.files.some(f => f.links > 1), away: Boolean(away) });
      }
      for (const l of result.leftovers ?? []) if (!seen.has(l.id)) { seen.set(l.id, true); leftovers.push({ ...l, root: r.path }); }
      folders.push({ path: r.path, own: r.own, main: saved.main !== null && same(r.path, saved.main), away, bytes, count, free: r.room?.free ?? null, total: r.room?.total ?? null, skipped: result.skipped ?? [], truncated: result.truncated ?? false });
    }
    // Kairos runs its own cut of a model ("trunk40-X"): the model it was made from is in use as well.
    for (const i of items) if (i.kind === 'prepared' && i.usedBy) cuts.set(`${i.root}|${i.name.replace(/^trunk\d+-/, '')}`, i.usedBy);
    for (const i of items) if (i.own && !i.usedBy) for (const [key, by] of cuts) if (key.startsWith(`${i.root}|`) && i.name.endsWith(key.slice(i.root.length + 1))) i.usedBy = by;
    const place = new Map(folders.map((f, n) => [f.path, n]));
    items.sort((a, b) => place.get(a.root) - place.get(b.root) || a.name.localeCompare(b.name));
    return { folders, items, leftovers, main: saved.main, job: job && { ...job, abort: undefined } };
  }
  const item = async id => { const v = await view(); const found = v.items.find(i => i.id === id) ?? v.leftovers.find(l => l.id === id); if (!found) throw fail('This model is not in your folders any more. Look again.', 404); return { v, found }; };
  const free = found => {
    if (found.own) throw fail('This is in Kairos\'s own folder. Remove it on the Models page.', 409);
    if (found.usedBy) throw fail(`These files are in use: ${found.usedBy}. Remove that model there first.`, 409);
    if (found.away) throw fail('This drive does not answer right now.', 409);
    if (job?.state === 'running') throw fail('Wait for the move to finish.', 409);
  };
  const forget = (...paths) => { for (const p of paths) for (const key of scans.keys()) if (inside(key, p) || inside(p, key)) scans.delete(key); changed(); };

  async function addFolder(path, { main = false } = {}) {
    const typed = String(path ?? '').trim();
    if (!isAbsolute(typed)) throw fail('Type the full path of a folder, such as D:\\Models.');
    const folder = resolve(typed);
    const s = await Promise.race([stat(folder).catch(() => null), new Promise(r => setTimeout(r, 5000, undefined))]);
    if (s === undefined) throw fail('This drive does not answer.'); if (!s?.isDirectory()) throw fail('There is no such folder.');
    if (parse(folder).root === folder) throw fail('Choose a folder on the drive, not the whole drive.');
    if (/lm[-_ ]?studio/i.test(folder) || (existsSync(join(folder, 'blobs')) && existsSync(join(folder, 'manifests')))) throw fail('This folder belongs to Ollama or LM Studio. Their models stay with them.');
    if (!saved.folders.some(f => same(f, folder))) saved.folders.push(folder);
    if (main || !saved.main) saved.main = folder;
    save(); changed(); return { folder };
  }
  /** Stops watching a folder. Nothing in it is touched. */
  function dropFolder(path) {
    const before = saved.folders.length; saved.folders = saved.folders.filter(f => !same(f, path));
    if (saved.folders.length === before) throw fail('This folder is not on the list.', 404);
    if (saved.main && same(saved.main, path)) saved.main = saved.folders[0] ?? null;
    save(); forget(path); return { removed: path };
  }

  async function rename(id, name) {
    const { found } = await item(id); free(found);
    if (!found.format) throw fail('Only a model can be renamed.');
    const clean = cleanName(name), pairs = found.files.map(f => [f.path, renamed(f.path, clean)]);
    const only = pairs.every(([a, b]) => same(a, b));            // only capitals differ: Windows calls that the same file
    if (!only) for (const [, to] of pairs) if (existsSync(to)) throw fail(`${basename(to)} is already there.`, 409);
    const done = [];
    try { for (const [from, to] of pairs) { renameSync(from, to); done.push([from, to]); } }
    catch (e) { for (const [from, to] of done.reverse()) { try { renameSync(to, from); } catch { /* said below */ } } throw fail(/EBUSY|EPERM|EACCES/.test(e.code) ? 'Another program has this file open. Close it and try again.' : e.message, 409); }
    forget(found.root); return { name: clean };
  }

  /** Copies one file, hashing as it goes, then reads the copy back. The original is still there when this returns. */
  async function copyChecked(from, to, signal, tick) {
    const part = `${to}.kairos-part`, a = createHash('sha256'), b = createHash('sha256');
    try {
      await pipeline(createReadStream(from, { highWaterMark: 4 << 20 }), new Transform({ transform(c, _, n) { a.update(c); tick(c.length); n(null, c); } }), createWriteStream(part, { flags: 'wx', flush: true }), { signal });
      await pipeline(createReadStream(part, { highWaterMark: 4 << 20 }), async function* (source) { for await (const c of source) { b.update(c); tick(c.length); } }, { signal });
      if (a.digest('hex') !== b.digest('hex')) throw fail('The copy is not the same as the original. Nothing was removed.', 500);
      if (existsSync(to)) throw fail(`${basename(to)} is already there.`, 409);
      renameSync(part, to);
    } catch (e) { try { unlinkSync(part); } catch { /* none */ } throw e; }
  }
  const tidy = (dir, root) => { for (let d = dir; inside(root, d) && !same(root, d); d = dirname(d)) { try { rmdirSync(d); } catch { break; } } };   // rmdir takes empty folders only

  async function move(id, folder, { readers = true } = {}) {
    const { v, found } = await item(id); free(found);
    if (!found.format) throw fail('Only a model can be moved.');
    const target = v.folders.find(f => same(f.path, folder)); if (!target) throw fail('Choose one of your model folders.');
    if (target.own) throw fail('Kairos keeps its own folder itself.'); if (target.away) throw fail('This drive does not answer right now.');
    const place = same(found.folder, found.root) ? found.name : basename(found.folder), to = join(target.path, place);
    if (same(to, found.folder)) throw fail('It is already there.');
    // Its picture reader goes along. One that another model here uses too is copied instead.
    const others = v.items.filter(i => i.id !== id && i.folder === found.folder && i.kind === 'chat').flatMap(i => i.readers ?? []);
    const helpers = readers ? v.items.filter(i => (found.readers ?? []).includes(i.id)) : [];
    const list = [...found.files.map(f => ({ ...f, keep: false })), ...helpers.flatMap(h => h.files.map(f => ({ ...f, keep: others.includes(h.id) || Boolean(h.usedBy) })))].map(f => ({ ...f, to: join(to, basename(f.path)) }));
    for (const f of list) if (existsSync(f.to)) throw fail(`${basename(f.to)} is already in ${to}.`, 409);
    const sameDrive = parse(resolve(found.folder)).root.toLowerCase() === parse(to).root.toLowerCase(), copied = list.filter(f => !sameDrive || f.keep).reduce((n, f) => n + f.bytes, 0);
    if (copied && target.free !== null && target.free < copied + KEEP_FREE) throw fail(`There is not enough room: it needs ${gb(copied + KEEP_FREE)} and ${gb(target.free)} are free.`, 409);
    const abort = new AbortController();
    job = { id: randomUUID().slice(0, 8), kind: 'move', name: found.name, to, total: copied * 2, done: 0, state: 'running', error: null, abort };
    const mine = job; let told = 0;
    const tick = n => { mine.done += n; if (now() - told > 700) { told = now(); changed(); } };
    const made = !existsSync(to); mkdirSync(to, { recursive: true });
    mine.finished = (async () => {
      const arrived = [];
      try {
        for (const f of list) { if (sameDrive && !f.keep) renameSync(f.path, f.to); else await copyChecked(f.path, f.to, abort.signal, tick); arrived.push(f); }
        // every file is there and compared: now the originals go
        if (!sameDrive) for (const f of list) if (!f.keep) unlinkSync(f.path);
        tidy(found.folder, found.root); mine.state = 'done';
      } catch (e) {
        for (const f of arrived) { try { if (sameDrive && !f.keep) renameSync(f.to, f.path); else if (existsSync(f.path)) unlinkSync(f.to); } catch { /* both copies stay */ } }
        if (made) { try { rmdirSync(to); } catch { /* not empty */ } }
        mine.state = abort.signal.aborted ? 'cancelled' : 'failed'; mine.error = abort.signal.aborted ? null : e.status ? e.message : `It did not work: ${e.message}`;
      } finally { forget(found.root, target.path); }
    })();
    changed(); return { job: mine.id };
  }
  function cancelMove() { if (job?.state === 'running') job.abort.abort(); return { ok: true }; }

  /** What a delete would do, in numbers. Its token is the only key to remove(). */
  async function plan(id) {
    const { v, found } = await item(id); free(found);
    const others = v.items.filter(i => i.id !== id && i.folder === found.folder && i.kind === 'chat').flatMap(i => i.readers ?? []);
    const helpers = v.items.filter(i => (found.readers ?? []).includes(i.id)), gone = helpers.filter(h => !others.includes(h.id) && !h.usedBy), kept = helpers.filter(h => !gone.includes(h));
    const files = [...found.files, ...gone.flatMap(h => h.files)], bytes = files.reduce((n, f) => n + f.bytes, 0);
    const back = files.filter(f => f.links < 2).reduce((n, f) => n + f.bytes, 0), box = await bin.ask(found.folder);
    const token = randomUUID(); plans.set(token, { found, files, until: now() + 10 * 60_000 });
    for (const [t, p] of plans) if (p.until < now()) plans.delete(t);
    return { token, name: found.name, files: files.map(f => ({ path: f.path, bytes: f.bytes })), bytes, back, kept: kept.map(k => k.name), recycle: !box.off && box.max > bytes, binMax: box.max };
  }
  async function remove(token, { forever = false } = {}) {
    const p = plans.get(token); plans.delete(token);
    if (!p || p.until < now()) throw fail('Look at what will be deleted once more, then confirm.', 409);
    const { found: today } = await item(p.found.id); free(today);
    // the very files that were shown: none exchanged, none grown since
    for (const f of p.files) { let s; try { s = statSync(f.path, { bigint: true }); } catch { throw fail('These files changed meanwhile. Look again.', 409); } if (`${s.dev}:${s.ino}` !== f.key || Number(s.size) !== f.bytes) throw fail('These files changed meanwhile. Look again.', 409); }
    const paths = p.files.map(f => f.path);
    if (!forever) { const box = await bin.ask(p.found.folder), bytes = p.files.reduce((n, f) => n + f.bytes, 0); if (box.off || box.max <= bytes) throw fail('This is too big for the Recycle Bin. It can only be deleted for good.', 409); }
    try { if (forever) for (const path of paths) unlinkSync(path); else await bin.send(paths); }
    catch (e) { forget(p.found.root); throw fail(/EBUSY|EPERM|EACCES/.test(e.code) ? 'Another program has a file open. Close it and try again.' : e.message, 409); }
    const left = paths.filter(existsSync);
    tidy(p.found.folder, p.found.root); forget(p.found.root);
    if (left.length) throw fail(`${left.length} of ${paths.length} files are still there: ${left.map(x => basename(x)).join(', ')}`, 409);
    return { deleted: paths.length, forever };
  }

  return { view, addFolder, dropFolder, setMain: async path => { const f = saved.folders.find(x => same(x, path)); if (!f) throw fail('This folder is not on the list.', 404); saved.main = f; save(); changed(); return { main: f }; }, rename, move, cancelMove, plan, remove, main: () => saved.main, folders: () => [...saved.folders], settled: () => job?.finished, refresh: (...p) => forget(...(p.length ? p : saved.folders)) };
}
