import { useState } from 'react';
import { api } from '../../lib/client';
import { go, selectSession } from '../../lib/store';
import { useImeKeys } from '../../lib/ime-keys';
import { say } from '../../lib/say';
import { useSideEvent, when } from '../../lib/side';
import { Btn, ErrorNotice, Icon, IconBtn, Seg } from '../ui';

/**
 * What Kairos knows (server/memory/, docs/MEMORY.md): about you, page by page, what is still open, and what changed lately. Every line can be
 * corrected, pinned, marked done or forgotten, and every change undone. The same as `kairos memory` and the pages in Documents\KairosData\Memory.
 */
interface Fact { id: number; kind: string; type: string; subject: string; text: string; at: string | null; due: string | null; state: string; pinned: boolean; unsure: boolean; by: string; chat: string | null; quote: string | null; was?: { id: number; text: string; at: string | null } }
interface Change { id: number; at: string; what: string; undone: boolean; subject: string | null; text: string; was: string | null }
interface Note { id: string; title: string; text: string }
interface View { you: string; facts: Fact[]; changes: Change[]; notes: Note[]; folder: string | null; learner: { on: boolean; reading: string | null; waiting: number; held: string | null; error: string | null } | null }
type Show = 'you' | 'pages' | 'open' | 'changes';

function Row({ f, act, busy }: { f: Fact; act: (verb: string, body: object) => Promise<boolean>; busy: boolean }) {
  const [edit, setEdit] = useState<string | null>(null), ime = useImeKeys();
  if (edit !== null) return <li className="side-known"><form className="side-known__edit" onSubmit={e => { e.preventDefault(); void act('fix', { id: f.id, text: edit }).then(ok => { if (ok) setEdit(null); }); }}>
    <textarea className="st-input" rows={3} autoFocus aria-label={say('What it should say')} value={edit} onChange={e => setEdit(e.target.value)} {...ime.events} onKeyDown={e => { if (ime.owns(e)) return; if (e.key === 'Escape') setEdit(null); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}/>
    <div className="side-bar side-bar--flat"><span className="spacer"/><Btn size="sm" onClick={() => setEdit(null)}>Cancel</Btn><Btn size="sm" type="submit" variant="primary" disabled={busy || !edit.trim()}>Save</Btn></div></form></li>;
  return <li className="side-known" data-past={f.state === 'past' || undefined}>
    <div className="side-known__text"><p>{f.pinned ? <Icon name="pin" size={13}/> : null} {f.text}</p>
      <p className="side-sub">{[f.due ? say('due {0}', [f.due]) : null, f.by === 'you' ? say('your word') : null, f.at ? when(f.at) : null].filter(Boolean).join(' · ')}
        {f.chat ? <> · <button type="button" className="side-link" title={f.quote ? say('You said: {0}', [f.quote]) : undefined} onClick={() => { selectSession(f.chat!); go('chat', f.chat!); }}>{say('the chat')}</button></> : null}</p></div>
    {f.state === 'current' ? <>
      {f.kind === 'todo' || f.due ? <IconBtn name="check" size={14} title={say('This is done')} disabled={busy} onClick={() => void act('done', { id: f.id })}/> : null}
      <IconBtn name="pin" size={14} title={f.pinned ? say('Unpin') : say('Pin: never changed by Kairos')} disabled={busy} onClick={() => void act('pin', { id: f.id, on: !f.pinned })}/>
      <IconBtn name="pencil" size={14} title={say('Correct')} disabled={busy} onClick={() => setEdit(f.text)}/></> : null}
    <IconBtn name="trash" size={14} title={say('Forget')} disabled={busy} onClick={() => void act('forget', { id: f.id })}/>
  </li>;
}

export function MemoryTab() {
  const [v, setV] = useState<View | null>(null), [show, setShow] = useState<Show>('you'), [error, setError] = useState(''), [busy, setBusy] = useState(false), [find, setFind] = useState(''), [adding, setAdding] = useState<{ subject: string; text: string } | null>(null);
  useSideEvent(() => { void api.get<View>('/api/known').then(setV, e => setError(String(e?.message ?? e))); }, [], { what: 'memory', ms: 10_000 });
  const act = async (verb: string, body: object) => { setBusy(true); setError(''); try { const r = await api.post<View & { opened?: string }>(`/api/known/${verb}`, body); if (r.facts) setV(r); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); } };
  if (!v) return error ? <ErrorNotice message={error}/> : null;
  const now = v.facts.filter(f => f.state === 'current'), ask = now.filter(f => f.unsure && f.was), q = find.trim().toLowerCase();
  const hit = (f: Fact) => !q || `${f.subject} ${f.text}`.toLowerCase().includes(q), row = (f: Fact) => <Row key={f.id} f={f} act={act} busy={busy}/>;
  const subjects = [...new Map(v.facts.filter(f => f.subject !== 'You' && hit(f)).map(f => [f.subject, v.facts.filter(x => x.subject === f.subject)])).entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const mine = now.filter(f => (f.subject === 'You' || f.kind === 'preference') && hit(f)), open = now.filter(f => (f.kind === 'todo' || f.due) && hit(f)).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
  const l = v.learner, state = !l ? null : !l.on ? say('Kairos does not learn from chats now.') : l.reading ? say('Reading a chat…') : l.waiting ? say(l.waiting === 1 ? '{0} chat to read, when nothing else runs{1}' : '{0} chats to read, when nothing else runs{1}', [l.waiting, l.held ? ` (${l.held})` : '']) : say('Every chat is read.');
  return <div className="side-memory">
    <div className="side-bar"><Seg ariaLabel={say('Show')} value={show} onChange={setShow} options={[{ value: 'you', label: 'You' }, { value: 'pages', label: 'Pages' }, { value: 'open', label: open.length ? say('Open ({0})', [open.length]) : 'Open' }, { value: 'changes', label: 'Changes' }]}/></div>
    <div className="side-bar"><p className="side-sub">{state}</p><span className="spacer"/>
      {l ? <Btn size="sm" variant="ghost" onClick={() => void act('learn', { on: !l.on })}>{l.on ? 'Stop learning' : 'Learn from chats'}</Btn> : null}
      <IconBtn name="folder" size={15} title={v.folder ? say('Open the pages: {0}', [v.folder]) : say('Open the pages')} onClick={() => void act('open', {})}/><IconBtn name="plus" size={15} title={say('Tell Kairos something')} onClick={() => setAdding({ subject: '', text: '' })}/></div>
    {error || l?.error ? <ErrorNotice message={error || l!.error!} onDismiss={() => setError('')}/> : null}
    {adding ? <form className="side-form" onSubmit={e => { e.preventDefault(); void act('add', { text: adding.text, subject: adding.subject || 'You' }).then(ok => { if (ok) setAdding(null); }); }}>
      <label><span>{say('What to remember')}</span><input className="st-input" required autoFocus value={adding.text} onChange={e => setAdding({ ...adding, text: e.target.value })}/></label>
      <label><span>{say('Who or what it is about (empty: you)')}</span><input className="st-input" value={adding.subject} onChange={e => setAdding({ ...adding, subject: e.target.value })}/></label>
      <div className="side-bar side-bar--flat"><span className="spacer"/><Btn size="sm" onClick={() => setAdding(null)}>Cancel</Btn><Btn size="sm" type="submit" variant="primary" disabled={busy}>Remember</Btn></div></form> : null}
    {ask.length ? <section className="side-form" aria-label={say('Please check')}><strong>{say('These disagree. Which is right?')}</strong>{ask.map(f => <div key={f.id} className="side-known__ask"><p>{f.subject}</p>
      <div className="side-bar side-bar--flat"><Btn size="sm" disabled={busy} onClick={() => void act('settle', { id: f.id, keep: 'new' })}>{f.text}</Btn><Btn size="sm" disabled={busy} onClick={() => void act('settle', { id: f.id, keep: 'old' })}>{f.was!.text}</Btn><Btn size="sm" variant="ghost" disabled={busy} onClick={() => void act('settle', { id: f.id, keep: 'both' })}>Both</Btn></div></div>)}</section> : null}
    {show !== 'changes' && v.facts.length > 8 ? <div className="side-bar"><input type="search" className="st-input" placeholder={say('Find')} aria-label={say('Find in memory')} value={find} onChange={e => setFind(e.target.value)}/></div> : null}
    {show === 'you' ? <><ul className="side-knowns">{mine.map(row)}</ul>{!mine.length ? <p className="side-sub side-pad">{say('Nothing about you yet. Kairos learns from what you say in your chats, ten minutes after a chat goes quiet.')}</p> : null}
      {v.notes.length ? <><h3 className="side-known__head">{say('Notes the agent saved')}</h3><ul className="side-knowns">{v.notes.map(n => <li key={n.id} className="side-known"><div className="side-known__text"><p>{n.title}</p><p className="side-sub">{n.text}</p></div><IconBtn name="trash" size={14} title={say('Forget')} disabled={busy} onClick={() => void act('forget', { note: n.id })}/></li>)}</ul></> : null}</> : null}
    {show === 'pages' ? subjects.map(([s, list]) => <details key={s} className="side-known__page" open={q ? true : undefined}><summary>{s} <span className="side-sub">{list.filter(f => f.state === 'current').length}</span></summary>
      <ul className="side-knowns">{list.filter(f => f.state === 'current').map(row)}{list.filter(f => f.state === 'past').map(row)}</ul></details>) : null}
    {show === 'pages' && !subjects.length ? <p className="side-sub side-pad">{say('No pages yet.')}</p> : null}
    {show === 'open' ? <ul className="side-knowns">{open.map(row)}{!open.length ? <li className="side-sub side-pad">{say('Nothing is open.')}</li> : null}</ul> : null}
    {show === 'changes' ? <ul className="side-knowns">{v.changes.map(c => <li key={c.id} className="side-known" data-past={c.undone || undefined}><div className="side-known__text"><p>{c.subject && c.subject !== 'You' ? `${c.subject}: ` : ''}{c.text}</p>
      <p className="side-sub">{c.undone ? say('undone') : c.what}{c.was ? ` · ${say('before: {0}', [c.was])}` : ''} · {when(c.at)}</p></div>{!c.undone ? <Btn size="sm" variant="ghost" disabled={busy} onClick={() => void act('undo', { change: c.id })}>Undo</Btn> : null}</li>)}{!v.changes.length ? <li className="side-sub side-pad">{say('No changes yet.')}</li> : null}</ul> : null}
  </div>;
}
