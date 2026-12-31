import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import { say } from '../lib/say';
import { Select } from './ui';

interface View { limit: number | null; running: number; waiting: number; choices: number[] }

/**
 * Settings > General > Conversations at once (server/conversation-limit.mjs). One model answers one request at a time, so conversations
 * working together take turns and each gets slower; over the limit a new one waits its turn and says so.
 */
export function ConversationLimitSetting() {
  const [v, setV] = useState<View | null>(null), [problem, setProblem] = useState('');
  useEffect(() => { void api.get<View>('/api/agent/conversation-limit').then(setV).catch(e => setProblem(e instanceof Error ? e.message : String(e))); }, []);
  if (!v) return <span className="xs muted">{problem || say('Loading…')}</span>;
  const save = (value: string) => void api.post<View>('/api/agent/conversation-limit', { max: value === 'none' ? null : Number(value) }).then(x => { setV(x); setProblem(''); }).catch(e => setProblem(e instanceof Error ? e.message : String(e)));
  return <span className="stack">
    <span className="xs muted">{say('Conversations working at the same time take turns at the model, so each one is slower. Over the limit, a new one waits until another finishes.')}</span>
    <Select ariaLabel={say('Conversations at once')} value={v.limit === null ? 'none' : String(v.limit)} translateLabels={false}
      options={[{ value: 'none', label: say('No limit') }, ...v.choices.map(n => ({ value: String(n), label: n === 1 ? say('1 (one at a time)') : String(n) }))]} onChange={save}/>
    <span className="xs muted">{say('Now: {0} working, {1} waiting.', [v.running, v.waiting])}</span>
    {problem ? <span className="xs" role="alert">{problem}</span> : null}
  </span>;
}
