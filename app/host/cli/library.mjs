/** `kairos library`: the model folders, the models in them, and Hugging Face. The window shows the same under Models > Library. */
import { isAbsolute, resolve } from 'node:path';
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';

export const LIBRARY_HELP = p => `${p.bold('kairos library')}  your model folders and Hugging Face

  kairos library                     every model in your folders
  kairos library folders             the folders; add FOLDER · main FOLDER · drop FOLDER (nothing in it is touched)
  kairos library rename MODEL "NEW NAME"
  kairos library move MODEL FOLDER   to another of your folders; a copy to another drive is compared before the original goes
  kairos library setup MODEL [--name NAME]   make it ready to load in Kairos: checked by the engine, asks first if it fetches anything
  kairos library rm MODEL            delete its files: says what and how much, then asks  (--forever skips the Recycle Bin)
  kairos library search WORDS        look on Hugging Face  (--sort downloads|likes|new|trending  --engine only types Kairos runs)
  kairos library show OWNER/NAME     the versions in a repository, with sizes
  kairos library get OWNER/NAME N    download version N into the main folder (--to FOLDER); asks first

MODEL is its number in the list or a part of its name. Downloads: kairos downloads`;

const size = n => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(n / 1e6))} MB`);
const KIND = { image: 'image or video', part: 'part of an image model', lora: 'LoRA', search: 'search (embedding)', reader: 'picture reader', other: 'unknown' };
const FIT = { fits: 'fits', tight: 'tight', 'too-big': 'too big' };
const short = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));

/** The rows a person sees and numbers: not Kairos's own cuts, nor a reader that belongs to a model. */
export const shown = view => view.items.filter(i => i.kind !== 'prepared' && !(i.kind === 'reader' && !i.alone));
export function findModel(view, word) {
  const rows = shown(view), n = /^#?(\d+)$/.exec(word ?? '');
  if (!word) throw new KairosError('Which model? Its number in the list, or a part of its name.');
  if (n && rows[n[1] - 1]) return rows[n[1] - 1];
  const hits = rows.filter(i => i.name.toLowerCase().includes(word.toLowerCase()));
  if (hits.length === 1 || hits.find(i => i.name.toLowerCase() === word.toLowerCase())) return hits.find(i => i.name.toLowerCase() === word.toLowerCase()) ?? hits[0];
  throw new KairosError(hits.length ? `${hits.length} models match "${word}": ${hits.slice(0, 5).map(i => i.name).join(', ')}` : `No model matches "${word}".`);
}

export function drawLibrary(view, p, width = 100) {
  const cut = (t, n) => { const s = clean(t); return s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s; }, lines = [], rows = shown(view);
  if (!view.folders.some(f => !f.own)) lines.push('No folders yet. kairos library folders add D:\\Models watches one.');
  for (const f of view.folders) {
    const here = rows.filter(i => i.root === f.path);
    lines.push(`${p.bold(clean(f.path))}${f.main ? p.gold('  main') : ''}${p.dim(f.away ? `  away: ${f.away === 'missing' ? 'the folder is gone' : 'the drive does not answer'}` : `  ${size(f.bytes)} in models · ${f.free === null ? '?' : size(f.free)} free${f.own ? ' · Kairos\'s own' : ''}`)}`);
    for (const i of here) {
      const what = i.problem ? p.orange(cut(i.problem, 34)) : i.usedBy ? p.green('in use') : i.kind !== 'chat' ? p.dim(KIND[i.kind] ?? i.kind) : i.engine ? 'engine runs this type' : p.dim('needs another engine');
      lines.push(`${p.dim(String(rows.indexOf(i) + 1).padStart(4))}  ${cut(i.name, width - 46).padEnd(Math.max(10, Math.min(58, width - 46)))} ${size(i.bytes).padStart(8)}  ${what}${i.readers ? p.dim(' · reads pictures') : ''}`);
    }
    for (const l of view.leftovers.filter(x => x.root === f.path)) lines.push(`      ${p.orange(`unfinished download ${size(l.bytes)}`)} ${p.dim(cut(l.name, width - 40))}`);
    for (const s of f.skipped) lines.push(p.dim(`      left out: ${clean(s.path)} (${s.why})`));
    if (!here.length && !f.away) lines.push(p.dim('      no models'));
  }
  if (view.job) lines.push(view.job.state === 'running' ? `${p.gold('moving')} ${clean(view.job.name)}${view.job.total ? ` ${Math.floor((100 * view.job.done) / view.job.total)}%` : ''}` : view.job.state === 'failed' ? p.red(`The last move did not work: ${clean(view.job.error ?? '')}`) : '');
  return lines.filter(Boolean).join('\n');
}

export async function libraryCommand(argv, { api, p, folder, ask, interactive, print = t => console.log(t), width = 100, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  const rest = [...argv], flags = {}, words = [];
  while (rest.length) {
    const a = rest.shift(), value = () => { if (!rest.length) throw new KairosError(`${a} needs a value.`); return rest.shift(); };
    if (a === '-h' || a === '--help') flags.help = true; else if (a === '--sort') flags.sort = value(); else if (a === '--engine') flags.engine = true; else if (a === '--to') flags.to = value(); else if (a === '--forever') flags.forever = true; else if (a === '--name') flags.name = value();
    else if (a.startsWith('--')) throw new KairosError(`Unknown option ${a}. kairos library --help lists them.`); else words.push(a);
  }
  const verb = words.shift() ?? 'list', full = path => { if (!path) throw new KairosError('Which folder?'); return isAbsolute(path) ? path : resolve(folder, path); };
  const view = () => api.get('/api/library?fresh=1'), list = async () => { print(drawLibrary(await view(), p, width)); return 0; };
  // a yes is always typed by a person: nothing is deleted or downloaded from a pipe
  const sure = async question => { if (!interactive) { print(p.dim('Nothing was done: this needs a yes in a terminal.')); return false; } return /^(y|yes)$/i.test((await ask(`${question} ${p.dim('[y/N]')} `)).trim()); };
  if (flags.help || verb === 'help') { print(LIBRARY_HELP(p)); return 0; }
  if (verb === 'list' || verb === 'ls') return list();
  if (verb === 'folders') {
    const [what, path] = words;
    if (what === 'add') await api.post('/api/library/folders', { path: full(path) }); else if (what === 'main') await api.put('/api/library/folders', { path: full(path) }); else if (what === 'drop' || what === 'rm') await api.remove(`/api/library/folders?path=${encodeURIComponent(full(path))}`);
    else if (what) throw new KairosError('kairos library folders add|main|drop FOLDER');
    for (const f of (await view()).folders) print(`${f.main ? p.gold('main') : '    '}  ${clean(f.path)}  ${p.dim(`${f.count} models · ${size(f.bytes)} · ${f.free === null ? '?' : size(f.free)} free${f.own ? ' · Kairos\'s own' : ''}${f.away ? ' · away' : ''}`)}`);
    return 0;
  }
  if (verb === 'rename') { const m = findModel(await view(), words[0]); if (!words[1]) throw new KairosError('kairos library rename MODEL "NEW NAME"'); await api.patch(`/api/library/models/${m.id}`, { name: words.slice(1).join(' ') }); return list(); }
  if (verb === 'move') {
    const m = findModel(await view(), words[0]); await api.post(`/api/library/models/${m.id}/move`, { folder: full(words[1]) });
    for (;;) { const v = await view(); if (v.job?.state !== 'running') { print(drawLibrary(v, p, width)); return v.job?.state === 'failed' ? 1 : 0; } if (interactive) process.stdout.write(`\r${p.dim(`moving ${m.name}… ${v.job.total ? Math.floor((100 * v.job.done) / v.job.total) : 0}%`)}  `); await wait(800); }
  }
  if (verb === 'setup') {
    const m = findModel(await view(), words[0]);
    let r = await api.post(`/api/library/models/${m.id}/setup`, { name: flags.name ?? null });
    if (r.confirm) {
      const c = r.confirm;
      print(`${p.bold(clean(c.title))}${c.custom ? p.dim(`  (your own build, named "${clean(c.label ?? '')}")`) : ''}`);
      if (c.modelGb > 0) print(`  ${c.atMost ? 'may fetch up to' : 'fetches'} ${c.modelGb.toFixed(1)} GB of the model${c.atMost ? ' (only what is missing; the engine could not tell that every file is here)' : ''}`);
      if (c.drafterGb > 0) print(`  fetches the drafter: ${c.drafterGb.toFixed(1)} GB`);
      print(p.dim(`  prepares about ${c.diskNeededGb} GB in ${clean(c.folder ?? '?')} (${c.diskFreeGb ?? '?'} GB free)${c.takes ? ` · ${clean(c.takes)}` : ''}`));
      if (!await sure(`Set it up and download ${c.gb.toFixed(1)} GB?`)) { print('Nothing was set up.'); return 0; }
      r = await api.post(`/api/library/models/${m.id}/setup`, { name: flags.name ?? null, confirm: true });
    }
    if (!r.started) { print(p.orange(clean(r.message ?? 'It could not be set up.'))); return 1; }
    print(`${p.green('✓')} setting up ${clean(r.label ?? r.title ?? m.name)} · follow it with ${p.bold('kairos status')} or on the Models page; load it there when it is ready`);
    return 0;
  }
  if (verb === 'rm' || verb === 'delete') {
    const v = await view(), left = v.leftovers.find(l => l.name.toLowerCase().includes((words[0] ?? '\0').toLowerCase())); let m;
    try { m = findModel(v, words[0]); } catch (e) { if (!left) throw e; m = left; }
    const plan = await api.get(`/api/library/models/${m.id}/delete`), forever = flags.forever || !plan.recycle;
    print(`${p.bold(clean(plan.name))}`); for (const f of plan.files) print(`  ${size(f.bytes).padStart(8)}  ${clean(f.path)}`);
    for (const k of plan.kept) print(p.dim(`  stays: ${clean(k)} (another model uses it)`));
    if (plan.back < plan.bytes) print(p.orange(`  Only ${size(plan.back)} come back: some of these files also exist under another name.`));
    if (!await sure(forever ? p.red(`Delete ${size(plan.bytes)} for good? ${plan.recycle ? '' : 'It is too big for the Recycle Bin. '}This cannot be undone.`) : `Move ${size(plan.bytes)} to the Recycle Bin? The space is free when you empty it.`)) return 0;
    await api.post('/api/library/delete', { token: plan.token, forever }); print(`${p.green('✓')} ${forever ? 'deleted' : 'in the Recycle Bin'}`); return 0;
  }
  if (verb === 'search') {
    const { models } = await api.get(`/api/library/search?q=${encodeURIComponent(words.join(' '))}${flags.sort ? `&sort=${encodeURIComponent(flags.sort)}` : ''}${flags.engine ? '&engine=1' : ''}`);
    for (const m of models) print(`${p.bold(clean(m.repo))}\n    ${p.dim([m.engine ? 'engine runs this type' : m.type ? `${m.type}: needs another engine` : 'type unknown', m.parameters > 5e8 ? `${(m.parameters / 1e9).toFixed(0)}B` : '', m.pictures ? 'pictures' : '', m.context ? `${Math.round(m.context / 1024)}K context` : '', m.license ?? 'no licence named', `${short(m.downloads)} downloads`, `${short(m.likes)} likes`, m.updated?.slice(0, 10), m.gated ? 'terms to accept' : ''].filter(Boolean).join(' · '))}`);
    print(models.length ? p.dim('kairos library show OWNER/NAME lists the versions') : 'Nothing found.'); return 0;
  }
  if (verb === 'show' || verb === 'get') {
    if (!words[0]) throw new KairosError(`kairos library ${verb} OWNER/NAME${verb === 'get' ? ' N' : ''}`);
    const r = await api.get(`/api/library/versions?repo=${encodeURIComponent(words[0])}`);
    if (verb === 'show') {
      print(`${p.bold(clean(r.repo))}  ${p.dim(`${r.engine ? 'engine runs this type' : `${r.type ?? 'type unknown'}: needs another engine`} · ${r.license ?? 'no licence named'} · ${r.page}`)}`);
      r.versions.forEach((v, i) => print(`${p.gold(String(i + 1).padStart(4))}  ${size(v.bytes).padStart(8)}  ${p[v.fit === 'fits' ? 'green' : v.fit === 'tight' ? 'orange' : 'red'](FIT[v.fit].padEnd(7))}  ${clean(v.name)}${v.reader ? p.dim('  (picture reader)') : v.helper ? p.dim('  (helper file)') : ''}${v.whole ? '' : p.orange('  parts missing here')}`)); return 0;
    }
    const chosen = words.slice(1).map(n => r.versions[Number(n) - 1]).filter(Boolean); if (!chosen.length) throw new KairosError(`Which version? kairos library show ${r.repo} numbers them.`);
    const body = { repo: r.repo, versions: chosen.map(v => v.id), ...(flags.to ? { folder: full(flags.to) } : {}) }, { confirm } = await api.post('/api/library/download', body);
    if (!await sure(`Download ${size(confirm.bytes)} to ${clean(confirm.folder)}? ${size(confirm.left)} stay free.`)) return 0;
    await api.post('/api/library/download', { ...body, confirm: true }); print(`${p.green('✓')} downloading. kairos downloads shows how far it is.`); return 0;
  }
  throw new KairosError(`There is no "kairos library ${verb}". kairos library --help lists them.`);
}
