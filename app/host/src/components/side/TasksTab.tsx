import { useState } from 'react';
import { api } from '../../lib/client';
import { navigate } from '../../lib/router';
import { go, selectSession } from '../../lib/store';
import { say } from '../../lib/say';
import { spent, useTodo, type TodoJob } from '../../lib/todo';
import { useSideEvent } from '../../lib/side';
import { useDownloads } from '../../lib/files';
import { Btn, ErrorNotice, Icon, IconBtn } from '../ui';

/** What runs in the background: the to-do list (answer a job that waits, here), downloads, the project's apps and the terminals. */
const WORD: Record<TodoJob['status'], string> = { queued: 'next', running: 'working', checking: 'checking', waiting: 'waits for you', done: 'done', attention: 'needs you', stopped: 'stopped' };

export function TasksTab() {
  const { list, setList } = useTodo(), downloads = useDownloads(), [terms, setTerms] = useState<{ id: string; title: string; running: boolean }[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useSideEvent(() => { void api.get<{ terminals: { id: string; title: string; running: boolean }[] }>('/api/side/terminals').then(r => setTerms(r.terminals), () => {}); }, [], { what: 'terminals' });
  const act = (work: () => Promise<unknown>) => { setBusy(true); setError(''); void work().then(() => api.get('/api/todo')).then(l => setList(l as never), e => setError(String(e?.message ?? e))).finally(() => setBusy(false)); };
  const jobs = (list?.jobs ?? []).filter(j => j.status !== 'done' && j.status !== 'stopped').concat((list?.jobs ?? []).filter(j => j.status === 'done').slice(-3));
  const moving = downloads.items.filter(i => ['running', 'verifying', 'queued', 'paused'].includes(i.state));
  return <div className="side-bg">
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    <section><header className="side-bar"><h3 className="side-h">{say('To do')}</h3><span className="side-sub">{list ? say('{0} of {1} done', [list.counts.done, list.jobs.length]) : ''}</span><span className="spacer"/>
      {list && !list.on && list.counts.queued ? <Btn size="sm" icon="play" disabled={busy} onClick={() => act(() => api.post('/api/todo/start'))}>Start</Btn> : null}
      <IconBtn name="expand" size={15} title={say('Open the to-do list')} onClick={() => navigate('tasks')}/></header>
      <ul className="side-jobs">{jobs.map(j => <li key={j.id} data-status={j.status}>
        <div className="side-job__head"><span className="side-job__dot" aria-hidden="true"/><span className="side-job__title">{j.title}</span><span className="side-sub">{say(WORD[j.status])}{j.startedAt ? ` · ${spent(j)}` : ''}</span>{j.chatId ? <IconBtn name="chat" size={14} title={say('Open its chat')} onClick={() => { selectSession(j.chatId!); go('chat', j.chatId!); }}/> : null}</div>
        {j.status === 'waiting' && j.ask && !j.held ? <div className="side-ask"><p>{j.ask.kind === 'question' ? j.ask.text : say('It wants to: {0}', [j.ask.text])}</p>
          {j.ask.kind === 'approval' ? <div className="side-bar"><Btn size="sm" variant="primary" icon="check" disabled={busy} onClick={() => act(() => api.post(`/api/todo/${j.id}/answer`, { yes: true }))}>Allow</Btn><Btn size="sm" disabled={busy} onClick={() => act(() => api.post(`/api/todo/${j.id}/answer`, { yes: false }))}>Do not allow</Btn></div>
            : <Btn size="sm" onClick={() => navigate('tasks')}>Answer it</Btn>}</div> : j.line && (j.status === 'running' || j.status === 'checking') ? <p className="side-sub side-job__line">{j.line}</p> : j.status === 'attention' ? <p className="side-sub side-sub--warn side-job__line">{j.error}</p> : null}
      </li>)}{!jobs.length ? <li className="side-sub side-pad">{say('The to-do list is empty.')}</li> : null}</ul></section>
    {moving.length ? <section><h3 className="side-h">{say('Downloads')}</h3><ul className="side-jobs">{moving.map(d => <li key={d.id}><div className="side-job__head"><Icon name="download" size={14}/><span className="side-job__title">{d.title}</span><span className="side-sub">{d.state === 'paused' ? say('paused') : `${d.percent}%`}</span></div></li>)}</ul></section> : null}
    {terms.length ? <section><h3 className="side-h">{say('Terminals')}</h3><ul className="side-jobs">{terms.map(t => <li key={t.id}><div className="side-job__head"><Icon name="terminal" size={14}/><span className="side-job__title">{t.title}</span><span className="side-sub">{t.running ? say('open') : say('ended')}</span></div></li>)}</ul></section> : null}
  </div>;
}
