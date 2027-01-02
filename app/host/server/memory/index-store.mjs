/**
 * Memory's index of every chat (docs/MEMORY.md): one row per passage of a message, with its chat, date, folder and who said it.
 * Words are searched with SQLite FTS5 (BM25); meaning with a vector per passage (Qwen3-Embedding, stored as int8). The chats
 * themselves stay where they are (chat-store.mjs) and are never rewritten; this is only an index of them, rebuilt from them.
 *
 * Adding and being searchable by meaning are two steps: a new passage has no vector until the indexer embeds it while no chat
 * is working, and `status()` says how many are waiting.
 */
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const WORDS_PER_PASSAGE = 220, OVERLAP = 30;
export const STOP = new Set('a an the is are was were be been do does did i me my we our us you your what which who whom when where why how to of for and or in on at it its that this these those with from by as about can could would should will shall may might there here then than so if not no yes'.split(' '));

/** A message's text in passages of about 220 words, overlapping a little so a sentence cut in two is still found whole. */
export function passages(text) {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return [];
  if (words.length <= WORDS_PER_PASSAGE + OVERLAP) return [words.join(' ')];
  const out = [];
  for (let i = 0; i < words.length; i += WORDS_PER_PASSAGE - OVERLAP) {
    out.push(words.slice(i, i + WORDS_PER_PASSAGE).join(' '));
    if (i + WORDS_PER_PASSAGE >= words.length) break;
  }
  return out;
}

/** The passages a saved chat (chat-store.mjs's file: { session: { id, title, messages, workspace, archived } }) should have. */
export function chatPassages(saved) {
  const s = saved?.session ?? saved ?? {};
  const out = [];
  for (const m of Array.isArray(s.messages) ? s.messages : []) {
    if (!m || !['user', 'assistant'].includes(m.role) || m.demo || typeof m.content !== 'string') continue;
    const text = m.content.trim();
    if (text.length < 2 || /^SCRIPT:/.test(text)) continue;
    passages(text).forEach((p, part) => out.push({ msg: String(m.id ?? ''), part, role: m.role, at: typeof m.at === 'string' ? m.at : (s.updatedAt ?? null), text: p }));
  }
  return { chat: String(s.id ?? ''), title: String(s.title ?? '').slice(0, 300), folder: typeof s.workspace === 'string' ? s.workspace : null, archived: s.archived === true, passages: out };
}

/** The search words of a question, safe for FTS5 (each one quoted; "OR" between them so one missing word does not lose the row). */
export function ftsQuery(q) {
  const words = String(q ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(w => w.length > 1 && !STOP.has(w));
  return [...new Set(words)].slice(0, 32).map(w => `"${w}"`).join(' OR ');
}

const toInt8 = v => { const q = new Int8Array(v.length); for (let i = 0; i < v.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(v[i] * 127))); return q; };

export function createIndexStore({ file, model = 'qwen3-embedding-0.6b-q8_0' }) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS chats (chat TEXT PRIMARY KEY, title TEXT, folder TEXT, archived INTEGER, synced TEXT);
    CREATE TABLE IF NOT EXISTS chunks (id INTEGER PRIMARY KEY, chat TEXT NOT NULL, msg TEXT NOT NULL, part INTEGER NOT NULL, role TEXT, at TEXT,
      text TEXT NOT NULL, hash TEXT NOT NULL, vec BLOB);
    CREATE INDEX IF NOT EXISTS chunks_chat ON chunks(chat);
    CREATE INDEX IF NOT EXISTS chunks_pending ON chunks(id) WHERE vec IS NULL;
    CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, content='chunks', content_rowid='id', tokenize='porter unicode61');
    CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN INSERT INTO chunks_fts(rowid, text) VALUES (new.id, new.text); END;
    CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN INSERT INTO chunks_fts(chunks_fts, rowid, text) VALUES ('delete', old.id, old.text); END;`);
  // A different embedding model makes every stored vector meaningless: they are dropped and made again.
  const had = db.prepare('SELECT v FROM meta WHERE k = ?').get('model')?.v;
  if (had !== model) { db.exec('UPDATE chunks SET vec = NULL'); db.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').run('model', model); }

  /** id → { chat, at, vec } for the passages that have a vector, kept in memory for search by meaning. */
  const vectors = new Map();
  for (const r of db.prepare('SELECT id, chat, at, vec FROM chunks WHERE vec IS NOT NULL').iterate()) vectors.set(r.id, { chat: r.chat, at: r.at, vec: new Int8Array(r.vec.buffer, r.vec.byteOffset, r.vec.byteLength) });

  const hashOf = p => createHash('sha256').update(`${p.role}\0${p.at}\0${p.text}`).digest('hex').slice(0, 32);

  /** Brings one chat's rows in line with its saved file. Returns how many passages were added and removed. */
  function sync(saved, { folder } = {}) {
    const c = chatPassages(saved);
    if (folder !== undefined) c.folder = folder;
    if (!c.chat) return { added: 0, removed: 0 };
    const want = new Map(c.passages.map(p => [`${p.msg}\0${p.part}\0${hashOf(p)}`, p]));
    let added = 0, removed = 0;
    db.exec('BEGIN');
    try {
      for (const r of db.prepare('SELECT id, msg, part, hash FROM chunks WHERE chat = ?').all(c.chat)) {
        const key = `${r.msg}\0${r.part}\0${r.hash}`;
        if (want.has(key)) want.delete(key);
        else { db.prepare('DELETE FROM chunks WHERE id = ?').run(r.id); vectors.delete(r.id); removed++; }
      }
      const ins = db.prepare('INSERT INTO chunks (chat, msg, part, role, at, text, hash) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const p of want.values()) { ins.run(c.chat, p.msg, p.part, p.role, p.at, p.text, hashOf(p)); added++; }
      db.prepare('INSERT OR REPLACE INTO chats (chat, title, folder, archived, synced) VALUES (?, ?, ?, ?, ?)').run(c.chat, c.title, c.folder, c.archived ? 1 : 0, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { added, removed };
  }

  /** A deleted chat leaves the index entirely (a delete that really deletes). */
  function forget(chat) {
    db.exec('BEGIN');
    try {
      for (const r of db.prepare('SELECT id FROM chunks WHERE chat = ?').all(String(chat))) vectors.delete(r.id);
      const n = db.prepare('DELETE FROM chunks WHERE chat = ?').run(String(chat)).changes;
      db.prepare('DELETE FROM chats WHERE chat = ?').run(String(chat));
      db.exec('COMMIT');
      return n;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  const pending = (limit = 32) => db.prepare('SELECT id, text FROM chunks WHERE vec IS NULL ORDER BY id LIMIT ?').all(limit);
  function setVectors(rows) {
    const put = db.prepare('UPDATE chunks SET vec = ? WHERE id = ?'), meta = db.prepare('SELECT chat, at FROM chunks WHERE id = ?');
    db.exec('BEGIN');
    try {
      for (const { id, vec } of rows) {
        const q = toInt8(vec), m = meta.get(id); if (!m) continue;
        put.run(Buffer.from(q.buffer), id); vectors.set(id, { chat: m.chat, at: m.at, vec: q });
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  /** The rows a search may look at: where to look is part of the search (dates, one chat, chats left out, a folder). */
  function scopeSql({ from, to, chat, exclude, folder } = {}, alias = 'c') {
    const where = [], args = [];
    if (from) { where.push(`${alias}.at >= ?`); args.push(from); }
    if (to) { where.push(`${alias}.at < ?`); args.push(to); }
    if (chat) { where.push(`${alias}.chat = ?`); args.push(chat); }
    for (const x of exclude ?? []) { where.push(`${alias}.chat <> ?`); args.push(x); }
    if (folder) { where.push(`${alias}.chat IN (SELECT chat FROM chats WHERE folder = ?)`); args.push(folder); }
    return { where: where.length ? ` AND ${where.join(' AND ')}` : '', args };
  }

  function words(q, scope = {}, limit = 30) {
    const match = ftsQuery(q); if (!match) return [];
    const s = scopeSql(scope);
    try { return db.prepare(`SELECT c.id FROM chunks_fts f JOIN chunks c ON c.id = f.rowid WHERE chunks_fts MATCH ?${s.where} ORDER BY bm25(chunks_fts) LIMIT ?`).all(match, ...s.args, limit).map(r => r.id); }
    catch { return []; }
  }

  function meaning(qv, { from, to, chat, exclude, folder } = {}, limit = 30) {
    const q = toInt8(qv), skip = new Set(exclude ?? []);
    const inFolder = folder ? new Set(db.prepare('SELECT chat FROM chats WHERE folder = ?').all(folder).map(r => r.chat)) : null;
    const best = [];
    for (const [id, v] of vectors) {
      if ((chat && v.chat !== chat) || skip.has(v.chat) || (inFolder && !inFolder.has(v.chat)) || (from && !(v.at >= from)) || (to && !(v.at < to))) continue;
      let d = 0; for (let i = 0; i < q.length; i++) d += q[i] * v.vec[i];
      if (best.length < limit || d > best[best.length - 1].d) { best.push({ id, d }); best.sort((a, b) => b.d - a.d); if (best.length > limit) best.pop(); }
    }
    return best.map(b => b.id);
  }

  const rows = ids => ids.length ? db.prepare(`SELECT c.id, c.chat, c.msg, c.part, c.role, c.at, c.text, h.title, h.folder FROM chunks c LEFT JOIN chats h ON h.chat = c.chat WHERE c.id IN (${ids.map(() => '?').join(',')})`).all(...ids) : [];

  /** The passages of one chat around a message (for memory_read): the message itself and `around` messages either side. */
  function around(chat, msg, around = 3) {
    const all = db.prepare('SELECT msg, part, role, at, text FROM chunks WHERE chat = ? ORDER BY id').all(String(chat));
    const msgs = [...new Set(all.map(r => r.msg))];
    const i = msg ? msgs.indexOf(String(msg)) : 0;
    const keep = new Set(msgs.slice(Math.max(0, i - around), i + around + 1));
    const info = db.prepare('SELECT title, folder FROM chats WHERE chat = ?').get(String(chat)) ?? null;
    return { chat: String(chat), title: info?.title ?? null, folder: info?.folder ?? null, found: i >= 0 && all.length > 0, messages: all.filter(r => keep.has(r.msg)) };
  }

  function status() {
    const n = k => db.prepare(k).get().n;
    return { chats: n('SELECT COUNT(*) n FROM chats'), passages: n('SELECT COUNT(*) n FROM chunks'), waiting: n('SELECT COUNT(*) n FROM chunks WHERE vec IS NULL'), model };
  }
  const knownChats = () => db.prepare('SELECT chat FROM chats').all().map(r => r.chat);

  return { sync, forget, pending, setVectors, words, meaning, rows, around, status, knownChats, close: () => db.close() };
}
