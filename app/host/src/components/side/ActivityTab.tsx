import { useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { go, selectSession } from '../../lib/store';
import { say } from '../../lib/say';
import { useSideEvent, when } from '../../lib/side';
import { Btn, ErrorNotice, Icon, IconBtn, Seg } from '../ui';

/** What the agent did, as a feed (what was refused is easy to find), and every run played back step by step, with what the browser showed. */
interface Step { at: number; tool: string; what: string; outcome: string; asked: boolean; by: 'you' | 'rules' | null; why: string | null; picture?: number }
interface Feed extends Step { t: string; run: string; chatId: string; chat: string }
interface Run { id: string; chatId: string; title: string; mode: string; by: string; startedAt: string; endedAt: string | null; outcome: string | null; steps: number; refused: number; live: boolean; undo: { id: string; files: number } | null }
interface Full extends Omit<Run, 'steps'> { steps: Step[]; text: string; folder: string }
const OUT: Record<string, string> = { done: 'did', failed: 'tried, failed', refused: 'was refused', asks: 'asked you', allowed: 'allowed', running: 'doing' };
const secs = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

function Replay({ id, close }: { id: string; close: () => void }) {
  const [run, setRun] = useState<Full | null>(null), [at, setAt] = useState(0), [play, setPlay] = useState(false), [error, setError] = useState('');
  useEffect(() => { void api.get<Full>(`/api/side/runs/${id}`).then(r => { setRun(r); setAt(0); }, e => setError(String(e?.message ?? e))); }, [id]);
  useEffect(() => { if (!play || !run) return; if (at >= run.steps.length - 1) { setPlay(false); return; } const t = setTimeout(() => setAt(a => a + 1), Math.min(2200, Math.max(500, (run.steps[at + 1].at - run.steps[at].at) / 4))); return () => clearTimeout(t); }, [play, at, run]);
  if (error) return <ErrorNotice message={error}/>;
  if (!run) return null;
  const step = run.steps[at], picture = [...run.steps.slice(0, at + 1)].reverse().find(s => s.picture)?.picture;
  return <section className="side-replay" aria-label={say('Replay of {0}', [run.title])}>
    <header className="side-point__head"><div><strong>{run.title}</strong><p className="side-sub">{[new Date(run.startedAt).toLocaleString(), run.endedAt ? secs(Date.parse(run.endedAt) - Date.parse(run.startedAt)) : say('still running'), say('{0} steps', [run.steps.length]), run.mode].join(' · ')}</p></div><IconBtn name="x" size={15} title="Close" onClick={close}/></header>
    {picture ? <img className="side-replay__img" src={`/api/side/runs/${run.id}/${picture}`} alt={say('What the browser showed')}/> : null}
    {step ? <p className="side-replay__step" data-o={step.outcome}><span className="side-sub">{secs(step.at)}</span> {step.what} <em>{say(OUT[step.outcome] ?? step.outcome)}{step.by === 'you' ? say(' · by you') : step.by === 'rules' ? say(' · by the rules of the mode') : ''}</em>{step.why ? <span className="side-sub"> · {step.why}</span> : null}</p> : <p className="side-sub">{say('This run used no tools.')}</p>}
    <div className="side-replay__ctl">
      <IconBtn name={play ? 'pause' : 'play'} size={16} title={play ? 'Pause' : 'Play'} disabled={run.steps.length < 2} onClick={() => { if (at >= run.steps.length - 1) setAt(0); setPlay(!play); }}/>
      <input type="range" min={0} max={Math.max(0, run.steps.length - 1)} value={at} aria-label={say('Step')} onChange={e => { setPlay(false); setAt(Number(e.target.value)); }}/>
      <span className="side-sub">{run.steps.length ? `${at + 1} / ${run.steps.length}` : ''}</span>
      <Btn size="sm" variant="ghost" icon="chat" onClick={() => { selectSession(run.chatId); go('chat', run.chatId); }}>Chat</Btn>
    </div>
    {run.text ? <details className="side-replay__text"><summary>{say('What it answered')}</summary><p>{run.text.slice(-3000)}</p></details> : null}
  </section>;
}

export function ActivityTab({ chat }: { chat: string | null }) {
  const [view, setView] = useState<'feed' | 'runs'>('feed'), [only, setOnly] = useState<'all' | 'refused' | 'asked'>('all'), [mine, setMine] = useState(false);
  const [feed, setFeed] = useState<Feed[]>([]), [runs, setRuns] = useState<Run[]>([]), [replay, setReplay] = useState<string | null>(null), [error, setError] = useState('');
  const q = `${mine && chat ? `&chat=${encodeURIComponent(chat)}&mine=1` : ''}`;
  useSideEvent(() => {
    if (view === 'feed') void api.get<{ feed: Feed[] }>(`/api/side/feed?days=7${only !== 'all' ? `&only=${only}` : ''}${q}`).then(r => setFeed(r.feed), e => setError(String(e?.message ?? e)));
    else void api.get<{ runs: Run[] }>(`/api/side/runs?x=1${q}`).then(r => setRuns(r.runs), e => setError(String(e?.message ?? e)));
  }, [view, only, mine, chat], { what: 'feed' });
  return <div className="side-activity">
    <div className="side-bar"><Seg ariaLabel={say('Show')} value={view} onChange={setView} options={[{ value: 'feed', label: 'Feed', icon: 'activity' }, { value: 'runs', label: 'Runs', icon: 'replay' }]}/><span className="spacer"/>{chat ? <label className="side-sub side-check"><input type="checkbox" checked={mine} onChange={e => setMine(e.target.checked)}/>{say('This chat')}</label> : null}</div>
    {view === 'feed' ? <div className="side-bar"><Seg ariaLabel={say('Which steps')} value={only} onChange={setOnly} options={[{ value: 'all', label: 'Everything' }, { value: 'refused', label: 'Refused' }, { value: 'asked', label: 'Asked you' }]}/></div> : null}
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {replay ? <Replay id={replay} close={() => setReplay(null)}/> : null}
    {view === 'feed' ? <ol className="side-feed">{feed.map((f, i) => <li key={i} data-o={f.outcome}>
      <span className="side-feed__dot" aria-hidden="true"/>
      <div><p><strong>{f.what || f.tool}</strong> <em>{say(OUT[f.outcome] ?? f.outcome)}{f.by === 'you' ? say(' · by you') : f.by === 'rules' ? say(' · by the rules of the mode') : ''}</em></p>
        {f.why ? <p className="side-sub">{f.why}</p> : null}<p className="side-sub"><button type="button" className="side-link" onClick={() => setReplay(f.run)}>{f.chat}</button> · {when(f.t)}</p></div>
    </li>)}{!feed.length ? <li className="side-sub side-pad">{only === 'refused' ? say('Nothing was refused.') : say('No steps yet.')}</li> : null}</ol>
      : <ol className="side-runs">{runs.map(r => <li key={r.id}><button type="button" className="side-run" data-on={replay === r.id || undefined} onClick={() => setReplay(r.id)}>
        <Icon name={r.live ? 'activity' : r.outcome === 'failed' ? 'warning' : 'replay'} size={15}/><span className="side-run__text"><strong>{r.title}</strong><span className="side-sub">{[when(r.startedAt), say('{0} steps', [r.steps]), r.refused ? say('{0} refused', [r.refused]) : null, r.undo ? say('{0} files changed', [r.undo.files]) : null, r.by !== 'chat' ? r.by : null].filter(Boolean).join(' · ')}</span></span>
      </button></li>)}{!runs.length ? <li className="side-sub side-pad">{say('No runs yet.')}</li> : null}</ol>}
  </div>;
}
