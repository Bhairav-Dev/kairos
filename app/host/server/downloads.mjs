/**
 * "Use model files I have" and the Downloads panel, on the host: a thin layer over Strata Control (`strata scan`, `strata downloads`). Control decides what the
 * files are (by content), what is missing and where it would go, and runs the downloads in a background worker; the host only checks the request, asks, and
 * hands the answer to the page. Nothing here reads, moves or writes a model file.
 *
 * Only the installed app has Control (`control` is null in a source checkout), as for the older "Check local model files".
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const control_chars = text => [...text].some(c => c.charCodeAt(0) < 32);

/** A path the person typed or the folder chooser gave: absolute, no control characters. Throws a sentence. */
export function cleanPath(value, what = 'folder') {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || control_chars(text)) throw new Error(`Choose a ${what}.`);
  if (!isAbsolute(text)) throw new Error(`Type the full path of the ${what}.`);
  return text;
}

const VERIFY = new Set(['none', 'size', 'sha']);

/** How long "no downloads" is believed without asking again. Every question starts a program, and the window asks every 8 seconds for as long as it is open. */
export const QUIET_MS = 60_000;

export function createDownloads({ control, newId = () => Math.random().toString(36).slice(2, 10), now = Date.now }) {
  let quiet = null;                                                         // { at, list }: the last answer, when nothing was moving in it
  const changed = async work => { quiet = null; try { return await work; } finally { quiet = null; } };
  const need = () => { if (!control) throw new Error('This is part of the Kairos app.'); return control; };
  /* A check of the SHA-256 of every file reads tens of GB: it runs in the background and the page asks how far it is ("Verifying… 41%"). */
  const checks = new Map();
  return {
    startVerify(path) {
      const clean = cleanPath(path, 'folder or file');
      for (const [id, old] of checks) if (checks.size >= 8 && old.state !== 'running') checks.delete(id);
      const id = newId();
      const check = { id, state: 'running', name: null, done_bytes: 0, total_bytes: 0, percent: 0, result: null, error: null, abort: new AbortController() };
      checks.set(id, check);
      need().scan(clean, { verify: 'sha', signal: check.abort.signal, onEvent: e => { Object.assign(check, { name: e.name, done_bytes: e.done_bytes, total_bytes: e.total_bytes, percent: e.total_bytes ? Math.min(100, Math.floor(100 * e.done_bytes / e.total_bytes)) : 0 }); } })
        .then(result => { Object.assign(check, { state: 'done', percent: 100, result }); })
        .catch(e => { Object.assign(check, { state: check.abort.signal.aborted ? 'cancelled' : 'error', error: String(e?.message ?? e) }); });
      return { id };
    },
    verifyStatus(id) {
      const { abort, ...rest } = checks.get(String(id)) ?? {};
      if (!rest.id) throw new Error('This check is no longer known.');
      return rest;
    },
    cancelVerify(id) { checks.get(String(id))?.abort.abort(); return { ok: true }; },
    /** What the files at `path` are. `verify` 'size' (default) or 'sha' (reads every file; `onEvent` gets the progress). */
    scan(path, { verify = 'size', dest = null, pictures = true, draft = true, loop = false, onEvent = null, signal = null } = {}) {
      return need().scan(cleanPath(path, 'folder or file'), { verify: VERIFY.has(verify) ? verify : 'size', dest: dest ? cleanPath(dest) : null, pictures: pictures !== false, draft: draft !== false, loop: loop === true, onEvent, signal });
    },
    async list() {
      const control = need();
      if (quiet && now() - quiet.at < QUIET_MS) return quiet.list;
      const list = await control.downloadsList();
      quiet = !list.active && !list.worker && !(list.items ?? []).some(i => ['running', 'verifying', 'queued'].includes(i.state)) ? { at: now(), list } : null;
      return list;
    },
    /** Download the files a scan of `path` says are missing, into `dest` (default: beside the person's files). */
    add({ path, dest = null, optional = false, build = 0 }) {
      const n = Number(build);
      return changed(need().downloadsAdd(cleanPath(path, 'folder or file'), { dest: dest ? cleanPath(dest) : null, optional: optional === true, build: Number.isInteger(n) && n > 0 && n < 50 ? n : 0 }));
    },
    /** Download files that name their own address (the model library). */
    fetch(spec) {
      const dir = mkdtempSync(join(tmpdir(), 'kairos-fetch-')), file = join(dir, 'files.json');
      writeFileSync(file, JSON.stringify(spec));
      return changed(need().downloadsFetch(file)).finally(() => rmSync(dir, { recursive: true, force: true }));
    },
    pause(id) { return changed(need().downloadsAction('pause', id)); },
    resume(id) { return changed(need().downloadsAction('resume', id)); },
    cancel(id, discard = false) { return changed(need().downloadsAction('cancel', id, { discard: discard === true })); },
    clear() { return changed(need().downloadsClear()); },
  };
}
