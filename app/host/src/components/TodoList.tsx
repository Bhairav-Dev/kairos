import '../styles/todo.css';
import { useState, type ReactNode } from 'react';
import { localeTag } from '../lib/i18n';
import { say } from '../lib/say';
import { api } from '../lib/client';
import { postWithFolderFallback } from '../lib/folder-pick';
import { useImeKeys } from '../lib/ime-keys';
import { go, selectSession } from '../lib/store';
import { jobLines, spent, useTodo, type TodoJob, type TodoState } from '../lib/todo';
import { Markdown } from './Markdown';
import { Btn, ErrorNotice, Icon, IconBtn, Select, type IconName } from './ui';

/**
 * The to-do list: jobs the agent works through alone. One column of rows in the order they run; a row opens in place to show the job, what came
 * out and how it was checked. The same list is `kairos todo` in a terminal.
 */
const MODES = [{ value: 'manual', label: 'Ask before changes' }, { value: 'plan', label: 'Look only, change nothing' }, { value: 'bypass', label: 'Full access, never ask' }];
const LOOK: Record<TodoJob['status'], { icon: IconName; word: string }> = {
  queued: { icon: 'clock', word: '' }, running: { icon: 'activity', word: 'Working' }, checking: { icon: 'search', word: 'Checking the result' }, waiting: { icon: 'shield', word: 'Waits for you' },
  done: { icon: 'check', word: 'Done' }, attention: { icon: 'warning', word: 'Needs you' }, stopped: { icon: 'stop', word: 'Stopped' },
};
const BLOCKED = { 'no-model': 'Load a model in Models, and the list starts.', 'no-agent': 'The agent is not ready yet.', chatting: 'Waiting until the chat that is running now has its answer.' };
const folderName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

type Act = (work: () => Promise<unknown>) => Promise<boolean>;
type Draft = { prompt: string; doneWhen: string; folder: string | null; mode: TodoJob['mode']; check: boolean };
async function pickFolder() { const got = await postWithFolderFallback<{ path?: string }>('/api/workspaces/pick') as { path?: string }; return got.path ?? null; }

function Options({ draft, set, act, disabled }: { draft: Draft; set: (d: Draft) => void; act: Act; disabled?: boolean }) {
  return <div className="todo-options">
    <button type="button" className="todo-folder" disabled={disabled} title={draft.folder ?? say('The usual folder for chats')} onClick={() => void act(async () => { const p = await pickFolder(); if (p) set({ ...draft, folder: p }); })}><Icon name="folder" size={15}/><span>{draft.folder ? folderName(draft.folder) : say('Choose a folder')}</span></button>
    {draft.folder ? <IconBtn name="x" size={15} title="Use the usual folder" disabled={disabled} onClick={() => set({ ...draft, folder: null })}/> : null}
    <Select ariaLabel={say('What this job may do')} value={draft.mode} options={MODES} disabled={disabled} onChange={mode => set({ ...draft, mode: mode as Draft['mode'] })}/>
    <label className="todo-check"><input type="checkbox" checked={draft.check} disabled={disabled} onChange={e => set({ ...draft, check: e.target.checked })}/>{say('Check the result')}</label>
  </div>;
}

function Composer({ canSplit, act, busy }: { canSplit: boolean; act: Act; busy: boolean }) {
  const [draft, setDraft] = useState<Draft>({ prompt: '', doneWhen: '', folder: null, mode: 'manual', check: true });
  const [proposal, setProposal] = useState<{ title: string; prompt: string; doneWhen: string; keep: boolean }[] | null>(null);
  const [splitting, setSplitting] = useState(false);
  const ime = useImeKeys();
  const lines = jobLines(draft.prompt), shared = { folder: draft.folder, mode: draft.mode, check: draft.check };
  const add = (jobs: { prompt: string; title?: string; doneWhen?: string }[]) => void act(() => api.post('/api/todo', { jobs: jobs.map(j => ({ ...shared, ...j })) })).then(ok => { if (ok) { setDraft({ ...draft, prompt: '', doneWhen: '' }); setProposal(null); } });
  const split = () => {
    setSplitting(true);
    void act(async () => {
      const r = await api.post<{ jobs: { title?: string; prompt: string; doneWhen?: string }[] }>('/api/todo/split', { goal: draft.prompt, folder: draft.folder });
      setProposal(r.jobs.map(j => ({ title: j.title ?? '', prompt: j.prompt, doneWhen: j.doneWhen ?? '', keep: true })));
    }).finally(() => setSplitting(false));
  };
  const off = busy || splitting;

  if (proposal) {
    const kept = proposal.filter(j => j.keep);
    const change = (i: number, patch: Partial<(typeof proposal)[number]>) => setProposal(proposal.map((j, n) => (n === i ? { ...j, ...patch } : j)));
    return <section className="todo-composer" aria-label={say('Suggested jobs')}>
      <h2 className="todo-composer__title">{say('Is this how you would split it?')}</h2>
      <ol className="todo-proposal">{proposal.map((j, i) => <li key={i} data-off={!j.keep}>
        <label className="todo-check"><input type="checkbox" checked={j.keep} onChange={e => change(i, { keep: e.target.checked })}/><span className="sr-only">{say('Keep job {0}', [i + 1])}</span></label>
        <div><textarea className="st-input todo-text" rows={2} aria-label={say('Job {0}', [i + 1])} value={j.prompt} onChange={e => change(i, { prompt: e.target.value })}/>
          {j.doneWhen ? <p className="todo-sub">{say('Done when: {0}', [j.doneWhen])}</p> : null}</div>
      </li>)}</ol>
      <div className="todo-composer__foot"><Btn size="sm" onClick={() => setProposal(null)} disabled={off}>Back</Btn><span className="spacer"/><Btn size="sm" variant="primary" icon="plus" disabled={off || !kept.length} onClick={() => add(kept)}>{kept.length === 1 ? say('Add 1 job') : say('Add {0} jobs', [kept.length])}</Btn></div>
    </section>;
  }
  return <section className="todo-composer" aria-label={say('New job')}>
    <textarea className="st-input todo-text" rows={2} maxLength={12000} placeholder={say('What should be done? Write one job, or one on each line.')} aria-label={say('What should be done?')} value={draft.prompt} disabled={off} onChange={e => setDraft({ ...draft, prompt: e.target.value })} {...ime.events} onKeyDown={e => { if (ime.owns(e)) return; if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && lines.length) { e.preventDefault(); add([{ prompt: draft.prompt, doneWhen: draft.doneWhen }]); } }}/>
    {draft.prompt.trim() && lines.length < 2 ? <input className="st-input todo-done" placeholder={say('Done when… (optional, the check uses it)')} aria-label={say('Done when')} maxLength={2000} value={draft.doneWhen} disabled={off} onChange={e => setDraft({ ...draft, doneWhen: e.target.value })}/> : null}
    <div className="todo-composer__foot">
      <Options draft={draft} set={setDraft} act={act} disabled={off}/><span className="spacer"/>
      {draft.prompt.trim().length > 40 ? <Btn size="sm" variant="ghost" icon="branch" disabled={off || !canSplit} title={canSplit ? undefined : 'Load a model first'} onClick={split}>{splitting ? 'Splitting it up…' : 'Split into jobs'}</Btn> : null}
      {lines.length > 1 ? <Btn size="sm" disabled={off} onClick={() => add(lines.map(prompt => ({ prompt })))}>{say('Add {0} jobs, one per line', [lines.length])}</Btn> : null}
      <Btn size="sm" variant="primary" icon="plus" disabled={off || !lines.length} onClick={() => add([{ prompt: draft.prompt, doneWhen: draft.doneWhen }])}>Add job</Btn>
    </div>
  </section>;
}

function Ask({ job, act, busy }: { job: TodoJob; act: Act; busy: boolean }) {
  const [text, setText] = useState('');
  const ask = job.ask!, questions = ask.questions ?? [], only = questions.length === 1 ? questions[0] : null;
  const answer = (body: object) => void act(() => api.post(`/api/todo/${job.id}/answer`, body));
  if (job.held) return <p className="todo-sub">{say('You answered. It goes on when the job running now is finished.')}</p>;
  if (ask.kind === 'question') return <div className="todo-ask">
    {questions.map(q => <p key={q.id} className="todo-ask__text">{q.question}</p>)}
    {only?.options.length ? <div className="todo-ask__row">{only.options.map(o => <Btn key={o} size="sm" disabled={busy} onClick={() => answer({ yes: true, text: o })}>{o}</Btn>)}</div> : null}
    <form className="todo-ask__row" onSubmit={e => { e.preventDefault(); if (text.trim()) answer({ yes: true, text }); }}>
      {only ? <input className="st-input" aria-label={say('Your answer')} placeholder={say('Your answer')} value={text} onChange={e => setText(e.target.value)}/>
        : <textarea className="st-input todo-text" rows={questions.length || 2} aria-label={say('Your answers, one on each line')} placeholder={say('Your answers, one on each line')} value={text} onChange={e => setText(e.target.value)}/>}
      <Btn size="sm" type="submit" variant="primary" disabled={busy || !text.trim()}>Answer</Btn>
    </form>
  </div>;
  return <div className="todo-ask">
    <p className="todo-ask__text">{say('It wants to: {0}', [ask.text])}</p>
    {ask.preview && !ask.text.includes(ask.preview) ? <pre className="todo-ask__preview">{ask.preview}</pre> : null}
    <div className="todo-ask__row"><Btn size="sm" variant="primary" icon="check" disabled={busy} onClick={() => answer({ yes: true })}>Allow</Btn><Btn size="sm" disabled={busy} onClick={() => answer({ yes: false })}>Do not allow</Btn></div>
  </div>;
}

function Row({ job, first, last, open, toggle, act, busy, move }: { job: TodoJob; first: boolean; last: boolean; open: boolean; toggle: () => void; act: Act; busy: boolean; move: (by: -1 | 1) => void }) {
  const [edit, setEdit] = useState<Draft | null>(null);
  const look = LOOK[job.status], check = job.checks.at(-1), active = job.status === 'running' || job.status === 'checking', live = active || job.status === 'waiting';
  const post = (action: string) => void act(() => api.post(`/api/todo/${job.id}/${action}`));
  let note: ReactNode = null;
  if (active) note = <p className="todo-sub">{job.line ?? say(job.fixes && job.status === 'running' ? 'Fixing what the check found' : look.word)}</p>;
  else if (job.status === 'attention') note = <p className="todo-sub todo-sub--bad">{job.error}</p>;
  else if (job.status === 'done' && check) note = <p className={`todo-sub${check.result === 'unsure' ? ' todo-sub--warn' : ''}`}>{check.result === 'unsure' ? say('Could not be checked: {0}', [check.text]) : say('Checked: {0}', [check.text || say('fine')])}</p>;
  return <li className="todo-row" data-status={job.status} data-unsure={job.status === 'done' && check?.result === 'unsure'}>
    <div className="todo-row__head">
      <span className="todo-row__mark" title={say(look.word || 'Not started')}><Icon name={job.status === 'done' && check?.result === 'unsure' ? 'info' : look.icon} size={16}/></span>
      <button type="button" className="todo-row__title" aria-expanded={open} onClick={toggle}>{job.title}</button>
      <span className="todo-row__time">{[look.word && job.status !== 'done' ? say(look.word) : '', spent(job)].filter(Boolean).join(' · ')}</span>
      <span className="todo-row__acts">
        {job.status === 'queued' ? <><IconBtn name="arrow-up" size={16} title={say('Move {0} up', [job.title])} disabled={busy || first} onClick={() => move(-1)}/><span className="todo-down"><IconBtn name="arrow-up" size={16} title={say('Move {0} down', [job.title])} disabled={busy || last} onClick={() => move(1)}/></span></> : null}
        {job.chatId ? <IconBtn name="chat" size={16} title={say('Open the chat of {0}', [job.title])} onClick={() => { selectSession(job.chatId!); go('chat', job.chatId!); }}/> : null}
        {live ? <IconBtn name="stop" size={16} title={say('Stop {0}', [job.title])} disabled={busy} onClick={() => post('stop')}/> : job.status === 'attention' || job.status === 'stopped' ? <IconBtn name="refresh" size={16} title={say('Try {0} again', [job.title])} disabled={busy} onClick={() => post('retry')}/> : null}
        {!live ? <IconBtn name="trash" size={16} title={say('Remove {0}', [job.title])} disabled={busy} onClick={() => void act(() => api.del(`/api/todo/${job.id}`))}/> : null}
      </span>
    </div>
    {note}
    {job.status === 'waiting' && job.ask ? <Ask key={job.ask.text} job={job} act={act} busy={busy}/> : null}
    {open ? <div className="todo-detail">
      {edit ? <>
        <textarea className="st-input todo-text" rows={4} maxLength={12000} aria-label={say('What should be done?')} value={edit.prompt} onChange={e => setEdit({ ...edit, prompt: e.target.value })}/>
        <input className="st-input todo-done" maxLength={2000} placeholder={say('Done when… (optional, the check uses it)')} aria-label={say('Done when')} value={edit.doneWhen} onChange={e => setEdit({ ...edit, doneWhen: e.target.value })}/>
        <div className="todo-composer__foot"><Options draft={edit} set={setEdit} act={act} disabled={busy}/><span className="spacer"/><Btn size="sm" onClick={() => setEdit(null)}>Cancel</Btn><Btn size="sm" variant="primary" disabled={busy || !edit.prompt.trim()} onClick={() => void act(() => api.patch(`/api/todo/${job.id}`, edit)).then(ok => { if (ok) setEdit(null); })}>Save</Btn></div>
      </> : <>
        <p className="todo-detail__job">{job.prompt}</p>
        {job.doneWhen ? <p className="todo-sub">{say('Done when: {0}', [job.doneWhen])}</p> : null}
        <p className="todo-sub">{[job.folder, say(MODES.find(m => m.value === job.mode)!.label), job.check ? null : say('Not checked')].filter(Boolean).join(' · ')}</p>
        {job.result ? <div className="todo-result document-markdown"><Markdown text={job.result}/></div> : null}
        {job.checks.length > 1 ? <ul className="todo-checks">{job.checks.map((c, i) => <li key={i}>{say(c.result === 'pass' ? 'Check {0}: passed. {1}' : c.result === 'fail' ? 'Check {0}: not finished. {1}' : 'Check {0}: could not tell. {1}', [i + 1, c.text])}</li>)}</ul> : null}
        {!live ? <div><Btn size="sm" icon="pencil" onClick={() => setEdit({ prompt: job.prompt, doneWhen: job.doneWhen, folder: job.folder, mode: job.mode, check: job.check })}>Edit</Btn></div> : null}
      </>}
    </div> : null}
  </li>;
}

function summary(list: TodoState) {
  const c = list.counts, parts = [say('{0} of {1} done', [c.done, list.jobs.length])];
  if (c.waiting) parts.push(c.waiting === 1 ? say('1 waits for you') : say('{0} wait for you', [c.waiting]));
  if (c.attention) parts.push(c.attention === 1 ? say('1 needs you') : say('{0} need you', [c.attention]));
  if (list.startAt) parts.push(say('Starts {0}', [new Date(list.startAt).toLocaleString(localeTag(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })]));
  return parts.join(' · ');
}

export function TodoList({ canRun }: { canRun: boolean }) {
  const { list, error, setList } = useTodo();
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [open, setOpen] = useState<string | null>(null), [later, setLater] = useState<string | null>(null);
  const act: Act = async work => {
    setBusy(true); setProblem('');
    try { await work(); setList(await api.get<TodoState>('/api/todo')); return true; }
    catch (e) { setProblem(e instanceof Error ? e.message : String(e)); return false; }
    finally { setBusy(false); }
  };
  if (!list) return error ? <ErrorNotice message={error}/> : <p className="muted">{say('Loading the list…')}</p>;
  const queued = list.jobs.filter(j => j.status === 'queued'), finished = list.counts.done + list.counts.stopped;
  const move = (job: TodoJob, by: -1 | 1) => { const ids = queued.map(j => j.id), at = ids.indexOf(job.id); [ids[at], ids[at + by]] = [ids[at + by], ids[at]]; void act(() => api.post('/api/todo/order', { ids })); };
  const startLater = (clock: string) => {
    const [h, m] = clock.split(':').map(Number), at = new Date(); at.setHours(h, m, 0, 0);
    if (at <= new Date()) at.setDate(at.getDate() + 1);
    void act(() => api.post('/api/todo/start', { at: at.toISOString() })).then(ok => { if (ok) setLater(null); });
  };
  let control: ReactNode = null;
  if (list.startAt || (list.on && (queued.length || list.counts.running))) control = <Btn size="sm" icon="pause" disabled={busy} onClick={() => void act(() => api.post('/api/todo/pause'))}>{list.startAt ? 'Cancel start' : 'Pause after this job'}</Btn>;
  else if (queued.length && later !== null) control = <form className="todo-later" onSubmit={e => { e.preventDefault(); if (later) startLater(later); }}><input type="time" className="st-input" aria-label={say('Start at')} required value={later} onChange={e => setLater(e.target.value)}/><Btn size="sm" type="submit" variant="primary" disabled={busy || !later}>Set</Btn><IconBtn name="x" size={16} title="Cancel" onClick={() => setLater(null)}/></form>;
  else if (queued.length) control = <><Btn size="sm" variant="ghost" icon="clock" disabled={busy} onClick={() => setLater('23:00')}>Start later</Btn><Btn size="sm" variant="primary" icon="play" disabled={busy} onClick={() => void act(() => api.post('/api/todo/start'))}>Start</Btn></>;
  return <div className="todo">
    <Composer canSplit={canRun} act={act} busy={busy}/>
    {problem ? <ErrorNotice message={problem} onDismiss={() => setProblem('')}/> : null}
    {list.jobs.length ? <>
      <div className="todo-bar">
        <p className="todo-bar__sum" role="status">{summary(list)}</p><span className="spacer"/>
        {finished ? <Btn size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => api.post('/api/todo/clear'))}>Clear finished</Btn> : null}
        {control}
      </div>
      {list.blocked ? <p className="todo-blocked"><Icon name="info" size={15}/>{say(BLOCKED[list.blocked])}</p> : null}
      <ol className="todo-rows">{list.jobs.map(job => <Row key={job.id} job={job} first={queued[0] === job} last={queued.at(-1) === job} open={open === job.id} toggle={() => setOpen(open === job.id ? null : job.id)} act={act} busy={busy} move={by => move(job, by)}/>)}</ol>
    </> : <div className="todo-empty"><h2 className="h3">{say('Nothing on the list yet')}</h2><p>{say('Add a few jobs and press Start. They run one after another, each in its own chat. A second look checks every result, and a job that needs your yes waits while the next one goes on.')}</p></div>}
  </div>;
}
