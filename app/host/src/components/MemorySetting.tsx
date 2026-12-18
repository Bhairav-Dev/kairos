import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import { say } from '../lib/say';
import { Btn, Select } from './ui';

interface Part { id: string; label: string; license: string; size: number; state: 'ready' | 'missing' | 'setting-up' | 'unavailable' }
interface Status {
  chats: number; passages: number; waiting: number; recall: boolean; indexing: boolean; error: string | null;
  parts: { ready: boolean; parts: Part[]; missingBytes: number; setup: { part: string; file: string; done: number; total: number } | null; copied: { file: string; from: string }[]; error: string | null };
}

const mb = (n: number) => `${Math.round(n / 1e6)} MB`;

/**
 * Settings > Context and memory > Memory (server/memory/, docs/MEMORY.md): every chat is kept and searchable by words and by meaning;
 * matching earlier chats are added to each message. The same as `kairos memory`.
 */
export function MemorySetting() {
  const [s, setS] = useState<Status | null>(null), [problem, setProblem] = useState('');
  const load = () => api.get<Status>('/api/recall/status').then(x => { setS(x); setProblem(''); }).catch(e => setProblem(e instanceof Error ? e.message : String(e)));
  useEffect(() => { void load(); const t = setInterval(() => void load(), 3000); return () => clearInterval(t); }, []);
  if (!s) return <span className="xs muted">{problem || say('Loading…')}</span>;
  const act = (p: Promise<Status>) => void p.then(x => { setS(x); setProblem(''); }).catch(e => setProblem(e instanceof Error ? e.message : String(e)));
  const missing = s.parts.parts.filter(p => p.state !== 'ready');
  return <span className="stack">
    <span className="xs muted">{say('Kairos keeps every chat and can search all of them, by words and by meaning, on this computer. Nothing leaves it.')}</span>
    <span className="small">{say('{0} chats, {1} passages kept.', [s.chats, s.passages])}{s.waiting ? ` ${say('{0} not searchable by meaning yet: they are added while no chat is working.', [s.waiting])}` : ''}</span>
    {s.parts.ready ? <span className="xs muted">{say('Set up: search by words and by meaning, with re-ranking.')}</span> : <>
      <span className="xs">{say('Not set up yet: searching by words only.')}</span>
      {missing.map(p => <span key={p.id} className="xs muted">· {p.label} — {mb(p.size)}, {p.license}{p.state === 'setting-up' ? ` (${say('setting up')})` : ''}</span>)}
      {s.parts.setup
        ? <span className="xs">{say('Setting up {0}: {1} of {2}', [s.parts.setup.file, mb(s.parts.setup.done), mb(s.parts.setup.total)])} <Btn size="sm" onClick={() => act(api.post<Status>('/api/recall/stop', {}))}>{say('Stop')}</Btn></span>
        : <Btn size="sm" onClick={() => act(api.post<Status>('/api/recall/setup', {}))}>{say('Set up memory (up to {0})', [mb(s.parts.missingBytes)])}</Btn>}
      <span className="xs muted">{say('Files already on this computer with the same checksum (in your model folders) are copied instead of downloaded.')}</span>
    </>}
    {s.parts.copied?.length ? <span className="xs muted">{say('Copied instead of downloaded: {0}', [s.parts.copied.map(c => c.file).join(', ')])}</span> : null}
    <Select ariaLabel={say('Earlier chats in answers')} value={s.recall ? 'on' : 'off'} translateLabels={false}
      options={[{ value: 'on', label: say('Add matching earlier chats to each message') }, { value: 'off', label: say('Only when the agent searches') }]}
      onChange={v => act(api.post<Status>('/api/recall/settings', { recall: v === 'on' }))}/>
    {s.parts.error ? <span className="xs" role="alert">{s.parts.error}</span> : null}
    {s.error ? <span className="xs" role="alert">{s.error}</span> : null}
    {problem ? <span className="xs" role="alert">{problem}</span> : null}
  </span>;
}
