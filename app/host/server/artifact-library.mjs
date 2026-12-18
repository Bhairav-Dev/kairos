/**
 * The artifact library: pages, documents, tables and pictures the agent (or the person) keeps, across chats, with every version.
 *
 * <dir>/<id>/meta.json   { id, title, kind, chatId, createdAt, updatedAt, versions: [{ n, at, by, note, size, file }] }
 * <dir>/<id>/v<N>.<ext>  each version as it was saved; nothing is overwritten. "Go back to version 3" saves version 3 again as the newest.
 *
 * The dashboard is one artifact of its own (id `dashboard`, kind `dashboard`): cards the agent sets and updates by name (a number, a short
 * text, a table), each change a new version. The window shows it as cards; `kairos artifacts dashboard` prints it.
 *
 * Agent tools (ARTIFACT_TOOLS, served with the browser tools): artifact_save, artifact_list, artifact_read, dashboard_update.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const KINDS = { html: 'html', markdown: 'md', svg: 'svg', csv: 'csv', json: 'json', text: 'txt', code: 'txt', dashboard: 'json' };
const MAX = 2 * 1024 * 1024, KEEP = 200;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const cleanTitle = t => String(t ?? '').replace(/[\0-\x1f]/g, ' ').trim().slice(0, 120);
const validId = id => /^[a-z0-9][a-z0-9-]{0,63}$/.test(String(id ?? ''));

/** Guesses the kind from the text when it is not given. */
export function kindOf(content, hint) {
  if (hint && KINDS[hint]) return hint;
  const t = String(content ?? '').trimStart();
  if (/^<svg[\s>]/i.test(t)) return 'svg';
  if (/^(<!doctype html|<html[\s>]|<body[\s>]|<div[\s>]|<style[\s>])/i.test(t)) return 'html';
  if (/^[[{]/.test(t)) { try { JSON.parse(t); return 'json'; } catch { /* not JSON */ } }
  const lines = t.split('\n').slice(0, 5);
  if (lines.length >= 2 && lines.every(l => l.split(',').length === lines[0].split(',').length && l.includes(','))) return 'csv';
  return 'markdown';
}

export function createArtifactLibrary({ dir, now = () => new Date(), changed = () => {} }) {
  mkdirSync(dir, { recursive: true });
  const folder = id => join(dir, id);
  const metaFile = id => join(folder(id), 'meta.json');
  const readMeta = id => { try { return JSON.parse(readFileSync(metaFile(id), 'utf8')); } catch { return null; } };
  const writeMeta = meta => { const f = metaFile(meta.id), tmp = `${f}.tmp`; writeFileSync(tmp, JSON.stringify(meta, null, 2)); renameSync(tmp, f); };
  const view = m => ({ id: m.id, title: m.title, kind: m.kind, chatId: m.chatId ?? null, createdAt: m.createdAt, updatedAt: m.updatedAt, version: m.versions.at(-1)?.n ?? 0, versions: m.versions.length, by: m.versions.at(-1)?.by ?? null, note: m.versions.at(-1)?.note ?? '' });

  function list({ query = '' } = {}) {
    const q = String(query).toLowerCase();
    const all = existsSync(dir) ? readdirSync(dir).filter(validId).map(readMeta).filter(Boolean) : [];
    return all.filter(m => !q || m.title.toLowerCase().includes(q) || m.id.includes(q)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(view);
  }

  function get(id) { const m = validId(id) ? readMeta(id) : null; if (!m) throw fail('There is no such artifact.', 404); return m; }

  function read(id, n = null) {
    const m = get(id);
    const v = n === null || n === undefined ? m.versions.at(-1) : m.versions.find(x => x.n === Number(n));
    if (!v) throw fail(`${m.title} has no version ${n}.`, 404);
    return { ...view(m), shown: v.n, at: v.at, content: readFileSync(join(folder(id), v.file), 'utf8'), history: m.versions.map(x => ({ n: x.n, at: x.at, by: x.by, note: x.note, size: x.size })) };
  }

  /** Saves a new artifact, or a new version of one (`id`). */
  function save({ id = null, title, kind = null, content, by = 'agent', chatId = null, note = '' }) {
    const text = String(content ?? '');
    if (!text.trim()) throw fail('There is nothing to save.');
    if (Buffer.byteLength(text) > MAX) throw fail('That is more than 2 MB: save it as a file in the folder instead.');
    let m = id ? (validId(id) ? readMeta(id) : null) : null;
    if (id && !m && id !== 'dashboard') throw fail(`There is no artifact ${id}. Leave the id out to make a new one.`, 404);
    if (!m) {
      const name = cleanTitle(title);
      if (!name) throw fail('Give it a title.');
      const newId = id === 'dashboard' ? 'dashboard' : `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'artifact'}-${randomBytes(3).toString('hex')}`;
      m = { id: newId, title: name, kind: kindOf(text, kind), chatId, createdAt: now().toISOString(), updatedAt: now().toISOString(), versions: [] };
      mkdirSync(folder(newId), { recursive: true });
    } else if (title && cleanTitle(title)) m.title = cleanTitle(title);
    const n = (m.versions.at(-1)?.n ?? 0) + 1, file = `v${n}.${KINDS[m.kind] ?? 'txt'}`;
    writeFileSync(join(folder(m.id), file), text);
    m.versions.push({ n, at: now().toISOString(), by: by === 'person' ? 'person' : 'agent', note: String(note ?? '').slice(0, 300), size: Buffer.byteLength(text), file });
    // Old versions beyond KEEP go (the first one stays, so where it began is never lost).
    while (m.versions.length > KEEP) { const [old] = m.versions.splice(1, 1); rmSync(join(folder(m.id), old.file), { force: true }); }
    m.updatedAt = now().toISOString();
    if (chatId && !m.chatId) m.chatId = chatId;
    writeMeta(m);
    changed({ id: m.id, version: n });
    return view(m);
  }

  /** "Go back": the old version is saved again as the newest, so nothing is lost. */
  function restore(id, n) { const v = read(id, n); return save({ id, content: v.content, by: 'person', note: `Back to version ${v.shown}` }); }
  function rename(id, title) { const m = get(id), t = cleanTitle(title); if (!t) throw fail('Give it a title.'); m.title = t; m.updatedAt = now().toISOString(); writeMeta(m); changed({ id }); return view(m); }
  function remove(id) { get(id); rmSync(folder(id), { recursive: true, force: true }); changed({ id, removed: true }); return { removed: id }; }

  /* -------------------------------------------------------------- dashboard */

  function dashboard() {
    const m = validId('dashboard') ? readMeta('dashboard') : null;
    if (!m) return { id: 'dashboard', title: 'Dashboard', cards: [], version: 0, updatedAt: null };
    const r = read('dashboard');
    let cards = [];
    try { cards = JSON.parse(r.content).cards ?? []; } catch { /* a broken version shows empty */ }
    return { id: 'dashboard', title: m.title, cards, version: r.shown, updatedAt: m.updatedAt, history: r.history };
  }

  /** Sets one card (by its name), or removes it. */
  function setCard({ card, title, value, label, text, table, remove: drop = false, by = 'agent', chatId = null }) {
    const key = String(card ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    if (!key) throw fail('Name the card (for example "orders-today").');
    const now_ = now().toISOString();
    const cards = dashboard().cards.filter(c => c.id !== key || !drop);
    if (!drop) {
      const was = cards.find(c => c.id === key);
      const next = { ...(was ?? { id: key }), updatedAt: now_ };
      if (title !== undefined) next.title = cleanTitle(title);
      if (value !== undefined) next.value = String(value).slice(0, 40);
      if (label !== undefined) next.label = String(label).slice(0, 120);
      if (text !== undefined) next.text = String(text).slice(0, 4000);
      if (table !== undefined) {
        const cols = Array.isArray(table?.columns) ? table.columns.map(c => String(c).slice(0, 60)).slice(0, 12) : [];
        const rows = Array.isArray(table?.rows) ? table.rows.slice(0, 100).map(r => (Array.isArray(r) ? r : []).slice(0, 12).map(x => String(x ?? '').slice(0, 200))) : [];
        if (!cols.length) throw fail('A table needs columns.');
        next.table = { columns: cols, rows };
      }
      if (!next.title) next.title = key.replace(/-/g, ' ');
      if (was) Object.assign(was, next); else cards.push(next);
    }
    const saved = save({ id: 'dashboard', title: 'Dashboard', kind: 'dashboard', content: JSON.stringify({ cards }, null, 1), by, chatId, note: drop ? `Removed ${key}` : `Set ${key}` });
    return { ...saved, cards: cards.length };
  }

  return { list, get, read, save, restore, rename, remove, dashboard, setCard, dir };
}

/* ------------------------------------------------------------- agent tools */

export const ARTIFACT_TOOLS = [
  {
    name: 'artifact_save',
    description: 'Keep a page, document, table or picture in the person\'s artifact library (across chats, every version kept; they open it in the side panel\'s Artifacts tab). Give `id` to save a new version of one that exists (artifact_list shows ids); leave it out to make a new one. Kinds: html (a whole page), markdown, svg, csv, json, text.',
    parameters: { type: 'object', properties: {
      title: { type: 'string', description: 'A short title, as the person would call it.' },
      content: { type: 'string', description: 'The whole content (not a part): an HTML page, Markdown, SVG, CSV, JSON or text. At most 2 MB.' },
      kind: { type: 'string', enum: ['html', 'markdown', 'svg', 'csv', 'json', 'text'], description: 'Optional: guessed from the content when left out.' },
      id: { type: 'string', description: 'Optional: the id of an artifact to save a new version of.' },
      note: { type: 'string', description: 'Optional: what changed in this version, in a few words.' },
    }, required: ['title', 'content'] },
  },
  { name: 'artifact_list', description: 'List the artifacts in the person\'s library (id, title, kind, versions), newest first.', parameters: { type: 'object', properties: { query: { type: 'string', description: 'Optional: words in the title.' } } } },
  { name: 'artifact_read', description: 'Read an artifact from the library: its newest version, or `version` N.', parameters: { type: 'object', properties: { id: { type: 'string' }, version: { type: 'number' } }, required: ['id'] } },
  {
    name: 'dashboard_update',
    description: 'Set or remove one card on the person\'s dashboard (a page of cards they keep open in the side panel). A card has a name and any of: a big value with a label (a number to watch), a short text (Markdown), a small table. Setting a card that exists changes only what you give.',
    parameters: { type: 'object', properties: {
      card: { type: 'string', description: 'The card\'s name, for example "orders-today". The same name updates the same card.' },
      title: { type: 'string' }, value: { type: 'string', description: 'A short value shown large, for example "12" or "$340".' }, label: { type: 'string', description: 'What the value is, for example "orders since midnight".' },
      text: { type: 'string', description: 'A short Markdown text.' },
      table: { type: 'object', properties: { columns: { type: 'array', items: { type: 'string' } }, rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } } } },
      remove: { type: 'boolean', description: 'true removes the card.' },
    }, required: ['card'] },
  },
];
export const ARTIFACT_TOOL_NAMES = ARTIFACT_TOOLS.map(t => t.name);

/** Runs one of the agent's artifact tools. Plan (read-only) mode may list and read, not save. */
export function runArtifactTool(library, name, args = {}, { mode = 'manual', chatId = null } = {}) {
  const writes = name === 'artifact_save' || name === 'dashboard_update';
  if (writes && mode === 'plan') return 'This chat is in read-only (plan) mode, so nothing is saved to the library. Say what you would save instead.';
  if (name === 'artifact_list') {
    const items = library.list({ query: args.query ?? '' });
    return items.length ? items.map(a => `- ${a.id}: ${a.title} (${a.kind}, version ${a.version}, ${a.updatedAt.slice(0, 16).replace('T', ' ')})`).join('\n') : 'The library is empty.';
  }
  if (name === 'artifact_read') {
    const r = library.read(String(args.id ?? ''), args.version ?? null);
    return `${r.title} (${r.kind}), version ${r.shown} of ${r.version}:\n\n${r.content.length > 60_000 ? `${r.content.slice(0, 60_000)}\n[cut at 60,000 characters]` : r.content}`;
  }
  if (name === 'artifact_save') {
    const a = library.save({ id: args.id || null, title: args.title, kind: args.kind ?? null, content: args.content, note: args.note ?? '', by: 'agent', chatId });
    return `Saved "${a.title}" as version ${a.version} (id ${a.id}). The person sees it in the side panel's Artifacts tab.`;
  }
  if (name === 'dashboard_update') {
    const r = library.setCard({ ...args, by: 'agent', chatId });
    return args.remove ? `Removed the card "${args.card}" from the dashboard.` : `The dashboard's "${args.card}" card is set (${r.cards} card${r.cards === 1 ? '' : 's'}, version ${r.version}).`;
  }
  throw new Error(`Unknown artifact tool ${name}.`);
}
