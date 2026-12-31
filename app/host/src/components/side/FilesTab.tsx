import { useState } from 'react';
import { isMedia, MediaActions } from './MediaActions';
import { api } from '../../lib/client';
import { say } from '../../lib/say';
import { sizeText, useSideEvent, when } from '../../lib/side';
import { ErrorNotice, Icon, IconBtn } from '../ui';

/** The chat's folder as a tree, and a look at one file. Opening it in its own program is one click away. */
interface Entry { name: string; path: string; folder: boolean; hidden?: boolean; size?: number; at?: number }
interface Look { kind: string; name: string; path: string; size: number; text?: string; rawUrl?: string; note?: string; rows?: string[][] }

function Folder({ chat, path, depth, pick, picked }: { chat: string; path: string; depth: number; pick: (e: Entry) => void; picked: string | null }) {
  const [list, setList] = useState<{ entries: Entry[]; more: number } | null>(null), [open, setOpen] = useState<Record<string, boolean>>({}), [error, setError] = useState('');
  useSideEvent(() => { void api.get<{ entries: Entry[]; more: number }>(`/api/side/files?chat=${encodeURIComponent(chat)}&path=${encodeURIComponent(path)}`).then(setList, e => setError(String(e?.message ?? e))); }, [chat, path], { what: 'changes' });
  if (error) return <p className="side-sub side-sub--warn" style={{ paddingLeft: depth * 14 }}>{error}</p>;
  if (!list) return null;
  return <ul className="side-tree" role={depth ? 'group' : 'tree'}>
    {list.entries.map(e => <li key={e.path} role="treeitem" aria-expanded={e.folder ? !!open[e.path] : undefined} aria-selected={picked === e.path}>
      <button type="button" className="side-tree__row" data-on={picked === e.path || undefined} data-hidden={e.hidden || undefined} style={{ paddingLeft: 8 + depth * 14 }} onClick={() => (e.folder ? setOpen({ ...open, [e.path]: !open[e.path] }) : pick(e))}>
        <span className={`side-tree__twist${open[e.path] ? ' is-open' : ''}`}>{e.folder ? <Icon name="chevron" size={11}/> : null}</span>
        <Icon name={e.folder ? 'folder' : 'file'} size={14}/><span className="side-tree__name">{e.name}</span>
        {!e.folder && e.size !== undefined ? <span className="side-sub">{sizeText(e.size)}</span> : null}
      </button>
      {e.folder && open[e.path] ? <Folder chat={chat} path={e.path} depth={depth + 1} pick={pick} picked={picked}/> : null}
    </li>)}
    {list.more ? <li className="side-sub" style={{ paddingLeft: 8 + depth * 14 }}>{say('and {0} more', [list.more])}</li> : null}
    {!list.entries.length && !depth ? <li className="side-sub side-pad">{say('This folder is empty.')}</li> : null}
  </ul>;
}

export function FilesTab({ chat }: { chat: string | null }) {
  const [look, setLook] = useState<Look | null>(null), [picked, setPicked] = useState<Entry | null>(null), [error, setError] = useState(''), [root, setRoot] = useState('');
  useSideEvent(() => { if (chat) void api.get<{ root: string }>(`/api/side/files?chat=${encodeURIComponent(chat)}`).then(r => setRoot(r.root), () => {}); }, [chat]);
  if (!chat) return <div className="side-empty"><Icon name="folder" size={28}/><p>{say('Open a chat to see the files of its folder.')}</p></div>;
  const pick = (e: Entry) => { setPicked(e); setError(''); void api.get<Look>(`/api/files/preview?sessionId=${encodeURIComponent(chat)}&path=${encodeURIComponent(e.path)}`).then(setLook, x => setError(String(x?.message ?? x))); };
  return <div className="side-files">
    <p className="side-files__root" title={root}><Icon name="folder" size={14}/>{root}</p>
    <div className="side-files__tree"><Folder chat={chat} path="" depth={0} pick={pick} picked={picked?.path ?? null}/></div>
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {look && picked ? <section className="side-look" aria-label={look.name}>
      <header className="side-look__head"><strong>{look.name}</strong><span className="side-sub">{sizeText(look.size)}{picked.at ? ` · ${when(picked.at)}` : ''}</span><span className="spacer"/>
        <IconBtn name="link" size={15} title={say('Open in its own program')} onClick={() => void api.post('/api/files/open', { sessionId: chat, path: look.path, how: 'app' }).catch(e => setError(String(e?.message ?? e)))}/>
        <IconBtn name="folder" size={15} title={say('Show in Explorer')} onClick={() => void api.post('/api/files/open', { sessionId: chat, path: look.path, how: 'folder' }).catch(e => setError(String(e?.message ?? e)))}/>
        <IconBtn name="x" size={15} title="Close" onClick={() => { setLook(null); setPicked(null); }}/></header>
      {look.kind === 'image' && look.rawUrl ? <img className="side-look__img" src={look.rawUrl} alt={look.name}/> : look.rows ? <div className="side-look__body"><table className="side-csv"><tbody>{look.rows.slice(0, 200).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div>
        : look.text !== undefined ? <pre className="side-look__body side-code">{look.text}</pre> : <p className="side-sub side-pad">{look.note ?? say('No preview for this kind of file.')}</p>}
      {isMedia(look.name) ? <MediaActions chat={chat} path={look.path} name={look.name}/> : null}
    </section> : null}
  </div>;
}
