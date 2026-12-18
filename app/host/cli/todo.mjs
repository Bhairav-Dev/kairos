/** `kairos todo`: the to-do list in a terminal. The window shows the same list. */
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';

const MODES = { ask: 'manual', read: 'plan', auto: 'bypass' };
const MODE_WORDS = { manual: 'asks first', plan: 'only looks', bypass: 'full access' };
const BLOCKED = { 'no-model': 'No model is loaded. The list starts when one is.', 'no-agent': 'The agent is not ready.', chatting: 'Waiting: a chat is being answered.' };

export const TODO_HELP = p => `${p.bold('kairos todo')}  jobs the agent works through alone, one at a time

  kairos todo                      the list
  kairos todo add "TASK"           add a job; a pipe adds one job per line
      --done-when "TEXT"           what must be true at the end (the check uses it)
      --mode ask|read|auto         set aside when it needs a yes (usual) · only look · full access
      --dir FOLDER  --effort LEVEL  --no-check
  kairos todo split "BIG GOAL"     let the model cut it into jobs; you edit them before they are added
  kairos todo edit                 the jobs that have not started, in your editor: move, delete and add lines
  kairos todo edit N               the full text of one job in your editor
  kairos todo start [--at 23:00]   begin, now or later       kairos todo pause    start no new job
  kairos todo yes N · no N · say N "TEXT"     answer a job that waits for you
  kairos todo open N               go on in that job's chat  kairos todo watch    follow along
  kairos todo stop N · retry N · rm N · clear`;

export function parseTodo(argv) {
  const out = { verb: 'list', words: [], job: {}, at: null };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith('-')) out.verb = rest.shift();
  while (rest.length) {
    const a = rest.shift(), value = () => { if (!rest.length) throw new KairosError(`${a} needs a value.`); return rest.shift(); };
    if (a === '--') { out.words.push(...rest); break; }
    else if (a === '-h' || a === '--help') out.verb = 'help';
    else if (a === '--done-when') out.job.doneWhen = value();
    else if (a === '--mode') { const v = value(); if (!MODES[v]) throw new KairosError(`--mode is one of ${Object.keys(MODES).join(', ')}.`); out.job.mode = MODES[v]; }
    else if (a === '--effort') out.job.effort = value();
    else if (a === '--dir') out.dir = value();
    else if (a === '--no-check') out.job.check = false;
    else if (a === '--at') out.at = value();
    else if (a.startsWith('--')) throw new KairosError(`Unknown option ${a}. kairos todo --help lists them.`);
    else out.words.push(a);
  }
  return out;
}

/** "23:00" as the next time the clock shows that. */
export function atTime(text, now = new Date()) {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (!m) throw new KairosError('--at takes a time such as 23:00.');
  const at = new Date(now); at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return at.toISOString();
}

const MARK = { queued: ['dim', '○'], running: ['gold', '●'], checking: ['gold', '◐'], waiting: ['orange', '?'], done: ['green', '✓'], attention: ['red', '!'], stopped: ['dim', '■'] };
const WORD = { running: 'working', checking: 'checking the result', waiting: 'waits for you', attention: 'needs you', stopped: 'stopped' };
const minutes = j => { if (!j.startedAt) return ''; const m = Math.round(((j.finishedAt ? Date.parse(j.finishedAt) : Date.now()) - Date.parse(j.startedAt)) / 60_000); return m < 1 ? '<1m' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`; };

export function drawList(state, p, width = 100) {
  const lines = [], c = state.counts, cut = (t, n) => { const s = clean(t).replace(/\s+/g, ' '); return s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s; };
  if (!state.jobs.length) return 'The to-do list is empty. kairos todo add "TASK" adds a job.';
  const total = state.jobs.length, head = [`${c.done} of ${total} done`];
  if (c.waiting) head.push(p.orange(`${c.waiting} waiting for you`));
  if (c.attention) head.push(p.red(`${c.attention} need${c.attention === 1 ? 's' : ''} you`));
  head.push(state.on ? 'running' : state.startAt ? `starts ${new Date(state.startAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : c.queued ? 'not started' : 'finished');
  lines.push(`${p.bold('To do')}  ${head.join(' · ')}`);
  if (state.blocked) lines.push(p.orange(`  ${BLOCKED[state.blocked] ?? state.blocked}`));
  for (const j of state.jobs) {
    const [tone, mark] = MARK[j.status] ?? MARK.queued, word = WORD[j.status];
    lines.push(`${p.dim(String(j.id).padStart(4))} ${p[tone](mark)} ${cut(j.title, width - 34)}${word ? p.dim(`  ${j.held ? 'answered, goes on next' : word}`) : ''}${j.startedAt ? p.dim(`  ${minutes(j)}`) : ''}${j.status === 'queued' && j.mode !== 'manual' ? p.dim(`  ${MODE_WORDS[j.mode]}`) : ''}`);
    const check = j.checks?.at(-1);
    if (j.status === 'waiting' && j.ask && !j.held) {
      lines.push(`       ${p.orange(j.ask.kind === 'question' ? '?' : 'wants to:')} ${cut(j.ask.text, width - 18)}`);
      for (const q of j.ask.questions ?? []) q.options.forEach((o, i) => lines.push(`         ${p.gold(String(i + 1))} ${cut(o, width - 14)}`));
      lines.push(p.dim(j.ask.kind === 'question' ? `       kairos todo say ${j.id} "your answer"` : `       kairos todo yes ${j.id}  ·  no ${j.id}  ·  open ${j.id}`));
    } else if (j.line && ['running', 'checking'].includes(j.status)) lines.push(p.dim(`       ${cut(j.line, width - 9)}`));
    else if (j.status === 'attention') lines.push(p.red(`       ${cut(j.error ?? check?.text ?? '', width - 9)}`));
    else if (j.status === 'done' && check) lines.push(check.result === 'pass' ? p.dim(`       checked: ${cut(check.text || 'fine', width - 18)}`) : p.orange(`       could not be checked: ${cut(check.text, width - 32)}`));
  }
  return lines.join('\n');
}

/** The jobs that have not started, as lines a person can move, delete and add to. */
export function listAsText(jobs) {
  return `${jobs.map(j => `[${j.id}] ${j.title}`).join('\n')}\n\n# The jobs that have not started, in order. Move lines to change the order, delete a line to remove the job,\n# add a line to add one. "kairos todo edit N" changes the full text of a job.\n`;
}
/** What was changed in that text: the order, the jobs that are gone and the new ones, each with the place it was written in. */
export function readListText(text, jobs) {
  const lines = text.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')), rows = [], known = new Set(jobs.map(j => j.id));
  for (const line of lines) { const m = /^\[(\d+)\]/.exec(line); if (m && known.has(m[1])) { if (!rows.some(r => r.id === m[1])) rows.push({ id: m[1] }); } else rows.push({ prompt: line.replace(/^[-*]\s+/, '') }); }
  return { rows, removed: jobs.filter(j => !rows.some(r => r.id === j.id)).map(j => j.id) };
}

const jobText = j => `${j.prompt}\n\n# done when (leave it empty if there is nothing to add):\n${j.doneWhen ?? ''}\n`;
const readJobText = text => { const [prompt, done = ''] = text.split(/^# done when.*$/m); return { prompt: prompt.trim(), doneWhen: done.trim() }; };

/**
 * @param {{api: object, p: object, folder: string, edit: (text:string) => string|null, ensureModel: () => Promise<boolean>, ask: (q:string) => Promise<string>, piped: () => Promise<string>, openChat: (id:string) => Promise<number>, print?: (text:string) => void, interactive: boolean, width?: number}} deps
 */
export async function todoCommand(argv, { api, p, folder, edit, ensureModel, ask, piped, openChat, interactive, print = t => console.log(t), width = 100, until = null }) {
  const { verb, words, job, at, dir } = parseTodo(argv);
  const show = async state => { print(drawList(state ?? await api.get('/api/todo'), p, width)); return 0; };
  const one = () => { const id = words[0]?.replace(/^#/, ''); if (!/^\d+$/.test(id ?? '')) throw new KairosError(`Which job? kairos todo ${verb} N`); return id; };
  const fields = { folder: dir ?? folder, ...job };
  const addAll = async jobs => { const { added } = await api.post('/api/todo', { jobs: jobs.map(j => ({ ...fields, ...j })) }); return added; };
  const changeList = async text => {
    const { jobs } = await api.get('/api/todo'), open = jobs.filter(j => j.status === 'queued');
    const { rows, removed } = readListText(text, open);
    const fresh = rows.filter(r => r.prompt); const added = fresh.length ? await addAll(fresh.map(r => ({ prompt: r.prompt }))) : [];
    for (const id of removed) await api.remove(`/api/todo/${id}`);
    let n = 0; const ids = rows.map(r => r.id ?? added[n++].id);
    if (ids.length) await api.post('/api/todo/order', { ids });
  };
  switch (verb) {
    case 'help': print(TODO_HELP(p)); return 0;
    case 'list': case 'ls': return show();
    case 'add': {
      const typed = words.join(' ').trim(), lines = typed ? [typed] : (await piped()).split('\n').map(l => l.trim().replace(/^([-*]|\d+[.)])\s+/, '')).filter(Boolean);
      if (!lines.length) { const text = interactive ? edit('') : null; if (text) lines.push(text); }
      if (!lines.length) throw new KairosError('Say what should be done: kairos todo add "TASK"');
      const added = await addAll(lines.map(prompt => ({ prompt })));
      print(`${p.green('✓')} added ${added.map(j => `#${j.id}`).join(' ')}`); return show();
    }
    case 'split': {
      const goal = words.join(' ').trim() || (await piped()).trim(); if (!goal) throw new KairosError('Say what the goal is: kairos todo split "BIG GOAL"');
      if (!await ensureModel()) return 1;
      print(p.dim('cutting it into jobs…'));
      const { jobs } = await api.post('/api/todo/split', { goal, folder: fields.folder });
      jobs.forEach((j, i) => print(`${p.gold(String(i + 1).padStart(3))} ${p.bold(clean(j.title || j.prompt).slice(0, 80))}\n    ${p.dim(clean(j.prompt).replace(/\s+/g, ' ').slice(0, 300))}${j.doneWhen ? p.dim(`\n    done when: ${clean(j.doneWhen).slice(0, 200)}`) : ''}`));
      if (!interactive || !/^(|y|yes)$/i.test((await ask(`Add ${jobs.length === 1 ? 'this job' : `these ${jobs.length} jobs`}? ${p.dim('[Y/n]')} `)).trim())) { print(p.dim('Nothing was added.')); return 0; }
      await addAll(jobs); return show();
    }
    case 'edit': {
      const { jobs } = await api.get('/api/todo');
      if (words.length) {
        const found = jobs.find(j => j.id === one()); if (!found) throw new KairosError(`There is no job ${words[0]}.`);
        const text = edit(jobText(found)); if (text === null) return 0;
        await api.patch(`/api/todo/${found.id}`, { ...readJobText(text), ...job });
      } else { const text = edit(listAsText(jobs.filter(j => j.status === 'queued'))); if (text === null) return 0; await changeList(text); }
      return show();
    }
    case 'start': if (!at && !await ensureModel()) return 1; return show(await api.post('/api/todo/start', { at: at ? atTime(at) : null }));
    case 'pause': return show(await api.post('/api/todo/pause'));
    case 'clear': return show(await api.post('/api/todo/clear'));
    case 'yes': case 'no': return show(await api.post(`/api/todo/${one()}/answer`, { yes: verb === 'yes' }));
    case 'say': { const text = words.slice(1).join(' ').trim(); if (!text) throw new KairosError('kairos todo say N "your answer"'); return show(await api.post(`/api/todo/${one()}/answer`, { yes: true, text })); }
    case 'stop': case 'retry': return show(await api.post(`/api/todo/${one()}/${verb}`));
    case 'rm': case 'remove': for (const id of words.length ? words : [one()]) await api.remove(`/api/todo/${id.replace(/^#/, '')}`); return show();
    case 'open': { const id = one(), found = (await api.get('/api/todo')).jobs.find(j => j.id === id); if (!found?.chatId) throw new KairosError('That job has no chat yet.'); return openChat(found.chatId); }
    case 'watch': {
      let last = '';
      for (;;) {
        const state = await api.get('/api/todo'), text = drawList(state, p, width);
        if (text !== last) { print(`${interactive ? '\x1b[2J\x1b[H' : ''}${text}${interactive ? `\n\n${p.dim('Ctrl+C leaves; the jobs go on')}` : ''}`); last = text; }
        if (until?.(state) || (!interactive && !state.on && !state.startAt)) return 0;
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    default: throw new KairosError(`There is no "kairos todo ${verb}". kairos todo --help lists them.`);
  }
}
