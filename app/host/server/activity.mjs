/**
 * What the agent did, as it happened: one feed of every step of every chat (what it did, what it asked, what was refused and by whom), and each run
 * kept as a record that can be played back, with what the browser showed at each step.
 *
 *   <data>/activity/YYYY-MM-DD.jsonl    the feed, one line a step
 *   <data>/runs/<id>/run.json, N.jpg     one run: its steps with their times, and the browser's pictures
 *
 * Only what the chat already shows is kept: no key or password ever reaches a tool card. 150 runs and 60 days of feed are kept.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const KEEP_RUNS = 150, KEEP_DAYS = 60, MAX_PICTURES = 240;
const clip = (v, n) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const ID = /^[a-z0-9-]{6,64}$/i;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** A tool card as one line of the feed. Who decided: the person, the rules of the mode, or nobody had to. */
export function stepOf(card, before) {
  const what = clip([card.verb ?? card.name, card.target].filter(Boolean).join(' '), 300);
  const asked = before?.asked || card.state === 'proposed';
  const outcome = { proposed: 'asks', approved: 'allowed', running: 'running', done: 'done', error: 'failed', denied: 'refused' }[card.state] ?? card.state;
  return { tool: card.name, what, outcome, asked, by: card.state === 'denied' ? (asked ? 'you' : 'rules') : asked && ['approved', 'running', 'done', 'error'].includes(card.state) ? 'you' : null, why: card.state === 'denied' || card.state === 'error' ? clip(card.effect ?? card.error ?? card.result, 300) : null };
}

export function createActivity({ dir, now = Date.now, changed = () => {} }) {
  const feedDir = join(dir, 'activity'), runsDir = join(dir, 'runs');
  mkdirSync(feedDir, { recursive: true }); mkdirSync(runsDir, { recursive: true });
  const day = t => new Date(t).toISOString().slice(0, 10);
  const live = new Map();
  let tidied = 0;

  function tidy() {
    if (now() - tidied < 3_600_000) return; tidied = now();
    const runs = readdirSync(runsDir).filter(n => ID.test(n)).sort();
    for (const old of runs.slice(0, Math.max(0, runs.length - KEEP_RUNS))) rmSync(join(runsDir, old), { recursive: true, force: true });
    for (const f of readdirSync(feedDir)) if (/^\d{4}-\d\d-\d\d\.jsonl$/.test(f) && now() - Date.parse(f.slice(0, 10)) > KEEP_DAYS * 86_400_000) rmSync(join(feedDir, f), { force: true });
  }
  const saveRun = run => { writeFileSync(join(runsDir, run.id, 'run.json.new'), JSON.stringify(run)); renameSync(join(runsDir, run.id, 'run.json.new'), join(runsDir, run.id, 'run.json')); };

  return {
    /** A turn starts. Its id sorts by time. */
    begin({ chatId, title, folder, mode, model = null, by = 'chat' }) {
      tidy();
      const id = `${new Date(now()).toISOString().replace(/\D/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 8)}`;
      const run = { id, chatId, title: clip(title, 160), folder, mode, model, by, startedAt: new Date(now()).toISOString(), endedAt: null, outcome: null, steps: [], text: '', pictures: 0, undo: null };
      mkdirSync(join(runsDir, id), { recursive: true }); live.set(id, { run, cards: new Map(), saved: 0 }); saveRun(run);
      return id;
    },
    /** One frame of the turn, as the chat gets it. `picture` is what the browser shows now (a data address), for a browser step that ended. */
    frame(id, frame, { picture = null } = {}) {
      const l = live.get(id); if (!l) return;
      const t = now(), at = t - Date.parse(l.run.startedAt);
      if (frame.type === 'delta' && typeof frame.text === 'string') { l.run.text = (l.run.text + frame.text).slice(-20_000); return; }
      if (frame.type !== 'agent-tool' || !frame.tool?.id) return;
      const before = l.cards.get(frame.tool.id), card = { ...before?.card, ...frame.tool }, step = stepOf(card, before?.step);
      if (before?.step.outcome === step.outcome) return;                     // the same step said again
      l.cards.set(card.id, { card, step: { ...step, asked: step.asked || before?.step.asked } });
      const entry = { at, ...step, asked: step.asked || Boolean(before?.step.asked) };
      if (picture && ['done', 'failed'].includes(entry.outcome) && /^(browser_|mcp__.*browser)/.test(card.name ?? '') && l.run.pictures < MAX_PICTURES) {
        const m = /^data:image\/jpeg;base64,(.+)$/.exec(picture);
        if (m) { entry.picture = ++l.run.pictures; writeFileSync(join(runsDir, id, `${entry.picture}.jpg`), Buffer.from(m[1], 'base64')); }
      }
      l.run.steps.push(entry);
      if (['done', 'failed', 'refused', 'asks'].includes(entry.outcome)) {
        appendFileSync(join(feedDir, `${day(t)}.jsonl`), `${JSON.stringify({ t: new Date(t).toISOString(), run: id, chatId: l.run.chatId, chat: l.run.title, ...entry })}\n`);
        changed();
      }
      if (t - l.saved > 5000) { l.saved = t; saveRun(l.run); }
    },
    /** The turn ended. `undo` is its undo point, when files changed. */
    end(id, { outcome = 'done', undo = null } = {}) {
      const l = live.get(id); if (!l) return; live.delete(id);
      for (const { card, step } of l.cards.values()) if (['asks', 'running', 'allowed'].includes(step.outcome)) l.run.steps.push({ at: now() - Date.parse(l.run.startedAt), ...stepOf({ ...card, state: 'error', effect: 'The turn ended before this step did.' }, step) });
      Object.assign(l.run, { endedAt: new Date(now()).toISOString(), outcome, undo }); saveRun(l.run); changed();
    },
    /** The feed, newest first. `only`: 'refused' | 'asked'. */
    feed({ days = 3, chatId = null, only = null, limit = 400 } = {}) {
      const out = [];
      for (let d = 0; d < Math.min(days, KEEP_DAYS) && out.length < limit; d++) {
        const file = join(feedDir, `${day(now() - d * 86_400_000)}.jsonl`); if (!existsSync(file)) continue;
        const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).reverse();
        for (const line of lines) { let e; try { e = JSON.parse(line); } catch { continue; } if (chatId && e.chatId !== chatId) continue; if (only === 'refused' && e.outcome !== 'refused') continue; if (only === 'asked' && !e.asked) continue; out.push(e); if (out.length >= limit) break; }
      }
      return out;
    },
    runs({ chatId = null, limit = 60 } = {}) {
      return readdirSync(runsDir).filter(n => ID.test(n)).sort().reverse().map(n => { try { return JSON.parse(readFileSync(join(runsDir, n, 'run.json'), 'utf8')); } catch { return null; } })
        .filter(r => r && (!chatId || r.chatId === chatId)).slice(0, limit).map(({ steps, text, ...r }) => ({ ...r, steps: steps.length, refused: steps.filter(s => s.outcome === 'refused').length, live: live.has(r.id) }));
    },
    run(id) { if (!ID.test(String(id))) throw fail('No such run.', 404); try { return JSON.parse(readFileSync(join(runsDir, id, 'run.json'), 'utf8')); } catch { throw fail('No such run.', 404); } },
    picture(id, n) { if (!ID.test(String(id)) || !/^\d{1,4}$/.test(String(n))) throw fail('No such picture.', 404); try { return readFileSync(join(runsDir, id, `${n}.jpg`)); } catch { throw fail('No such picture.', 404); } },
  };
}
