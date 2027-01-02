import { useState } from 'react';
import { api } from '../../lib/client';
import { pushToast } from '../../lib/store';
import { say } from '../../lib/say';
import { useSideEvent, when } from '../../lib/side';
import { Btn, Dialog, ErrorNotice, Icon, IconBtn } from '../ui';

/**
 * What the agent changed in the chat's folder, turn by turn, each with its undo point: look at a file's diff, take back one file or the whole turn.
 * Below, what the project's own git shows as not committed (read only).
 */
interface File { path: string; change: 'added' | 'deleted' | 'changed'; added?: number; removed?: number; binary?: boolean }
interface Point { id: string; at: string; title?: string; kind?: string; chatId?: string; mode?: string; files: File[]; fileCount: number; leftCount?: number; left: string[]; undone?: string }
interface Changes { folder: string; why: string | null; points: Point[]; git: { path: string; change: string }[] | null }
const MARK = { added: '+', deleted: '−', changed: '~' } as const;

function Diff({ text }: { text: string }) {
  const lines = String(text ?? '').split('\n').filter(l => !/^(diff --git|index |--- |\+\+\+ )/.test(l));
  return <pre className="side-diff">{lines.map((l, i) => <span key={i} data-k={l.startsWith('@@') ? 'at' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : l.startsWith('Binary') ? 'bin' : undefined}>{l}{'\n'}</span>)}</pre>;
}

export function ChangesTab({ chat }: { chat: string | null }) {
  const [data, setData] = useState<Changes | null>(null), [all, setAll] = useState(false), [open, setOpen] = useState<{ point: string; file: string; diff: string } | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [ask, setAsk] = useState<{ point: Point; files: string[] | null; since: string[] } | null>(null);
  const load = () => { if (chat) void api.get<Changes>(`/api/side/changes?chat=${encodeURIComponent(chat)}${all ? '&all=1' : ''}`).then(setData, e => setError(String(e?.message ?? e))); };
  useSideEvent(load, [chat, all], { what: 'changes' });
  if (!chat) return <div className="side-empty"><Icon name="diff" size={28}/><p>{say('Open a chat to see what its agent changed.')}</p></div>;
  const show = (point: string, file: string) => (open?.point === point && open.file === file ? setOpen(null) : void api.get<{ diff: string }>(`/api/side/changes/${point}?chat=${encodeURIComponent(chat)}&file=${encodeURIComponent(file)}`).then(r => setOpen({ point, file, diff: r.diff }), e => setError(String(e?.message ?? e))));
  const takeBack = async (point: Point, files: string[] | null, anyway = false) => {
    setBusy(true); setError('');
    try {
      const r = await api.post<{ ask?: string[]; files?: number }>(`/api/side/changes/${point.id}/undo`, { chat, files, anyway });
      if (r.ask) setAsk({ point, files, since: r.ask }); else { setAsk(null); pushToast('success', say('Taken back'), say('{0} files are as they were. This can be taken back as well.', [r.files ?? 0])); load(); }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return <div className="side-changes">
    <div className="side-bar"><span className="side-sub" title={data?.folder}>{data?.folder}</span><span className="spacer"/><label className="side-sub side-check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)}/>{say('Every chat in this folder')}</label></div>
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {data?.why ? <p className="side-note"><Icon name="info" size={14}/>{data.why}</p> : null}
    {data && !data.points.length && !data.why ? <p className="side-sub side-pad">{say('Nothing changed by the agent here yet. Before it may change files, Kairos keeps an undo point.')}</p> : null}
    <ol className="side-points">{data?.points.map(p => <li key={p.id} data-undone={!!p.undone || undefined}>
      <header className="side-point__head"><div><strong>{p.kind === 'undo' ? p.title : p.title || say('A turn')}</strong><p className="side-sub">{[when(p.at), say('{0} files', [p.fileCount]), p.undone ? say('taken back') : null, p.leftCount ? say('{0} big files not kept', [p.leftCount]) : null].filter(Boolean).join(' · ')}</p></div>
        <Btn size="sm" variant="ghost" icon="refresh" disabled={busy} onClick={() => void takeBack(p, null)}>Take back</Btn></header>
      <ul className="side-pfiles">{p.files.map(f => <li key={f.path}>
        <button type="button" className="side-pfile" data-on={(open?.point === p.id && open.file === f.path) || undefined} onClick={() => show(p.id, f.path)}><span className="side-pfile__mark" data-c={f.change}>{MARK[f.change]}</span><span className="side-pfile__path">{f.path}</span>{f.binary ? <span className="side-sub">{say('binary')}</span> : <span className="side-sub"><span className="side-add">+{f.added ?? 0}</span> <span className="side-del">−{f.removed ?? 0}</span></span>}</button>
        <IconBtn name="refresh" size={13} title={say('Take back only {0}', [f.path])} disabled={busy} onClick={() => void takeBack(p, [f.path])}/>
        {open?.point === p.id && open.file === f.path ? <Diff text={open.diff}/> : null}
      </li>)}</ul>
    </li>)}</ol>
    {data?.git?.length ? <section><h3 className="side-h">{say('Not committed in git ({0})', [data.git.length])}</h3><ul className="side-pfiles">{data.git.slice(0, 200).map(f => <li key={f.path}><span className="side-pfile"><span className="side-pfile__mark" data-c={f.change}>{f.change === 'new' ? '?' : f.change === 'deleted' ? '−' : '~'}</span><span className="side-pfile__path">{f.path}</span></span></li>)}</ul></section> : null}
    <Dialog open={!!ask} compact title={say('Changed again since')} onClose={() => setAsk(null)} actions={<><Btn onClick={() => setAsk(null)}>Keep them</Btn><Btn variant="danger" disabled={busy} onClick={() => ask && void takeBack(ask.point, ask.files, true)}>Take back anyway</Btn></>}>
      <p>{say('These files changed after the agent\'s turn, maybe by you. Taking back puts the agent\'s "before" over them. An undo point of now is kept first, so nothing is lost.')}</p>
      <ul className="side-pfiles">{ask?.since.map(f => <li key={f}><span className="side-pfile__path">{f}</span></li>)}</ul>
    </Dialog>
  </div>;
}
