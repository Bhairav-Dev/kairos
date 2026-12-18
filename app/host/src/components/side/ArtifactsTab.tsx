import '../../styles/artifacts.css';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/client';
import { say } from '../../lib/say';
import { when } from '../../lib/side';
import { Btn, ErrorNotice, Icon, IconBtn } from '../ui';
import { Markdown } from '../Markdown';

/**
 * The artifact library (server/artifact-library.mjs): the dashboard the agent keeps up to date, and the pages, documents and tables kept across
 * chats, each with every version. Opening an older version shows it; "Make this the newest" saves it again on top, so nothing is lost.
 */
interface Item { id: string; title: string; kind: string; updatedAt: string; version: number; versions: number; by: string | null; note: string }
interface Card { id: string; title: string; value?: string; label?: string; text?: string; table?: { columns: string[]; rows: string[][] }; updatedAt: string }
interface Dashboard { cards: Card[]; version: number; updatedAt: string | null }
interface Opened extends Item { shown: number; at: string; content: string; history: { n: number; at: string; by: string; note: string; size: number }[] }

const useArtifactEvents = (load: () => void, deps: unknown[]) => useEffect(() => {
  load();
  window.addEventListener('strata:artifacts', load);
  return () => window.removeEventListener('strata:artifacts', load);
}, deps);

function csvRows(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.slice(0, 500);
}

function Table({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return <div className="art-table"><table><thead><tr>{columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{columns.map((_, j) => <td key={j}>{r[j] ?? ''}</td>)}</tr>)}</tbody></table></div>;
}

export function DashboardCards({ dashboard }: { dashboard: Dashboard }) {
  if (!dashboard.cards.length) return <p className="side-empty">{say('The dashboard is empty. Ask Kairos to keep something on it, for example "put today\'s order count on my dashboard".')}</p>;
  return <div className="art-cards">{dashboard.cards.map(c => <section key={c.id} className="art-card">
    <header><strong>{c.title}</strong><span className="side-dim">{when(c.updatedAt)}</span></header>
    {c.value ? <div className="art-card__value">{c.value}{c.label ? <small>{c.label}</small> : null}</div> : null}
    {c.text ? <div className="art-card__text"><Markdown text={c.text}/></div> : null}
    {c.table ? <Table columns={c.table.columns} rows={c.table.rows}/> : null}
  </section>)}</div>;
}

function Content({ a }: { a: Opened }) {
  if (a.kind === 'html' || a.kind === 'svg') return <iframe className="art-frame" title={a.title} sandbox="allow-scripts" srcDoc={a.kind === 'svg' ? `<!doctype html><body style="margin:0;display:grid;place-items:center;min-height:100vh">${a.content}</body>` : a.content}/>;
  if (a.kind === 'markdown') return <div className="art-doc"><Markdown text={a.content}/></div>;
  if (a.kind === 'csv') { const rows = csvRows(a.content); return rows.length ? <Table columns={rows[0]} rows={rows.slice(1)}/> : null; }
  if (a.kind === 'dashboard') { try { return <DashboardCards dashboard={{ ...JSON.parse(a.content), version: a.shown, updatedAt: a.at }}/>; } catch { /* shown as text */ } }
  return <pre className="art-pre">{a.content}</pre>;
}

export function ArtifactsTab() {
  const [items, setItems] = useState<Item[] | null>(null), [dash, setDash] = useState<Dashboard | null>(null), [query, setQuery] = useState('');
  const [open, setOpen] = useState<Opened | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const load = () => { void api.get<{ items: Item[]; dashboard: Dashboard }>(`/api/artifact-library?q=${encodeURIComponent(query)}`).then(r => { setItems(r.items.filter(i => i.id !== 'dashboard')); setDash(r.dashboard); }, e => setError(String(e?.message ?? e))); };
  const show = (id: string, v?: number) => api.get<Opened>(`/api/artifact-library/${id}${v ? `?v=${v}` : ''}`).then(setOpen, e => setError(String(e?.message ?? e)));
  useArtifactEvents(() => { load(); if (open) void show(open.id, open.shown === open.version ? undefined : open.shown); }, [query, open?.id, open?.shown]);
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); load(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  const versions = useMemo(() => (open?.history ?? []).slice().reverse(), [open]);

  if (open) return <div className="side-artifacts">
    <div className="side-bar">
      <span className="art-back"><IconBtn name="chevron" title={say('Back to the library')} onClick={() => setOpen(null)}/></span>
      <strong className="side-title" title={open.title}>{open.title}</strong><span className="spacer"/>
      <select className="art-version" aria-label={say('Version')} value={open.shown} onChange={e => void show(open.id, Number(e.target.value))}>
        {versions.map(v => <option key={v.n} value={v.n}>{say('Version {0}', [v.n])}{v.n === open.version ? ` · ${say('newest')}` : ''} · {when(v.at)}{v.note ? ` · ${v.note}` : ''}</option>)}
      </select>
    </div>
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {open.shown !== open.version ? <div className="side-bar side-bar--flat"><span className="side-dim">{say('An older version.')}</span><span className="spacer"/>
      <Btn size="sm" disabled={busy} onClick={() => void act(async () => { await api.post(`/api/artifact-library/${open.id}/restore`, { version: open.shown }); await show(open.id); })}>{say('Make this the newest')}</Btn></div> : null}
    <div className="art-view"><Content a={open}/></div>
    <div className="side-bar side-bar--flat">
      <span className="side-dim">{open.kind} · {say('{0} versions', [open.versions])}</span><span className="spacer"/>
      <Btn size="sm" onClick={() => void navigator.clipboard?.writeText(open.content)}>{say('Copy')}</Btn>
      {open.id !== 'dashboard' ? <Btn size="sm" disabled={busy} onClick={() => { if (window.confirm(say('Delete "{0}" and all its versions? This cannot be undone.', [open.title]))) void act(async () => { await api.del(`/api/artifact-library/${open.id}`); setOpen(null); }); }}>{say('Delete')}</Btn> : null}
    </div>
  </div>;

  return <div className="side-artifacts">
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    <div className="side-bar side-bar--flat"><Icon name="gauge" size={15}/><strong>{say('Dashboard')}</strong><span className="spacer"/>
      {dash?.version ? <button type="button" className="side-link" onClick={() => void show('dashboard')}>{say('versions')}</button> : null}</div>
    {dash ? <DashboardCards dashboard={dash}/> : null}
    <div className="side-bar"><Icon name="layers" size={15}/><strong>{say('Library')}</strong><span className="spacer"/>
      <input className="st-input art-search" placeholder={say('Search')} value={query} onChange={e => setQuery(e.target.value)}/></div>
    {items === null ? <p className="side-empty">{say('Loading…')}</p> : !items.length ? <p className="side-empty">{say('Nothing kept yet. Ask Kairos to save a page, a document or a table to your library.')}</p>
      : <ul className="side-list">{items.map(i => <li key={i.id}><button type="button" className="side-row" onClick={() => void show(i.id)}>
        <Icon name={i.kind === 'csv' ? 'layers' : i.kind === 'html' ? 'globe' : 'file'} size={15}/>
        <span className="side-row__main"><span>{i.title}</span><span className="side-dim">{i.kind} · {say('version {0}', [i.version])}{i.note ? ` · ${i.note}` : ''}</span></span>
        <span className="side-dim">{when(i.updatedAt)}</span>
      </button></li>)}</ul>}
  </div>;
}
