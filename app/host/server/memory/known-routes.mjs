/**
 * /api/known/…: what Kairos knows, for the side panel's Memory tab and `kairos memory`. Everything the person can do to it goes through here:
 * correct, forget, undo, pin, add, say that something is done, choose between two that disagree, and keep a chat out of it.
 */
import { youText } from './pages.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const shown = (f, get) => ({ id: f.id, kind: f.kind, type: f.type, subject: f.subject, text: f.text, at: f.at, due: f.due, state: f.state, pinned: Boolean(f.pinned), unsure: Boolean(f.unsure), by: f.by, chat: f.chat, msg: f.msg, quote: f.quote,
  ...(f.replaces && get(f.replaces) ? { was: { id: f.replaces, text: get(f.replaces).text, at: get(f.replaces).at } } : {}) });

/** @param deps.notes () => the older notes (memory_remember): [{ id, title, content, scope }]; deps.forgetNote (id) */
export function createKnownRoutes({ memory, notes = () => [], forgetNote = () => false, setLearn = () => {}, openFolder = null }) {
  const { facts } = memory;
  const view = () => {
    const all = facts.all(), get = facts.get;
    return { you: youText(all), facts: all.map(f => shown(f, get)), changes: facts.changes(60), notes: notes(), skipped: facts.chats().filter(c => c.skip).map(c => c.chat), learner: memory.learner?.state() ?? null, folder: memory.pages?.dir ?? null };
  };
  const id = body => { const n = Number(body.id); if (!Number.isInteger(n) || n < 1) throw fail('Say which one (its number).'); return n; };
  const did = out => { memory.factsChanged(); return { body: { ...view(), ...(out?.change ? { change: out.change } : {}) } }; };

  return async function handle(method, path, body = {}) {
    const verb = path.split('/')[3] ?? '';
    if (method === 'GET' && !verb) { if (memory.pages?.takeEdits()) memory.factsChanged(); return { body: view() }; }
    if (method !== 'POST') throw fail('Method not allowed.', 405);
    switch (verb) {
      case 'fix': return did(facts.fix(id(body), { text: body.text, subject: body.subject, due: body.due }));
      case 'forget': if (typeof body.note === 'string') { forgetNote(body.note); return { body: view() }; } return did(facts.forget(id(body)));
      case 'pin': return did(facts.pin(id(body), body.on !== false));
      case 'done': return did(facts.close(id(body)));
      case 'settle': return did(facts.settle(id(body), String(body.keep ?? '')));
      case 'undo': return did(facts.undo(Number(body.change)));
      case 'add': return did(facts.add({ kind: body.kind ?? (body.due ? 'todo' : 'fact'), type: body.type, subject: body.subject ?? 'You', text: body.text, due: body.due, by: 'you' }));
      case 'skip': {
        const chat = String(body.chat ?? ''); if (!chat) throw fail('Say which chat.');
        const on = body.on !== false; if (on) facts.forgetChat(chat);
        facts.markChat(chat, { rev: -1, read: [], skip: on }); return did();
      }
      case 'learn': setLearn(body.on !== false); if (body.on === false) memory.learner?.pause(); return { body: view() };
      case 'read': void memory.learner?.run({ all: true }); return { body: view() };
      case 'open': if (!memory.pages?.exists()) throw fail('There are no pages yet. They are printed when there is something to know.', 409); await openFolder?.(memory.pages.dir); return { body: { opened: memory.pages.dir } };
      default: throw fail('Not found.', 404);
    }
  };
}
