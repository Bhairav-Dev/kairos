/**
 * Undo points: how a folder was before the agent worked in it, and after. Kept with git in a store of Kairos's own, so it works in any folder and
 * never touches a project's own repository (its history, index, hooks and settings are not read or written).
 *
 * - A point is a whole picture of the folder, but a file that did not change costs nothing.
 * - Going back first takes a picture of now, so going back can be undone as well.
 * - Left out: what the project's .gitignore names, node_modules and the like, model weights, files over 40 MB, and repositories inside the folder.
 *   `left` says how much that was, so nobody counts on something that is not there.
 * - A folder too big to picture in time gets no points and says why. A drive, a home folder or Kairos's own data never gets any.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';
import { homedir } from 'node:os';

const MAX_FILE = 40 * 1024 * 1024, KEEP_POINTS = 120, KEEP_MS = 30 * 86_400_000, LIMIT_MS = 25_000;
const EXCLUDE = ['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.next', '.nuxt', '.turbo', '.cache', 'target/debug', 'target/release', '*.gguf', '*.safetensors', '*.strata', '*.incomplete', '*.part', 'Thumbs.db', '.DS_Store'];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const low = p => resolve(p).toLowerCase();

function git(args, { dir, work, input = null, timeoutMs = LIMIT_MS } = {}) {
  return new Promise((yes, no) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };
    for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|NAMESPACE|CONFIG)/i.test(k)) delete env[k];
    const fixed = ['core.autocrlf=false', 'core.safecrlf=false', 'core.longpaths=true', 'core.fsmonitor=false', 'core.hooksPath=', 'core.quotePath=false', 'core.symlinks=false', 'gc.auto=0', 'user.name=Kairos', 'user.email=kairos@localhost', 'commit.gpgsign=false', 'advice.addEmbeddedRepo=false', `safe.directory=${resolve(work).replaceAll('\\', '/')}`].flatMap(c => ['-c', c]);
    const p = spawn('git', [...fixed, ...(args[0] === 'init' ? [] : [`--git-dir=${dir}`, `--work-tree=${work}`]), ...args], { cwd: work, env, windowsHide: true });
    const out = [], err = []; let late = false;
    const timer = setTimeout(() => { late = true; p.kill('SIGKILL'); }, timeoutMs);
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => err.push(d));
    p.on('error', e => { clearTimeout(timer); no(e.code === 'ENOENT' ? fail('Git is not installed, and undo points need it.', 501) : e); });
    p.on('close', code => { clearTimeout(timer); if (late) no(Object.assign(fail('This folder is too big for undo points.'), { late: true })); else if (code) no(new Error(Buffer.concat(err).toString('utf8').trim().split('\n').slice(-2).join(' ').slice(0, 300) || `git ${code}`)); else yes(Buffer.concat(out)); });
    p.stdin.on('error', () => {}); p.stdin.end(input ?? '');
  });
}
const names = buffer => buffer.toString('utf8').split('\0').filter(Boolean);

export function createUndo({ dir, forbidden = () => [], changed = () => {}, now = Date.now }) {
  const lines = new Map(), broken = new Map();   // folder -> the work waiting on it; folder -> why it gets no points
  const inLine = (folder, work) => { const key = low(folder), run = (lines.get(key) ?? Promise.resolve()).then(work, work); lines.set(key, run.catch(() => {})); return run; };
  const store = folder => join(dir, createHash('sha256').update(low(folder)).digest('hex').slice(0, 16));
  const listFile = folder => join(store(folder), 'points.json');
  const read = folder => { try { return JSON.parse(readFileSync(listFile(folder), 'utf8')); } catch { return { folder: resolve(folder), points: [] }; } };
  const write = (folder, data) => { writeFileSync(`${listFile(folder)}.new`, JSON.stringify(data)); renameSync(`${listFile(folder)}.new`, listFile(folder)); };

  function refused(folder) {
    const f = low(folder), root = parse(resolve(folder)).root.toLowerCase();
    if (f === root) return 'A whole drive gets no undo points. Choose a folder in it.';
    if (f === low(homedir()) || ['Documents', 'Desktop', 'Downloads'].some(n => f === low(join(homedir(), n)))) return 'This folder holds everything of yours, so it gets no undo points. Choose the folder of the project.';
    if (forbidden().filter(Boolean).some(x => { const b = low(x); return f === b || b.startsWith(`${f}\\`) || b.startsWith(`${f}/`) || f.startsWith(`${b}\\`) || f.startsWith(`${b}/`); })) return 'Kairos keeps its own files here, so this folder gets no undo points.';
    return broken.get(f) ?? null;
  }

  async function ready(folder) {
    const at = store(folder);
    if (!existsSync(join(at, 'HEAD'))) {
      mkdirSync(at, { recursive: true, mode: 0o700 }); await git(['init', '-q', '--bare', at], { dir: at, work: folder });
      await git(['config', 'core.bare', 'false'], { dir: at, work: folder });
    }
    mkdirSync(join(at, 'info'), { recursive: true });
    writeFileSync(join(at, 'info', 'attributes'), '* !text !eol !diff -filter -ident\n');   // bytes go in and come out as they are
    return at;
  }
  /** The folder as it is, as a tree. */
  async function picture(folder) {
    const at = await ready(folder), opt = { dir: at, work: folder };
    writeFileSync(join(at, 'info', 'exclude'), `${EXCLUDE.join('\n')}\n`);
    const fresh = names(await git(['ls-files', '-o', '-m', '--exclude-standard', '-z'], opt)), big = fresh.filter(n => { try { return statSync(join(folder, n)).size > MAX_FILE; } catch { return false; } });
    if (big.length) writeFileSync(join(at, 'info', 'exclude'), `${[...EXCLUDE, ...big.map(b => `/${b.replace(/([\\*?[\]!# ])/g, '\\$1')}`)].join('\n')}\n`);
    const tracked = big.filter(b => !b.endsWith('/'));
    if (tracked.length) await git(['rm', '-q', '--cached', '--ignore-unmatch', '-z', '--pathspec-from-file=-', '--pathspec-file-nul'].filter(a => a !== '-z'), { ...opt, input: tracked.join('\0') });
    await git(['add', '-A', '--ignore-errors', '.'], opt);
    return { tree: (await git(['write-tree'], opt)).toString().trim(), left: big };
  }
  async function keep(folder, tree, note) {
    const at = store(folder), opt = { dir: at, work: folder }, id = (await git(['commit-tree', tree, '-m', 'point'], opt)).toString().trim();
    await git(['update-ref', `refs/points/${id}`, id], opt); return { id, tree, at: new Date(now()).toISOString(), ...note };
  }
  async function prune(folder, data) {
    const old = data.points.filter((p, i) => i < data.points.length - KEEP_POINTS || now() - Date.parse(p.at) > KEEP_MS); if (!old.length) return;
    data.points = data.points.filter(p => !old.includes(p)); const kept = new Set(data.points.flatMap(p => [p.id, p.after?.id]));
    const opt = { dir: store(folder), work: folder };
    for (const id of new Set(old.flatMap(p => [p.id, p.after?.id]).filter(i => i && !kept.has(i)))) await git(['update-ref', '-d', `refs/points/${id}`], opt).catch(() => {});
    if (data.points.length % 40 === 0) await git(['gc', '-q', '--prune=now'], { ...opt, timeoutMs: 120_000 }).catch(() => {});
  }
  const compare = async (folder, a, b) => {
    const opt = { dir: store(folder), work: folder }, raw = names(await git(['diff', '--no-renames', '--name-status', '-z', a, b], opt)), count = new Map();
    for (const line of names(await git(['diff', '--no-renames', '--numstat', '-z', a, b], opt))) { const [added, removed, ...name] = line.split('\t'); count.set(name.join('\t'), added === '-' ? { binary: true } : { added: Number(added), removed: Number(removed) }); }
    const files = []; for (let i = 0; i + 1 < raw.length; i += 2) files.push({ path: raw[i + 1], change: { A: 'added', D: 'deleted' }[raw[i]] ?? 'changed', ...count.get(raw[i + 1]) });
    return files;
  };
  const point = (folder, id) => { const data = read(folder), p = data.points.find(x => x.id === String(id)); if (!p) throw fail('This undo point is gone.', 404); return { data, p }; };

  /** Puts files back as a point has them. A file the point does not know is removed; the picture taken just before still has it. */
  async function putBack(folder, id, files) {
    const opt = { dir: store(folder), work: folder }, has = new Set(names(await git(['ls-tree', '-r', '--name-only', '-z', id], opt))), back = files.filter(f => has.has(f)), gone = files.filter(f => !has.has(f));
    if (back.length) await git(['checkout', id, '--pathspec-from-file=-', '--pathspec-file-nul'], { ...opt, input: back.map(f => `:(literal)${f}`).join('\0') });
    for (const f of gone) { try { unlinkSync(join(folder, f)); } catch { /* not there */ } for (let d = dirname(join(folder, f)); low(d) !== low(folder) && low(d).startsWith(low(folder)); d = dirname(d)) { try { rmdirSync(d); } catch { break; } } }
    return { back: back.length, gone: gone.length };
  }

  return {
    /** Before a turn. Resolves the point, or { why } when this folder gets none. It never throws: a chat must not fail because of it. */
    before: (folder, note = {}) => inLine(folder, async () => {
      const why = refused(folder); if (why) return { why };
      try {
        if (!statSync(folder).isDirectory()) return { why: 'This folder is not there.' };
        const { tree, left } = await picture(folder), data = read(folder), p = { ...await keep(folder, tree, { ...note, left: left.slice(0, 20), leftCount: left.length }), after: null };
        data.points.push(p); await prune(folder, data); write(folder, data); return { id: p.id };
      } catch (e) { if (e.late || e.status === 501) broken.set(low(folder), e.message); return { why: e.message }; }
    }),
    /** After the turn. A turn that changed nothing leaves no point behind. */
    after: (folder, id) => inLine(folder, async () => {
      try {
        const { data, p } = point(folder, id), { tree } = await picture(folder);
        if (tree === p.tree) { data.points = data.points.filter(x => x !== p); await git(['update-ref', '-d', `refs/points/${p.id}`], { dir: store(folder), work: folder }).catch(() => {}); write(folder, data); return { files: [] }; }
        p.after = await keep(folder, tree, {}); p.files = await compare(folder, p.id, p.after.id); write(folder, data); changed(); return { files: p.files };
      } catch (e) { return { files: [], why: e.message }; }
    }),
    list(folder, { chatId = null } = {}) {
      const why = refused(folder), data = read(folder);
      return { folder: resolve(folder), why, points: data.points.filter(p => (p.files?.length || p.kind === 'undo') && (!chatId || p.chatId === chatId)).reverse().map(({ tree, after, files, left, ...p }) => ({ ...p, files: (files ?? []).slice(0, 400), fileCount: files?.length ?? 0, left: left ?? [] })) };
    },
    /** One file of a point, as a diff a person reads. */
    diff: (folder, id, file) => inLine(folder, async () => {
      const { p } = point(folder, id); if (!p.files?.some(f => f.path === file)) throw fail('This file did not change there.', 404);
      return { diff: (await git(['diff', '--no-renames', '--no-color', '--no-ext-diff', '--no-textconv', p.id, p.after.id, '--', `:(literal)${file}`], { dir: store(folder), work: folder })).toString('utf8').slice(0, 400_000) };
    }),
    /** Takes back what one turn changed: all of it, or some files. Files that changed again since are named first, and only go with `anyway`. */
    undo: (folder, id, { files = null, anyway = false } = {}) => inLine(folder, async () => {
      const { data, p } = point(folder, id); if (!p.after) throw fail('This turn is still running.', 409);
      const wanted = p.files.map(f => f.path).filter(f => !files || files.includes(f)); if (!wanted.length) throw fail('Nothing to take back.');
      const { tree } = await picture(folder), since = (await compare(folder, p.after.id, tree)).map(f => f.path).filter(f => wanted.includes(f));
      if (since.length && !anyway) return { ask: since };
      const safety = { ...await keep(folder, tree, { kind: 'undo', title: `Before taking back "${p.title ?? 'a turn'}"`, chatId: p.chatId ?? null }), after: null }, done = await putBack(folder, p.id, wanted);
      const next = await picture(folder); safety.after = await keep(folder, next.tree, {}); safety.files = await compare(folder, safety.id, safety.after.id); p.undone = new Date(now()).toISOString();
      data.points.push(safety); write(folder, data); changed(); return { ...done, files: wanted.length, point: safety.id };
    }),
    forget: folder => { rmSync(store(folder), { recursive: true, force: true }); },
  };
}
