/**
 * What Kairos knows (docs/MEMORY.md, step 2): a list of facts, each with the person's own words that show it, the chat and the day.
 * The pages (pages.mjs) are printed from this list; the model never writes them.
 *
 * - A fact is current or past. A changed fact keeps its history: the old one is past and the new one names it (`replaces`).
 * - Every change is written down with how the rows were before, so it can be undone. Undo is refused when the same facts changed again since.
 * - Forgetting leaves only a fingerprint, so the same words are not learned again; its text stays in the undo list for a day, then it is erased.
 * - A deleted chat takes its facts with it, the undo list included, and what they had replaced is current again.
 */
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const KINDS = ['fact', 'decision', 'preference', 'todo', 'done'];
export const TYPES = ['person', 'project', 'product', 'shop', 'supplier', 'tool', 'place', 'self', 'other'];
const COLS = ['id', 'kind', 'type', 'subject', 'skey', 'text', 'quote', 'chat', 'msg', 'at', 'due', 'state', 'pinned', 'unsure', 'by', 'replaces', 'ended', 'mentioned'];
const DAY_MS = 86_400_000;

const plain = s => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** One key for the ways a subject is written: "The Juniper Hoodies" and "juniper hoodie" are the same, "me" and "the person" are you. */
export function subjectKey(subject) {
  const s = plain(subject).replace(/^(the|my|our|a|an) /, '');
  if (!s || /^(i|me|myself|you|user|the user|person|self|owner)$/.test(s)) return 'you';
  return s.split(' ').map(w => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)).join(' ');
}
const fingerprint = f => createHash('sha256').update(`${f.chat ?? ''}\0${plain(f.quote || f.text)}`).digest('hex');

export function createFacts({ file, now = () => new Date() }) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS facts (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, type TEXT, subject TEXT, skey TEXT, text TEXT, quote TEXT, chat TEXT, msg TEXT, at TEXT, due TEXT,
      state TEXT NOT NULL DEFAULT 'current', pinned INTEGER NOT NULL DEFAULT 0, unsure INTEGER NOT NULL DEFAULT 0, by TEXT, replaces INTEGER, ended TEXT, mentioned TEXT);
    CREATE INDEX IF NOT EXISTS facts_skey ON facts(skey); CREATE INDEX IF NOT EXISTS facts_chat ON facts(chat);
    CREATE TABLE IF NOT EXISTS changes (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, what TEXT, ids TEXT, before TEXT, undone INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS forgotten (mark TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS chats (chat TEXT PRIMARY KEY, rev INTEGER, read TEXT, day TEXT, skip INTEGER NOT NULL DEFAULT 0, tries INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS pages (path TEXT PRIMARY KEY, body TEXT);`);

  const get = id => db.prepare('SELECT * FROM facts WHERE id = ?').get(Number(id)) ?? null;
  const must = id => { const f = get(id); if (!f) throw Object.assign(new Error('That is not in memory any more.'), { status: 404 }); return f; };
  const put = row => db.prepare(`INSERT OR REPLACE INTO facts (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`).run(...COLS.map(c => row[c] ?? (c === 'pinned' || c === 'unsure' ? 0 : c === 'state' ? 'current' : null)));
  const set = (id, patch) => put({ ...must(id), ...patch });
  const insert = f => Number(db.prepare(`INSERT INTO facts (${COLS.slice(1).join(', ')}) VALUES (${COLS.slice(1).map(() => '?').join(', ')})`)
    .run(...COLS.slice(1).map(c => f[c] ?? (c === 'pinned' || c === 'unsure' ? 0 : c === 'state' ? 'current' : null))).lastInsertRowid);

  /** Runs `work` as one change: the rows named in `touched` are kept as they were; the ids `work` returns are the new ones. */
  function change(what, touched, work) {
    const before = touched.map(get).filter(Boolean);
    db.exec('BEGIN');
    try {
      const added = [work()].flat().filter(Number.isInteger), ids = [...new Set([...before.map(f => f.id), ...added])];
      const id = Number(db.prepare('INSERT INTO changes (at, what, ids, before) VALUES (?, ?, ?, ?)').run(now().toISOString(), what, JSON.stringify(ids), JSON.stringify(before)).lastInsertRowid);
      db.exec('COMMIT'); return { change: id, ids: added };
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  const clean = f => {
    const subject = String(f.subject ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'You', skey = subjectKey(subject);
    return { kind: KINDS.includes(f.kind) ? f.kind : 'fact', type: skey === 'you' ? 'self' : TYPES.includes(f.type) && f.type !== 'self' ? f.type : 'other', subject: skey === 'you' ? 'You' : subject, skey,
      text: String(f.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 400), quote: f.quote ? String(f.quote).slice(0, 600) : null, chat: f.chat ?? null, msg: f.msg ?? null, at: f.at ?? now().toISOString(),
      due: /^\d{4}-\d{2}-\d{2}$/.test(f.due ?? '') ? f.due : null, by: f.by ?? 'Kairos', pinned: f.pinned ? 1 : 0, state: f.kind === 'done' ? 'past' : 'current' };
  };
  const wasForgotten = f => Boolean(db.prepare('SELECT 1 x FROM forgotten WHERE mark = ?').get(fingerprint(f)));

  function add(f) {
    const row = clean(f); if (!row.text) throw Object.assign(new Error('Say what to remember.'), { status: 400 });
    if (row.by !== 'you' && wasForgotten(row)) return { change: null, ids: [] };
    return change('learned', [], () => insert(row));
  }
  /** A newer fact takes an older one's place. An older one arriving late goes straight to the past. `unsure`: it was not said that it changed. */
  function replace(oldId, f, { unsure = false } = {}) {
    const old = must(oldId), row = clean(f);
    if (wasForgotten(row)) return { change: null, ids: [] };
    if (String(row.at) < String(old.at) || (old.pinned && row.by !== 'you')) {
      const late = String(row.at) < String(old.at);
      return change(late ? 'learned about the past' : 'kept what you pinned', late ? [] : [old.id], () => { if (!late) set(old.id, { unsure: 1 }); return insert({ ...row, state: 'past', ended: old.at, unsure: late ? 0 : 1, replaces: late ? null : old.id }); });
    }
    return change(unsure ? 'changed, please check' : 'changed', [old.id], () => { set(old.id, { state: 'past', ended: row.at, unsure: 0 }); return insert({ ...row, type: row.type === 'other' ? old.type : row.type, replaces: old.id, unsure: unsure ? 1 : 0 }); });
  }
  const close = (id, at = now().toISOString()) => change('finished', [must(id).id], () => { set(id, { state: 'past', ended: at, unsure: 0 }); });

  const fix = (id, patch) => {
    const f = must(id), text = patch.text === undefined ? f.text : String(patch.text).replace(/\s+/g, ' ').trim().slice(0, 400);
    if (!text) throw Object.assign(new Error('Say what it should be.'), { status: 400 });
    const s = patch.subject === undefined ? {} : (({ subject, skey, type }) => ({ subject, skey, type: type === 'other' ? f.type : type }))(clean({ subject: patch.subject, type: patch.type }));
    const due = patch.due === undefined ? f.due : /^\d{4}-\d{2}-\d{2}$/.test(patch.due ?? '') ? patch.due : null;
    return change('corrected by you', [f.id], () => { set(f.id, { text, ...s, due, by: 'you', unsure: 0 }); });
  };
  const pin = (id, on = true) => change(on ? 'pinned' : 'unpinned', [must(id).id], () => { set(id, { pinned: on ? 1 : 0 }); });
  const forget = id => { const f = must(id); return change('forgotten', [f.id], () => { db.prepare('DELETE FROM facts WHERE id = ?').run(f.id); db.prepare('INSERT OR IGNORE INTO forgotten (mark) VALUES (?)').run(fingerprint(f)); }); };

  /** Two facts that disagree, asked once: the person says which one holds ("new", "old", or "both"). */
  function settle(id, keep) {
    const f = must(id), other = f.replaces ? get(f.replaces) : null;
    if (!other || !['new', 'old', 'both'].includes(keep)) throw Object.assign(new Error('There is nothing to choose here.'), { status: 409 });
    return change(keep === 'both' ? 'both are true, you said' : `you kept the ${keep === 'new' ? 'newer' : 'older'} one`, [f.id, other.id], () => {
      const newer = keep !== 'old', older = keep !== 'new';
      set(f.id, { state: newer ? 'current' : 'past', unsure: 0, ended: newer ? null : f.at, ...(keep === 'both' ? { replaces: null } : {}) });
      set(other.id, { state: older ? 'current' : 'past', unsure: 0, ended: older ? null : f.at });
    });
  }

  function undo(changeId) {
    const c = db.prepare('SELECT * FROM changes WHERE id = ?').get(Number(changeId));
    if (!c || c.undone) throw Object.assign(new Error('There is nothing to undo here.'), { status: 404 });
    const ids = JSON.parse(c.ids);
    const later = db.prepare('SELECT ids FROM changes WHERE id > ? AND undone = 0').all(c.id).some(x => JSON.parse(x.ids).some(i => ids.includes(i)));
    if (later) throw Object.assign(new Error('It changed again after that. Undo the later change first.'), { status: 409 });
    db.exec('BEGIN');
    try {
      const before = JSON.parse(c.before), old = new Set(before.map(f => f.id));
      for (const id of ids) if (!old.has(id)) { const f = get(id); if (f) db.prepare('INSERT OR IGNORE INTO forgotten (mark) VALUES (?)').run(fingerprint(f)); db.prepare('DELETE FROM facts WHERE id = ?').run(id); }
      for (const f of before) { put(f); db.prepare('DELETE FROM forgotten WHERE mark = ?').run(fingerprint(f)); }
      db.prepare('UPDATE changes SET undone = 1 WHERE id = ?').run(c.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { undone: c.id };
  }

  /** A deleted chat: its facts go, with what the undo list remembers of them; what they had replaced is current again. */
  function forgetChat(chat) {
    const mine = db.prepare('SELECT * FROM facts WHERE chat = ?').all(String(chat)), ids = new Set(mine.map(f => f.id));
    db.exec('BEGIN');
    try {
      for (const f of mine) if (f.replaces && !ids.has(f.replaces) && f.state === 'current') { const o = get(f.replaces); if (o) set(o.id, { state: 'current', ended: null, unsure: 0 }); }
      db.prepare('DELETE FROM facts WHERE chat = ?').run(String(chat));
      for (const c of db.prepare('SELECT id, ids, before FROM changes').all()) if (JSON.parse(c.ids).some(i => ids.has(i)) || JSON.parse(c.before).some(f => f.chat === String(chat))) db.prepare('DELETE FROM changes WHERE id = ?').run(c.id);
      db.prepare('DELETE FROM chats WHERE chat = ?').run(String(chat));
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return mine.length;
  }

  /** Once a day: what was forgotten more than a day ago is erased from the undo list; the list itself is kept for 90 days. */
  function tidy() {
    const t = now().getTime();
    db.prepare("DELETE FROM changes WHERE (what = 'forgotten' AND at < ?) OR at < ?").run(new Date(t - DAY_MS).toISOString(), new Date(t - 90 * DAY_MS).toISOString());
  }

  const current = () => db.prepare("SELECT * FROM facts WHERE state = 'current' ORDER BY at, id").all();
  const all = () => db.prepare('SELECT * FROM facts ORDER BY at, id').all();
  const changes = (limit = 50) => db.prepare('SELECT * FROM changes ORDER BY id DESC LIMIT ?').all(limit).map(c => {
    const before = JSON.parse(c.before), ids = JSON.parse(c.ids), added = ids.filter(i => !before.some(f => f.id === i)).map(get).filter(Boolean), kept = before.map(f => get(f.id)).filter(Boolean);
    const shown = added[0] ?? kept[0] ?? before[0] ?? null;
    return { id: c.id, at: c.at, what: c.what, undone: Boolean(c.undone), subject: shown?.subject ?? null, text: shown?.text ?? null, was: before[0] && before[0].text !== shown?.text ? before[0].text : null };
  }).filter(c => c.text);

  return {
    get, current, all, changes, add, replace, close, fix, pin, forget, settle, undo, forgetChat, tidy, wasForgotten,
    /** What was read of a chat: { rev, read: [message id…], skip, tries }. */
    chat: id => { const c = db.prepare('SELECT * FROM chats WHERE chat = ?').get(String(id)); return c ? { rev: c.rev, read: JSON.parse(c.read || '[]'), day: c.day, skip: Boolean(c.skip), tries: c.tries } : null; },
    markChat: (id, { rev, read, day = null, skip = false, tries = 0 }) => { db.prepare('INSERT OR REPLACE INTO chats (chat, rev, read, day, skip, tries) VALUES (?, ?, ?, ?, ?, ?)').run(String(id), rev ?? 0, JSON.stringify(read ?? []), day, skip ? 1 : 0, tries); },
    chats: () => db.prepare('SELECT chat, rev, day, skip, tries FROM chats').all(),
    mention: (ids, day) => { for (const id of ids) db.prepare('UPDATE facts SET mentioned = ? WHERE id = ?').run(day, id); },
    page: path => db.prepare('SELECT body FROM pages WHERE path = ?').get(path)?.body ?? null,
    savePage: (path, body) => { if (body === null) db.prepare('DELETE FROM pages WHERE path = ?').run(path); else db.prepare('INSERT OR REPLACE INTO pages (path, body) VALUES (?, ?)').run(path, body); },
    pagePaths: () => db.prepare('SELECT path FROM pages').all().map(r => r.path),
    close_db: () => db.close(),
  };
}
