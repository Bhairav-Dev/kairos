import { useState } from 'react';
import { api } from '../../lib/client';
import { say } from '../../lib/say';
import { useSideEvent, when } from '../../lib/side';
import { Btn, ErrorNotice, Icon, IconBtn } from '../ui';

/**
 * The secrets vault: keys and passwords the agent uses by name, never sees. A value goes in here once and never comes back out, not even to this
 * page. Each secret works only on the sites named for it.
 */
interface Secret { name: string; sites: string[]; note: string; created: string; used: string | null; uses: number }

export function VaultTab() {
  const [list, setList] = useState<Secret[] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [adding, setAdding] = useState(false), [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', value: '', sites: '', note: '' });
  const load = () => { void api.get<{ secrets: Secret[] }>('/api/vault').then(r => setList(r.secrets), e => setError(String(e?.message ?? e))); };
  useSideEvent(load, []);
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); load(); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); } };
  const reset = () => { setForm({ name: '', value: '', sites: '', note: '' }); setAdding(false); setEditing(null); };
  const editingSecret = list?.find(s => s.name === editing);
  return <div className="side-vault">
    <p className="side-note"><Icon name="shield" size={14}/>{say('The agent uses these by name, only on their sites, and never sees them. Kairos takes them out of everything that comes back. Windows protects the key for your account.')}</p>
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {adding || editingSecret ? <form className="side-form" autoComplete="off" onSubmit={e => { e.preventDefault(); void act(() => (editingSecret ? api.patch(`/api/vault/${encodeURIComponent(editingSecret.name)}`, { sites: form.sites, note: form.note, ...(form.value ? { value: form.value } : {}) }) : api.post('/api/vault', form))).then(ok => { if (ok) reset(); }); }}>
      {editingSecret ? <strong>{editingSecret.name}</strong> : <label><span>{say('Name')}</span><input className="st-input" required maxLength={64} placeholder="hetzner" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></label>}
      <label><span>{editingSecret ? say('New value (leave empty to keep it)') : say('Value')}</span><input className="st-input" type="password" autoComplete="new-password" required={!editingSecret} value={form.value} onChange={e => setForm({ ...form, value: e.target.value })}/></label>
      <label><span>{say('Sites it may be used on')}</span><input className="st-input" required placeholder="api.hetzner.cloud, console.hetzner.cloud" value={form.sites} onChange={e => setForm({ ...form, sites: e.target.value })}/></label>
      <label><span>{say('Note (optional)')}</span><input className="st-input" maxLength={300} placeholder={say('What it is for')} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })}/></label>
      <div className="side-bar side-bar--flat"><span className="spacer"/><Btn size="sm" onClick={reset}>Cancel</Btn><Btn size="sm" type="submit" variant="primary" disabled={busy}>{editingSecret ? 'Save' : 'Add secret'}</Btn></div>
    </form> : <div className="side-bar"><Btn size="sm" icon="plus" onClick={() => { reset(); setAdding(true); }}>Add a secret</Btn></div>}
    <ul className="side-secrets">{list?.map(s => <li key={s.name}>
      <Icon name="shield" size={15}/><div><strong>{s.name}</strong><p className="side-sub">{s.sites.join(', ')}</p><p className="side-sub">{[s.note, s.uses ? say('used {0} times, last {1}', [s.uses, when(s.used!)]) : say('not used yet')].filter(Boolean).join(' · ')}</p></div>
      <IconBtn name="pencil" size={14} title={say('Change {0}', [s.name])} onClick={() => { setAdding(false); setEditing(s.name); setForm({ name: s.name, value: '', sites: s.sites.join(', '), note: s.note }); }}/>
      <IconBtn name="trash" size={14} title={say('Remove {0}', [s.name])} disabled={busy} onClick={() => { if (window.confirm(say('Remove the secret "{0}"? Kairos forgets its value.', [s.name]))) void act(() => api.del(`/api/vault/${encodeURIComponent(s.name)}`)); }}/>
    </li>)}{list && !list.length ? <li className="side-sub side-pad">{say('No secrets yet.')}</li> : null}</ul>
  </div>;
}
