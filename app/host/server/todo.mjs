/**
 * The to-do list: jobs the agent works through alone, one at a time, in the person's order. Each job is an ordinary chat (todo-run.mjs), so it
 * can be opened, read and gone on with from the window and the terminal.
 *
 * - A job that needs a yes is set aside as `waiting` and the next one starts. Its answer is held until the job running then is finished, so two
 *   jobs never share the model.
 * - A finished job is checked by a fresh reader that did not do the work and can only look. What it finds missing goes back to the worker, twice
 *   at most; after that the person is asked.
 * - A chat the person is having comes first: no job starts while one is being answered.
 * - The list survives a restart: what was running goes on from its chat.
 *
 * This file is the list and its rules only; the model, the chats and the clock are handed in, so it is tested without any of them.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

export const TODO_MODES = ['manual', 'plan', 'bypass'];
export const EFFORTS = ['off', 'low', 'medium', 'high', 'max'];
export const MAX_FIXES = 2;
const MAX_JOBS = 500;
const ACTIVE = ['running', 'checking'];
const CLOSED = ['done', 'attention', 'stopped'];

/** The list in a file of its own. A crash while writing leaves the older list whole; one that cannot be read is kept beside it. */
export function todoFile(path) {
  return {
    read() {
      let text;
      try { text = readFileSync(path, 'utf8'); } catch { return undefined; }
      try { return JSON.parse(text); } catch { try { renameSync(path, `${path}.damaged`); } catch { /* left where it is */ } return undefined; }
    },
    write(state) { writeFileSync(`${path}.new`, JSON.stringify(state, null, 1), { mode: 0o600 }); renameSync(`${path}.new`, path); },
  };
}

const oneLine = (text, max) => { const s = String(text ?? '').replace(/\s+/g, ' ').trim(); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };

export function validateJob(input) {
  const prompt = String(input.prompt ?? '').trim();
  if (!prompt) throw new Error('Say what should be done.');
  if (prompt.length > 12_000) throw new Error('Use at most 12,000 characters for one job.');
  const doneWhen = String(input.doneWhen ?? '').trim();
  if (doneWhen.length > 2_000) throw new Error('Use at most 2,000 characters for "done when".');
  const mode = input.mode ?? 'manual';
  if (!TODO_MODES.includes(mode)) throw new Error('Choose what this job may do.');
  const effort = input.effort ?? 'high';
  if (!EFFORTS.includes(effort)) throw new Error('Choose how long it may think.');
  return { title: oneLine(input.title, 120) || oneLine(prompt, 80), prompt, doneWhen, folder: String(input.folder ?? '').trim() || null, mode, effort, check: input.check !== false };
}

/** The last PASS, FAIL or UNSURE line of a check. No such line is "unsure": a check that says nothing proves nothing. */
export function readVerdict(text) {
  const lines = String(text ?? '').split('\n').map(l => l.replace(/[*_`#>]/g, '').trim()).filter(Boolean);
  for (const line of lines.reverse()) {
    const m = /^(?:verdict\s*:\s*)?(PASS|FAIL|UNSURE)\b\s*[:.\-–—]*\s*(.*)$/i.exec(line);
    if (m) return { result: m[1].toLowerCase(), text: oneLine(m[2], 600) };
  }
  return { result: 'unsure', text: 'The check ended without a verdict.', missing: true };
}

export const checkPrompt = (job, report) => `You check a job that another worker says is finished. Do not trust its report. Look for yourself: open the files, read the pages, compare the numbers. You can only look; do not try to change anything.

THE JOB
${job.prompt}
${job.doneWhen ? `\nIT IS DONE WHEN\n${job.doneWhen}\n` : ''}
THE WORKER'S REPORT (it may be wrong)
${String(report ?? '').trim().slice(-4000) || '(empty)'}

Check every part of the job, and nothing that was not asked for. Then end with one line, exactly one of these:
PASS: what you saw that proves it
FAIL: what is missing or wrong, so precise that the worker can fix it
UNSURE: what cannot be seen from here`;

const fixPrompt = found => `A check of your work found that the job is not finished:\n${found}\n\nLook at it yourself, fix it, and make sure. Then say in a few lines what you changed.`;
/** The job as the worker is told it. */
export const jobMessage = job => (job.doneWhen ? `${job.prompt}\n\nDone when: ${job.doneWhen}` : job.prompt);
export const RESUME = 'Kairos was stopped while you were working on this job. See what is already done, then go on from there. Do not repeat steps that are finished.';

/**
 * @param {object} deps
 * @param {() => object|undefined} deps.read   the saved list
 * @param {(state: object) => void} deps.write
 * @param {() => string|null} deps.blocked     why nothing can start now ('no-model', 'chatting'), or null. Gets the chats of waiting jobs, which do not count
 * @param {(turn: object) => Promise<{text:string}>} deps.turn      one answer in the job's chat; calls onAsk when it needs the person
 * @param {(job: object, report: string, signal: AbortSignal) => Promise<string>} deps.check   the fresh reader's answer
 */
export function createTodo({ read, write, blocked, turn, check, changed = () => {}, asked = () => {}, finished = () => {}, now = Date.now, jobTimeoutMs = 4 * 3_600_000 }) {
  const saved = read() ?? {};
  const state = { on: saved.on === true, startAt: saved.startAt ?? null, next: saved.next ?? 1, report: saved.report ?? null, jobs: Array.isArray(saved.jobs) ? saved.jobs : [] };
  const live = new Map();   // job id -> { controller, answer: fn|null, held: decision|null }
  let closed = false;
  const iso = () => new Date(now()).toISOString();
  const save = () => { write(state); changed(); };
  // What was open when Kairos closed goes on from its chat. An answer it waited for is asked again.
  let reopened = false;
  for (const job of state.jobs) if ([...ACTIVE, 'waiting'].includes(job.status)) { job.status = 'queued'; job.resume = Boolean(job.chatId); job.ask = null; job.startedAt = null; reopened = true; }
  if (reopened) write(state);

  const find = id => { const job = state.jobs.find(j => j.id === String(id)); if (!job) throw Object.assign(new Error(`There is no job ${id}.`), { status: 404 }); return job; };
  const isLive = job => live.has(job.id);
  const working = () => state.jobs.find(j => ACTIVE.includes(j.status));
  const reason = () => blocked(state.jobs.filter(j => j.status === 'waiting').map(j => j.chatId));

  function view() {
    const jobs = state.jobs.map(j => ({ ...j, held: live.get(j.id)?.held != null }));
    const count = status => jobs.filter(j => j.status === status).length;
    return { on: state.on, startAt: state.startAt, blocked: state.on && !working() && count('queued') ? reason() : null, report: state.report, counts: { queued: count('queued'), running: count('running') + count('checking'), waiting: count('waiting'), done: count('done'), attention: count('attention'), stopped: count('stopped') }, jobs };
  }

  function add(inputs) {
    const list = Array.isArray(inputs) ? inputs : [inputs];
    if (!list.length) throw new Error('Say what should be done.');
    if (state.jobs.length + list.length > MAX_JOBS) throw new Error(`The list holds at most ${MAX_JOBS} jobs. Clear the finished ones first.`);
    const fields = list.map(validateJob);   // all or none
    const jobs = fields.map(f => ({ id: String(state.next++), ...f, status: 'queued', chatId: null, resume: false, fixes: 0, checks: [], ask: null, line: null, error: null, addedAt: iso(), startedAt: null, finishedAt: null }));
    state.jobs.push(...jobs); save(); pump();
    return jobs;
  }
  function edit(id, input) {
    const job = find(id);
    if (isLive(job)) throw new Error('Stop this job before changing it.');
    Object.assign(job, validateJob({ ...job, ...input, title: input.title ?? (input.prompt !== undefined && input.prompt !== job.prompt ? '' : job.title) })); save(); return job;
  }
  function remove(id) {
    const job = find(id);
    if (isLive(job)) throw new Error('Stop this job before removing it.');
    state.jobs = state.jobs.filter(j => j !== job); save(); return { removed: job.id };
  }
  /** The order of the waiting-to-start jobs. Ids that are left out keep their places behind the named ones. */
  function order(ids) {
    const named = ids.map(find); const rest = state.jobs.filter(j => !named.includes(j));
    if (new Set(named).size !== named.length) throw new Error('A job is named twice.');
    const firstOpen = rest.filter(j => j.status !== 'queued'); const later = rest.filter(j => j.status === 'queued');
    state.jobs = [...firstOpen, ...named, ...later]; save();
  }
  const clear = () => { const before = state.jobs.length; state.jobs = state.jobs.filter(j => !['done', 'stopped'].includes(j.status)); if (!state.jobs.length) state.report = null; save(); return { cleared: before - state.jobs.length }; };

  function start({ at = null } = {}) {
    if (at) { const when = Date.parse(at); if (!Number.isFinite(when) || when <= now()) throw new Error('Choose a time that is still to come.'); state.startAt = new Date(when).toISOString(); state.on = false; }
    else { state.on = true; state.startAt = null; }
    save(); pump();
  }
  /** No new job starts. The one that runs is finished, unless `now` is asked for with stop(id). */
  function pause() { state.on = false; state.startAt = null; save(); }
  function stop(id) {
    const job = find(id), run = live.get(job.id);
    if (run) run.controller.abort(); else if (job.status === 'queued') { job.status = 'stopped'; job.finishedAt = iso(); save(); }
  }
  function retry(id) {
    const job = find(id);
    if (!CLOSED.includes(job.status)) throw new Error('This job is not finished yet.');
    Object.assign(job, { status: 'queued', resume: Boolean(job.chatId), fixes: 0, error: null, finishedAt: null, startedAt: null }); save(); pump();
  }
  /** The person's answer to a waiting job. Held while another job has the model. */
  function answer(id, decision) {
    const job = find(id), run = live.get(job.id);
    if (job.status !== 'waiting' || !run?.answer) throw new Error('This job is not waiting for an answer.');
    run.held = decision;
    if (!working()) release(job); else save();
    return { held: run.held != null };
  }
  function release(job) {
    const run = live.get(job.id), decision = run.held, give = run.answer;
    run.held = null; run.answer = null; job.ask = null; job.status = 'running'; save();
    give(decision);
  }

  async function work(job) {
    const controller = new AbortController(), run = { controller, answer: null, held: null };
    live.set(job.id, run);
    let late = false;
    const timer = setTimeout(() => { late = true; controller.abort(); }, jobTimeoutMs); timer.unref?.();
    Object.assign(job, { status: 'running', startedAt: iso(), finishedAt: null, error: null, line: null }); save();
    const stopped = new Promise((_, no) => controller.signal.addEventListener('abort', () => no(new Error('stopped')), { once: true })); stopped.catch(() => {});
    /* The turn asks: the job steps aside until the person has answered. */
    const onAsk = ask => { job.status = 'waiting'; job.ask = ask; save(); try { asked(job); } catch { /* a notification is a courtesy */ } const said = new Promise(yes => { run.answer = yes; }); setImmediate(pump); return Promise.race([said, stopped]); };
    /* It was answered somewhere else: in the chat itself, in the window or the terminal. */
    const onSettled = () => { if (job.status !== 'waiting') return; run.answer = null; run.held = null; job.ask = null; job.status = 'running'; save(); };
    try {
      let message = job.resume ? RESUME : jobMessage(job);
      job.resume = false;
      for (;;) {
        const reply = await turn({ job, message, signal: controller.signal, onAsk, onSettled, onChat: chatId => { job.chatId = chatId; save(); }, onLine: line => { job.line = oneLine(line, 160); changed(); } });
        controller.signal.throwIfAborted();
        job.line = null;
        job.result = String(reply.text ?? '').trim().slice(0, 20_000);
        if (!job.check) break;
        job.status = 'checking'; save();
        let verdict;
        try { verdict = readVerdict(await check(job, job.result, controller.signal)); }
        catch (e) { controller.signal.throwIfAborted(); verdict = { result: 'unsure', text: `The check could not run: ${oneLine(e.message ?? e, 200)}` }; }
        controller.signal.throwIfAborted();
        job.checks = [...(job.checks ?? []), { at: iso(), ...verdict }].slice(-6);
        if (verdict.result !== 'fail') break;
        if (job.fixes >= MAX_FIXES) { job.status = 'attention'; job.error = `Not finished after ${MAX_FIXES + 1} tries. ${verdict.text}`; return; }
        job.fixes++; job.status = 'running'; save();
        message = fixPrompt(verdict.text);
      }
      job.status = 'done';
    } catch (e) {
      if (closed) return;                       // Kairos is closing: the saved state says "running", and the next start goes on
      if (controller.signal.aborted) { job.status = late ? 'attention' : 'stopped'; job.error = late ? `Stopped after ${Math.round(jobTimeoutMs / 3_600_000)} hours.` : null; }
      else { job.status = 'attention'; job.error = oneLine(e?.message ?? e, 400); }
    } finally {
      clearTimeout(timer); live.delete(job.id);
      if (!closed) { job.ask = null; job.line = null; job.finishedAt = iso(); job.unseen = true; save(); wrapUp(); setImmediate(pump); }
    }
  }

  /** The list is through: one report, once. Jobs that wait for an answer are part of it and can still finish. */
  function wrapUp() {
    if (!state.on || working() || state.jobs.some(j => j.status === 'queued')) return;
    const count = s => state.jobs.filter(j => j.status === s).length;
    state.on = count('waiting') > 0;            // off once nothing is left, so a job added tomorrow does not start by itself
    state.report = { at: iso(), done: count('done'), attention: count('attention'), waiting: count('waiting'), unsure: state.jobs.filter(j => j.status === 'done' && j.checks?.at(-1)?.result === 'unsure').length };
    save(); try { finished(state.report); } catch { /* a notification is a courtesy */ }
  }

  function pump() {
    if (closed) return;
    if (state.startAt && Date.parse(state.startAt) <= now()) { state.startAt = null; state.on = true; save(); }
    if (working()) return;
    const answered = state.jobs.find(j => j.status === 'waiting' && live.get(j.id)?.held != null);
    if (answered) { release(answered); return; }
    if (!state.on) return;
    const job = state.jobs.find(j => j.status === 'queued' && !isLive(j));
    if (!job || reason()) return;
    void work(job);
  }

  return { view, add, edit, remove, order, clear, start, pause, stop, retry, answer, tick: pump, seen: () => { let any = false; for (const j of state.jobs) if (j.unseen) { delete j.unseen; any = true; } if (any) save(); }, close: () => { closed = true; for (const run of live.values()) run.controller.abort(); } };
}
