import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import { say } from '../lib/say';
import { Select } from './ui';

interface HelperView {
  settings: { mode: 'off' | 'local' | 'online'; connectionId: string | null; modelId: string | null; perJob: number; perDay: number; priceIn: number | null; priceOut: number | null };
  connection: { id: string; name: string } | null;
  online: { reachable: boolean | null; checkedAt: string | null } | null;
  spent: { today: number; running: { job: string; spent: number }[] };
  reportsCost: boolean;
  recent: { at: string; model: string; tokensIn: number; tokensOut: number; cost: number; how: string }[];
  connections: { id: string; name: string; models: { id: string; name: string }[] }[];
}

const dollars = (n: number) => `$${n.toFixed(n < 0.01 && n > 0 ? 4 : 2)}`;

/**
 * Settings > General > Helpers: Off, This computer, or Online on one model of a connection, with limits on money per job and per day
 * (server/helpers-online.mjs). Off leaves the helper tools out of the assistant altogether.
 */
export function HelpersSetting() {
  const [v, setV] = useState<HelperView | null>(null), [problem, setProblem] = useState('');
  const [limits, setLimits] = useState({ perJob: '', perDay: '', priceIn: '', priceOut: '' });
  const read = () => api.get<HelperView>('/api/helpers').then(x => { setV(x); setLimits({ perJob: String(x.settings.perJob), perDay: String(x.settings.perDay), priceIn: x.settings.priceIn === null ? '' : String(x.settings.priceIn), priceOut: x.settings.priceOut === null ? '' : String(x.settings.priceOut) }); }).catch(e => setProblem(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    void read();
    const on = () => void read();
    window.addEventListener('strata:helpers', on);
    return () => window.removeEventListener('strata:helpers', on);
  }, []);
  if (!v) return <span className="xs muted">{problem || say('Loading…')}</span>;
  const s = v.settings, connection = v.connections.find(c => c.id === s.connectionId) ?? null;
  const save = async (patch: Record<string, unknown>) => {
    try { setProblem(''); const next = await api.patch<HelperView>('/api/helpers', patch); setV(next); }
    catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  };
  const firstOnline = () => { const c = connection ?? v.connections[0]; return c ? { connectionId: c.id, modelId: s.modelId && c.models.some(m => m.id === s.modelId) ? s.modelId : c.models[0]?.id ?? null } : null; };
  return <span className="stack helpers-setting">
    <span className="xs muted">{say('Off leaves them out; This computer runs them on the local model; Online runs them on one model of a connection, with limits on money per job and per day.')}</span>
    <Select ariaLabel={say('Helpers')} value={s.mode} options={[{ value: 'off', label: say('Off') }, { value: 'local', label: say('This computer') }, { value: 'online', label: say('Online'), disabled: !v.connections.length }]}
      onChange={mode => void save(mode === 'online' ? { mode, ...(firstOnline() ?? {}) } : { mode })}/>
    {!v.connections.length ? <span className="xs muted">{say('Online needs a connection: add OpenRouter or Experiential Labs in Settings > Models.')}</span> : null}
    {s.mode === 'online' ? <>
      <span className="row gap-sm">
        <Select ariaLabel={say('Connection')} value={s.connectionId ?? ''} options={v.connections.map(c => ({ value: c.id, label: c.name }))} onChange={id => { const c = v.connections.find(x => x.id === id); void save({ connectionId: id, modelId: c?.models[0]?.id ?? null }); }}/>
        <Select ariaLabel={say('Model')} value={s.modelId ?? ''} options={(connection?.models ?? []).map(m => ({ value: m.id, label: m.name }))} onChange={modelId => void save({ modelId })}/>
      </span>
      <span className="row gap-sm xs">
        <label>{say('Limit per job $')} <input className="st-input helpers-num" inputMode="decimal" value={limits.perJob} onChange={e => setLimits({ ...limits, perJob: e.target.value })} onBlur={() => void save({ perJob: limits.perJob })}/></label>
        <label>{say('per day $')} <input className="st-input helpers-num" inputMode="decimal" value={limits.perDay} onChange={e => setLimits({ ...limits, perDay: e.target.value })} onBlur={() => void save({ perDay: limits.perDay })}/></label>
      </span>
      {!v.reportsCost || s.priceIn !== null ? <span className="row gap-sm xs">
        <label>{say('Price per million tokens in $')} <input className="st-input helpers-num" inputMode="decimal" value={limits.priceIn} placeholder={say('needed')} onChange={e => setLimits({ ...limits, priceIn: e.target.value })} onBlur={() => void save({ priceIn: limits.priceIn })}/></label>
        <label>{say('out $')} <input className="st-input helpers-num" inputMode="decimal" value={limits.priceOut} onChange={e => setLimits({ ...limits, priceOut: e.target.value })} onBlur={() => void save({ priceOut: limits.priceOut })}/></label>
      </span> : <span className="xs muted">{say('{0} reports what each answer cost.', [v.connection?.name ?? ''])}</span>}
      <span className="xs muted">
        {v.online?.reachable === false ? say('No internet connection to {0}: online helpers are off until it answers again.', [v.connection?.name ?? '']) : v.online?.reachable ? say('{0} answers.', [v.connection?.name ?? '']) : say('Not checked yet.')}
        {' '}{say('Spent today: {0} of {1}.', [dollars(v.spent.today), dollars(s.perDay)])}
      </span>
      <span className="xs muted">{say('What leaves this computer: the task the assistant writes for the helper and whatever the helper reads with its tools. Vault secrets never do.')}</span>
    </> : null}
    {problem ? <span className="xs" role="alert">{problem}</span> : null}
  </span>;
}
