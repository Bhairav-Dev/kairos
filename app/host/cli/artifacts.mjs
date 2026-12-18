/** `kairos artifacts`: the artifact library and the dashboard (server/artifact-library.mjs), in the terminal. */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';

export const ARTIFACTS_HELP = p => `${p.bold('kairos artifacts')} [WORDS]                 the library, newest first
  kairos artifacts show ID [N]               an artifact (version N), as text
  kairos artifacts versions ID               its versions · kairos artifacts restore ID N   make version N the newest
  kairos artifacts save FILE [--title T] [--id ID]   keep a file (a new artifact, or a new version of ID)
  kairos artifacts export ID FILE [N]        write it to a file · kairos artifacts rm ID   delete it and its versions
  kairos artifacts dashboard                 the dashboard's cards
  kairos artifacts card NAME [--value V] [--label L] [--text T] [--remove]   set or remove a card`;

const ago = at => { const m = Math.max(0, (Date.now() - Date.parse(at)) / 60_000); return m < 1 ? 'now' : m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
const KIND_OF = { '.html': 'html', '.htm': 'html', '.md': 'markdown', '.svg': 'svg', '.csv': 'csv', '.json': 'json', '.txt': 'text' };

function flags(argv, names) {
  const out = { rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (names.includes(a)) { const k = a.slice(2); out[k] = names.includes(`${a}`) && ['--remove'].includes(a) ? true : argv[++i]; }
    else out.rest.push(a);
  }
  return out;
}

export function printCards(dashboard, { p, print }) {
  if (!dashboard.cards.length) { print(p.dim('The dashboard is empty.')); return; }
  for (const c of dashboard.cards) {
    print(`${p.bold(clean(c.title))}${p.dim(`  ${ago(c.updatedAt)}`)}`);
    if (c.value) print(`  ${p.gold(clean(c.value))}${c.label ? `  ${clean(c.label)}` : ''}`);
    if (c.text) for (const l of clean(c.text).split('\n').slice(0, 12)) print(`  ${l}`);
    if (c.table) {
      const widths = c.table.columns.map((h, i) => Math.min(24, Math.max(h.length, ...c.table.rows.map(r => String(r[i] ?? '').length))));
      const line = cells => `  ${cells.map((x, i) => clean(String(x ?? '')).slice(0, widths[i]).padEnd(widths[i])).join('  ')}`;
      print(p.dim(line(c.table.columns)));
      for (const r of c.table.rows.slice(0, 20)) print(line(r));
    }
  }
}

export async function artifactsCommand(argv, { api, p, print = t => console.log(t), ask = async () => '', write = (f, t) => writeFileSync(f, t), read = f => readFileSync(f, 'utf8') }) {
  if (argv.includes('--help') || argv.includes('-h')) { print(ARTIFACTS_HELP(p)); return 0; }
  const verbs = ['show', 'versions', 'restore', 'save', 'export', 'rm', 'dashboard', 'card', 'list'];
  const [verb, ...rest] = verbs.includes(argv[0]) ? argv : ['list', ...argv];
  const base = '/api/artifact-library';
  if (verb === 'list') {
    const r = await api.get(`${base}?q=${encodeURIComponent(rest.join(' '))}`);
    const items = r.items.filter(i => i.id !== 'dashboard');
    if (r.dashboard.cards.length) print(`${p.gold('dashboard'.padEnd(28))} ${p.dim(`${r.dashboard.cards.length} cards · version ${r.dashboard.version}`)}`);
    for (const i of items) print(`${p.gold(i.id.padEnd(28))} ${clean(i.title)}${p.dim(`  ${i.kind} · v${i.version} · ${ago(i.updatedAt)}${i.note ? ` · ${clean(i.note)}` : ''}`)}`);
    if (!items.length && !r.dashboard.cards.length) print('The library is empty. Ask Kairos to save something to it, or kairos artifacts save FILE.');
    return 0;
  }
  const [id, n] = rest;
  if (['show', 'versions', 'restore', 'export', 'rm'].includes(verb) && !id) throw new KairosError(`kairos artifacts ${verb} ID`);
  if (verb === 'show') { const a = await api.get(`${base}/${encodeURIComponent(id)}${n ? `?v=${Number(n)}` : ''}`); print(p.dim(`${a.title} · ${a.kind} · version ${a.shown} of ${a.version}`)); print(a.content); return 0; }
  if (verb === 'versions') { const a = await api.get(`${base}/${encodeURIComponent(id)}`); for (const v of a.history.slice().reverse()) print(`${p.gold(`v${v.n}`.padEnd(5))} ${p.dim(`${v.at.slice(0, 16).replace('T', ' ')} · ${v.by} · ${v.size} bytes`)}${v.note ? `  ${clean(v.note)}` : ''}`); return 0; }
  if (verb === 'restore') { if (!n) throw new KairosError('kairos artifacts restore ID N'); const a = await api.post(`${base}/${encodeURIComponent(id)}/restore`, { version: Number(n) }); print(`${p.green('✓')} version ${n} is now version ${a.version} of ${clean(a.title)}`); return 0; }
  if (verb === 'export') { const [, file, v] = rest; if (!file) throw new KairosError('kairos artifacts export ID FILE [N]'); const a = await api.get(`${base}/${encodeURIComponent(id)}${v ? `?v=${Number(v)}` : ''}`); write(file, a.content); print(`${p.green('✓')} ${file} (version ${a.shown})`); return 0; }
  if (verb === 'rm') {
    if (!/^(y|yes)$/i.test((await ask(`Delete ${id} and all its versions? This cannot be undone. [y/N] `)).trim())) { print('Nothing was deleted.'); return 0; }
    await api.remove(`${base}/${encodeURIComponent(id)}`); print(`${p.green('✓')} deleted`); return 0;
  }
  if (verb === 'save') {
    const f = flags(rest, ['--title', '--id']);
    const file = f.rest[0];
    if (!file) throw new KairosError('kairos artifacts save FILE [--title T] [--id ID]');
    const a = await api.post(base, { title: f.title ?? basename(file, extname(file)), content: read(file), kind: KIND_OF[extname(file).toLowerCase()] ?? null, id: f.id ?? null });
    print(`${p.green('✓')} ${clean(a.title)} · version ${a.version} · ${p.gold(a.id)}`);
    return 0;
  }
  if (verb === 'dashboard') { printCards(await api.get(`${base}/dashboard`), { p, print }); return 0; }
  if (verb === 'card') {
    const f = flags(rest, ['--value', '--label', '--text', '--title', '--remove']);
    if (!f.rest[0]) throw new KairosError('kairos artifacts card NAME [--value V] [--label L] [--text T] [--remove]');
    await api.post(`${base}/dashboard/card`, { card: f.rest[0], ...(f.value !== undefined ? { value: f.value } : {}), ...(f.label !== undefined ? { label: f.label } : {}), ...(f.text !== undefined ? { text: f.text } : {}), ...(f.title !== undefined ? { title: f.title } : {}), ...(f.remove ? { remove: true } : {}) });
    printCards(await api.get(`${base}/dashboard`), { p, print });
    return 0;
  }
  throw new KairosError(`There is no kairos artifacts ${verb}.`);
}
