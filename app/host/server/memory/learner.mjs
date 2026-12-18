/**
 * When Kairos reads its chats for facts (docs/MEMORY.md, step 2): only with the model already loaded, no chat working, the chat quiet for
 * ten minutes and enough RAM free. It stops the moment the person writes, and goes on later from the part it had not finished.
 *
 * The RAM rule is measured: with enough free the engine parks the assistant's standing instructions, and a new chat after this took 10 s;
 * with almost none free it dropped them, and the next chat took 100 s.
 */
import { freemem } from 'node:os';
import { chatParts, learnPart, localDay } from './learn.mjs';

export const QUIET_MS = 10 * 60_000, FREE_GB = 10, MAX_TRIES = 3;

/**
 * @param deps.ask       (system, user, { max, signal }) => Promise<string>: one question to the local model
 * @param deps.hold      () => string | null: why it may not read now ("no model", "a chat is working"), or null
 * @param deps.on        () => boolean: the person's switch
 */
export function createLearner({ facts, chatStore, ask, hold = () => null, on = () => true, scrubbed, learned = () => {}, changed = () => {}, log = () => {}, quietMs = QUIET_MS, freeGb = FREE_GB, free = freemem, everyMs = 60_000, now = Date.now }) {
  let timer = null, abort = null, current = null, stopped = false, last = null, error = null, running = null;

  /** The chats with something unread, oldest first: what was said later must be able to change what was said before. */
  function waiting({ all = false } = {}) {
    const known = new Map(facts.chats().map(c => [c.chat, c]));
    return chatStore.list().chats.filter(c => { const k = known.get(c.id); return !k?.skip && (k?.rev !== c.rev) && (k?.tries ?? 0) < MAX_TRIES && (all || now() - Date.parse(c.updatedAt ?? c.createdAt ?? 0) >= quietMs); })
      .sort((a, b) => String(a.updatedAt ?? a.createdAt).localeCompare(String(b.updatedAt ?? b.createdAt)));
  }
  const why = () => (!on() ? 'off' : hold() ?? (free() < freeGb * 2 ** 30 ? `too little memory is free (${(free() / 2 ** 30).toFixed(1)} of ${freeGb} GB)` : null));

  async function readChat(c) {
    const text = await chatStore.read(c.id); if (text === null) return;
    const session = JSON.parse(text).session ?? {}, had = facts.chat(c.id), ids = new Set((session.messages ?? []).map(m => String(m?.id)));
    // An answer made again or a message taken back: what is read stays read as long as the message is still there.
    const read = (had?.read ?? []).filter(id => ids.has(id)), day = localDay(session.updatedAt) ?? null, sum = { added: 0, changed: 0, finished: 0, unsure: 0 };
    try {
      for (const part of chatParts(session, read)) {
        if (why()) return;
        abort = new AbortController(); const signal = abort.signal;
        const r = await learnPart({ part, chat: c.id, facts, scrubbed, ask: async (s, u, o) => { signal.throwIfAborted(); const t = await ask(s, u, { ...o, signal }); signal.throwIfAborted(); return t; } });
        for (const k of Object.keys(sum)) sum[k] += r[k];
        read.push(...part.ids); facts.markChat(c.id, { rev: had?.rev ?? -1, read, day });
      }
      facts.markChat(c.id, { rev: c.rev, read, day });
    } catch (e) {
      if (abort?.signal.aborted) return;
      facts.markChat(c.id, { rev: had?.rev ?? -1, read, day, tries: (had?.tries ?? 0) + 1 }); throw e;
    } finally { abort = null; if (sum.added + sum.changed + sum.finished + sum.unsure) { last = { at: new Date(now()).toISOString(), ...sum }; await learned(); } }
  }

  async function run(opts) {
    if (running || stopped) return running;
    running = (async () => {
      await null;   // `running` is set before this ends, also when there is nothing to do: otherwise it would stay set for good
      try {
        for (;;) { const c = !stopped && !why() && waiting(opts)[0]; if (!c) break; const before = facts.chat(c.id); current = c.id; changed(); await readChat(c); const after = facts.chat(c.id); if (JSON.stringify(before) === JSON.stringify(after)) break; }
        error = null;
      } catch (e) { error = String(e?.message ?? e); log(`memory: ${error}`); }
      finally { current = null; running = null; changed(); }
    })();
    return running;
  }
  const tick = () => { if (stopped) return; void run(); };

  return {
    start: () => { timer ??= setInterval(tick, everyMs); timer.unref?.(); }, run,
    /** A chat that could not be read is tried again after it was saved with something new. */
    retry: id => { const c = facts.chat(id); if (c?.tries) facts.markChat(id, { ...c, tries: 0 }); },
    /** The person writes: the question to the model ends now; the part is read again later. */
    pause: () => abort?.abort(),
    state: () => ({ on: on(), reading: current, waiting: waiting({ all: true }).length, held: why(), last, error }),
    stop: () => { stopped = true; clearInterval(timer); abort?.abort(); },
  };
}
