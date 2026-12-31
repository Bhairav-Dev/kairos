/**
 * The pages of Kairos's memory (docs/MEMORY.md, step 2): Markdown printed by code from the fact list, readable in Obsidian or Vim.
 *
 * - You.md, Open threads.md, Diary.md, and one page for each person, product, shop… in a folder of its kind.
 * - A line with its mark (^f12) belongs to a fact. A line the person edits is their word and wins; a line they delete is forgotten (it can
 *   be undone); a line they add under "Now" is remembered. What stands under "My notes" is theirs: it is never changed and never read.
 * - A page that looks broken (its title gone, or most of its lines at once) is printed again instead of being believed.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { localDay } from './learn.mjs';

const FOLDER = { person: 'People', project: 'Projects', product: 'Products', shop: 'Shops', supplier: 'Suppliers', tool: 'Tools', place: 'Places', other: 'Other' };
const NOTES = '## My notes', HINT = '<!-- Kairos prints this page from what you said. Edit a line and your words count; delete a line and it is forgotten; add a line under "Now" and it is remembered. "My notes" is yours alone. -->';
export const YOU_CHARS = 2000;   // about 500 tokens: every new chat reads it

/** A name that is safe as a file name on Windows. */
export function fileName(subject) {
  const s = String(subject ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80) || 'Untitled';
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s}_` : s;
}
const line = f => `- ${f.text.replace(/\s*\^f\d+\s*$/, '')}${f.due && f.state === 'current' ? ` (due ${f.due})` : ''}${f.unsure ? ' (please check)' : ''}${f.at ? ` · ${localDay(f.at)}` : ''} ^f${f.id}`;
const READ = /^- (.*?)(?: \(due (\d{4}-\d{2}-\d{2})\))?(?: \(please check\))?(?: · \d{4}-\d{2}-\d{2})? \^f(\d+)\s*$/;

/** What the person is like, for the first message of a chat: pinned things and preferences first, then what is about them, then the rest by how often it comes up. */
export function youText(facts, { chars = YOU_CHARS } = {}) {
  const cur = facts.filter(f => f.state === 'current' && f.kind !== 'todo'), count = new Map();
  for (const f of facts) count.set(f.skey, (count.get(f.skey) ?? 0) + 1);
  const rank = f => (f.pinned ? 1000 : 0) + (f.kind === 'preference' ? 500 : 0) + (f.skey === 'you' ? 300 : 0) + (f.type === 'shop' ? 60 : 0) + (f.kind === 'decision' ? 20 : 0) + Math.min(50, (count.get(f.skey) ?? 0) * 5);
  const out = []; let used = 0;
  for (const f of [...cur].sort((a, b) => rank(b) - rank(a) || String(b.at).localeCompare(String(a.at)))) {
    const l = `- ${f.text}`; if (used + l.length + 1 > chars) continue; out.push(l); used += l.length + 1;
  }
  return out.join('\n');
}

const section = (title, list) => (list.length ? `## ${title}\n\n${list.map(line).join('\n')}\n\n` : '');
/** Every page as { path (inside the folder) → text above "My notes" }. `titleOf(chat)` names a chat for the diary. */
export function printPages(facts, { titleOf = () => null } = {}) {
  const pages = new Map(), head = t => `# ${t}\n\n${HINT}\n\n`, old = f => f.state === 'past';
  const about = new Map(); for (const f of facts) { if (!about.has(f.skey)) about.set(f.skey, []); about.get(f.skey).push(f); }
  const mine = about.get('you') ?? [], prefs = facts.filter(f => f.kind === 'preference' && f.skey !== 'you' && !old(f));
  if (mine.length || prefs.length) pages.set('You.md', `${head('You')}${section('Now', mine.filter(f => !old(f)))}${section('How you want things done', prefs)}${section('Before', mine.filter(old))}`);
  const used = new Set(['you.md', 'open threads.md', 'diary.md']);
  for (const [key, list] of about) {
    if (key === 'you') continue;
    const type = list.find(f => f.type !== 'other')?.type ?? 'other', shown = list.filter(f => f.kind !== 'preference' || old(f)); if (!shown.length) continue;
    let path = join(FOLDER[type] ?? 'Other', `${fileName(list[0].subject)}.md`); for (let n = 2; used.has(path.toLowerCase()); n++) path = join(FOLDER[type] ?? 'Other', `${fileName(list[0].subject)} ${n}.md`);
    used.add(path.toLowerCase());
    pages.set(path, `${head(list[0].subject)}${section('Now', shown.filter(f => !old(f)))}${section('Before', shown.filter(old))}`);
  }
  const open = facts.filter(f => !old(f) && (f.kind === 'todo' || f.due)).sort((a, b) => String(a.due ?? '9999').localeCompare(String(b.due ?? '9999')));
  if (open.length) pages.set('Open threads.md', `# Open threads\n\n<!-- Kairos prints this list. The lines can be edited on the page of their subject, or with: kairos memory done N -->\n\n${open.map(f => `- [ ] ${f.due ? `**${f.due}** ` : ''}${f.subject === 'You' ? '' : `${f.subject}: `}${f.text} (${f.id})`).join('\n')}\n\n`);
  const days = new Map(); for (const f of facts) { if (!f.chat || f.by === 'you') continue; const d = localDay(f.at); if (!days.has(d)) days.set(d, new Map()); const m = days.get(d); if (!m.has(f.chat)) m.set(f.chat, []); m.get(f.chat).push(f); }
  if (days.size) pages.set('Diary.md', `# Diary\n\n<!-- Kairos prints this list: one line for each chat that held something to remember. -->\n\n${[...days].sort((a, b) => b[0].localeCompare(a[0])).map(([d, chats]) => `## ${d}\n\n${[...chats].map(([c, list]) => `- ${(titleOf(c) || 'A chat').replace(/\s+/g, ' ').slice(0, 70)}: ${list.map(f => f.text.replace(/\.$/, '')).join('; ')}.`).join('\n')}\n\n`).join('')}`);
  return pages;
}

const split = body => { const i = body.search(/^## My notes[ \t]*$/m); return i < 0 ? { top: body, notes: null } : { top: body.slice(0, i), notes: body.slice(i) }; };

/** The person's own edits to one page since it was last printed, as { fixes: [{id, text, due}], gone: [id], added: [text], broken }. */
export function readEdits(was, is) {
  const a = split(was).top, b = split(is).top, none = { fixes: [], gone: [], added: [], broken: false };
  if (a.replace(/\r/g, '').trim() === b.replace(/\r/g, '').trim()) return none;
  const rows = t => new Map(t.replace(/\r/g, '').split('\n').map(l => READ.exec(l)).filter(Boolean).map(m => [Number(m[3]), { text: m[1].trim(), due: m[2] ?? null }]));
  const old = rows(a), now = rows(b), gone = [...old.keys()].filter(id => !now.has(id));
  // A page whose title is gone, or most of its lines at once, was more likely damaged than edited: nothing is forgotten because of it.
  if (!/^# /m.test(b) || (gone.length > 2 && gone.length > old.size / 2)) return { ...none, broken: true };
  const fixes = [...now].filter(([id, r]) => old.has(id) && (old.get(id).text !== r.text || old.get(id).due !== r.due) && r.text).map(([id, r]) => ({ id, ...r }));
  const nowPart = /^## Now[ \t]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(b.replace(/\r/g, ''))?.[1] ?? '';
  const added = nowPart.split('\n').filter(l => /^- \S/.test(l) && !/\^f\d+\s*$/.test(l)).map(l => l.slice(2).trim().slice(0, 400));
  // A line rewritten without its mark: the missing one and the new one belong together, in order. Nothing the person typed is lost.
  while (gone.length && added.length) fixes.push({ id: gone.shift(), text: added.shift(), due: null });
  return { fixes, gone, added, broken: false };
}

/** Keeps the folder and the fact list in step: the person's edits are read first, then every page is printed again where it differs. */
export function createPages({ dir, facts, titleOf, log = () => {} }) {
  const read = p => { try { return readFileSync(join(dir, p), 'utf8'); } catch { return null; } };
  const write = (p, body) => { const f = join(dir, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(`${f}.tmp`, body); renameSync(`${f}.tmp`, f); };

  function takeEdits() {
    let n = 0;
    for (const p of facts.pagePaths()) {
      const was = facts.page(p), is = read(p); if (is === null || was === null || !/^(You\.md|.+[\\/].+)$/.test(p)) continue;
      const e = readEdits(was, is); if (e.broken) { const kept = p.replace(/\.md$/, ' (your edit).md'); write(kept, is); write(p, was); log(`memory: ${p} could not be read after an edit; it is printed again and your version is kept as ${kept}`); continue; }
      const subject = p === 'You.md' ? 'You' : /^# (.+)$/m.exec(was)?.[1], type = p === 'You.md' ? 'self' : Object.entries(FOLDER).find(([, d]) => d === p.split(/[\\/]/)[0])?.[0];
      for (const f of e.fixes) { const cur = facts.get(f.id); if (cur && (cur.text !== f.text || (cur.due ?? null) !== f.due)) { facts.fix(f.id, { text: f.text, due: f.due ?? '' }); n++; } }
      for (const id of e.gone) if (facts.get(id)) { facts.forget(id); n++; }
      for (const text of e.added) { facts.add({ kind: 'fact', type, subject, text, by: 'you' }); n++; }
    }
    return n;
  }

  /** Reads the edits, prints what changed. Returns { edits, written }. Nothing is created while there is nothing to know. */
  function sync() {
    const edits = takeEdits(), pages = printPages(facts.all(), { titleOf }); let written = 0;
    for (const p of facts.pagePaths()) if (!pages.has(p)) {
      const { notes } = split(read(p) ?? ''), own = notes?.slice(NOTES.length).trim();
      if (own) write(p, `# ${fileName(p.split(/[\\/]/).pop().replace(/\.md$/, ''))}\n\n${notes}`); else { try { unlinkSync(join(dir, p)); } catch { /* gone already */ } const d = dirname(join(dir, p)); if (d !== dir) try { if (!readdirSync(d).length) rmdirSync(d); } catch { /* not empty */ } }
      facts.savePage(p, null);
    }
    for (const [p, top] of pages) {
      const is = read(p), theirs = /^(Open threads|Diary)\.md$/.test(p) ? '' : split(is ?? '').notes ?? `${NOTES}\n\n`, body = `${top}${theirs}`;
      if (is?.replace(/\r/g, '') !== body.replace(/\r/g, '')) { write(p, body); written++; }
      if (facts.page(p) !== body) facts.savePage(p, body);
    }
    return { edits, written };
  }
  return { sync, takeEdits, dir, exists: () => existsSync(dir) };
}
