import { useState } from 'react';
import { api } from '../../lib/client';
import { say } from '../../lib/say';
import { useSideEvent, when } from '../../lib/side';
import { Btn, ErrorNotice, Icon, IconBtn } from '../ui';

/**
 * The secrets vault: keys and passwords the agent uses by name, never sees. A value goes in here once and never comes back out, not even to this
 * page. Each secret works only on the sites named for it.
 * A login (server/site-logins.mjs) is a secret with a user name: Kairos signs in to its site by itself in its browser, ticks "remember me",
 * and the browser keeps the sign-in across restarts.
 */
interface Login { username: string; auto: boolean; remember: boolean }
interface Secret { name: string; sites: string[]; note: string; created: string; used: string | null; uses: number; login?: Login }
type Kind = 'secret' | 'login';
const EMPTY = { name: '', value: '', sites: '', note: '', username: '', auto: true, remember: true };

export function VaultTab() {
  const [list, setList] = useState<Secret[] | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [adding, setAdding] = useState<Kind | null>(null), [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const load = () => { void api.get<{ secrets: Secret[] }>('/api/vault').then(r => setList(r.secrets), e => setError(String(e?.message ?? e))); };
  useSideEvent(load, []);
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); load(); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); } };
  const reset = () => { setForm(EMPTY); setAdding(null); setEditing(null); };
  const editingSecret = list?.find(s => s.name === editing);
  const kind: Kind | null = editingSecret ? (editingSecret.login ? 'login' : 'secret') : adding;
  const login = kind === 'login' ? { username: form.username, auto: form.auto, remember: form.remember } : undefined;
  const submit = () => act(() => editingSecret
    ? api.patch(`/api/vault/${encodeURIComponent(editingSecret.name)}`, { sites: form.sites, note: form.note, ...(form.value ? { value: form.value } : {}), ...(login ? { login } : {}) })
    : api.post('/api/vault', { name: form.name, value: form.value, sites: form.sites, note: form.note, ...(login ? { login } : {}) })).then(ok => { if (ok) reset(); });
  return <div className="side-vault">
    <p className="side-note"><Icon name="shield" size={14}/>{say('The agent uses these by name, only on their sites, and never sees them. Kairos takes them out of everything that comes back. Windows protects the key for your account.')}</p>
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {kind ? <form className="side-form" autoComplete="off" onSubmit={e => { e.preventDefault(); void submit(); }}>
      {editingSecret ? <strong>{editingSecret.name}</strong> : <label><span>{say('Name')}</span><input className="st-input" required maxLength={64} placeholder={kind === 'login' ? 'printify' : 'hetzner'} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></label>}
      {kind === 'login' ? <label><span>{say('User name or e-mail')}</span><input className="st-input" required autoComplete="off" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })}/></label> : null}
      <label><span>{editingSecret ? say(kind === 'login' ? 'New password (leave empty to keep it)' : 'New value (leave empty to keep it)') : say(kind === 'login' ? 'Password' : 'Value')}</span><input className="st-input" type="password" autoComplete="new-password" required={!editingSecret} value={form.value} onChange={e => setForm({ ...form, value: e.target.value })}/></label>
      <label><span>{say(kind === 'login' ? 'Site (and its sign-in address, if it is another)' : 'Sites it may be used on')}</span><input className="st-input" required placeholder={kind === 'login' ? 'printify.com' : 'api.hetzner.cloud, console.hetzner.cloud'} value={form.sites} onChange={e => setForm({ ...form, sites: e.target.value })}/></label>
      {kind === 'login' ? <>
        <label className="side-check"><input type="checkbox" checked={form.auto} onChange={e => setForm({ ...form, auto: e.target.checked })}/><span>{say('Sign in by itself when the sign-in page opens')}</span></label>
        <label className="side-check"><input type="checkbox" checked={form.remember} onChange={e => setForm({ ...form, remember: e.target.checked })}/><span>{say('Tick "remember me"')}</span></label>
      </> : null}
      <label><span>{say('Note (optional)')}</span><input className="st-input" maxLength={300} placeholder={say('What it is for')} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })}/></label>
      <div className="side-bar side-bar--flat"><span className="spacer"/><Btn size="sm" onClick={reset}>Cancel</Btn><Btn size="sm" type="submit" variant="primary" disabled={busy}>{editingSecret ? 'Save' : kind === 'login' ? 'Add login' : 'Add secret'}</Btn></div>
    </form> : <div className="side-bar"><Btn size="sm" icon="plus" onClick={() => { reset(); setAdding('login'); }}>Add a login</Btn><Btn size="sm" icon="plus" onClick={() => { reset(); setAdding('secret'); }}>Add a secret</Btn></div>}
    <ul className="side-secrets">{list?.map(s => <li key={s.name}>
      <Icon name={s.login ? 'globe' : 'shield'} size={15}/><div><strong>{s.name}</strong>
        <p className="side-sub">{s.login ? say('Login {0} for {1}', [s.login.username, s.sites.join(', ')]) : s.sites.join(', ')}</p>
        <p className="side-sub">{[s.login ? (s.login.auto ? say('signs in by itself') : say('signs in when asked')) : null, s.note, s.uses ? say('used {0} times, last {1}', [s.uses, when(s.used!)]) : say('not used yet')].filter(Boolean).join(' · ')}</p></div>
      <IconBtn name="pencil" size={14} title={say('Change {0}', [s.name])} onClick={() => { setAdding(null); setEditing(s.name); setForm({ ...EMPTY, name: s.name, sites: s.sites.join(', '), note: s.note, ...(s.login ? { username: s.login.username, auto: s.login.auto, remember: s.login.remember } : {}) }); }}/>
      <IconBtn name="trash" size={14} title={say('Remove {0}', [s.name])} disabled={busy} onClick={() => { if (window.confirm(say('Remove the secret "{0}"? Kairos forgets its value.', [s.name]))) void act(() => api.del(`/api/vault/${encodeURIComponent(s.name)}`)); }}/>
    </li>)}{list && !list.length ? <li className="side-sub side-pad">{say('No secrets yet.')}</li> : null}</ul>
  </div>;
}
