import '../styles/library.css';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/client';
import { postWithFolderFallback } from '../lib/folder-pick';
import { pushToast } from '../lib/store';
import { say } from '../lib/say';
import { Btn, Dialog, ErrorNotice, Icon, IconBtn, Seg, Select } from './ui';
import { Screen } from './layout';

/**
 * Models > Library: the folders a person keeps models in, and Hugging Face. One list per folder; renaming and moving happen in the row, deleting
 * shows first what goes. The same is `kairos library` in a terminal. The rules are the host's (server/library.mjs).
 */
interface Model { id: string; name: string; title: string | null; folder: string; root: string; own: boolean; bytes: number; quant: string | null; type: string | null; context: number | null; kind: 'chat' | 'image' | 'part' | 'lora' | 'search' | 'reader' | 'other' | 'prepared'; engine: boolean; problem: string | null; usedBy: string | null; readers?: string[]; alone?: boolean; away: boolean; files: unknown[] }
interface Folder { path: string; own: boolean; main: boolean; away: string | null; bytes: number; count: number; free: number | null; skipped: { path: string; why: string }[] }
interface Left { id: string; name: string; root: string; bytes: number; newest: number }
interface Library { folders: Folder[]; items: Model[]; leftovers: Left[]; main: string | null; job: { name: string; to: string; total: number; done: number; state: 'running' | 'done' | 'failed' | 'cancelled'; error: string | null } | null }
interface Plan { token: string; name: string; files: { path: string; bytes: number }[]; bytes: number; back: number; kept: string[]; recycle: boolean }
interface Found { repo: string; type: string | null; engine: boolean; context: number | null; parameters: number | null; downloads: number; likes: number; updated: string | null; gated: boolean; license: string | null; pictures: boolean }
interface Version { id: string; name: string; quant: string | null; bytes: number; reader: boolean; helper: boolean; fit: 'fits' | 'tight' | 'too-big'; whole: boolean }
interface Repo extends Found { page: string; versions: Version[] }
interface Confirm { title: string; folder: string; files: number; bytes: number; left: number }

const size = (n: number) => (n >= 1e8 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(n ? 1 : 0, Math.round(n / 1e6))} MB`);
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const KIND: Record<Model['kind'], string> = { chat: '', image: 'Image or video model', part: 'Part of an image model', lora: 'LoRA', search: 'Search model (embedding)', reader: 'Picture reader', other: 'Model weights', prepared: '' };
const FIT = { fits: 'Fits this computer', tight: 'Tight on this computer', 'too-big': 'Too big for this computer' };
const context = (n: number | null) => (n ? say('{0}K context', [Math.round(n / 1024)]) : null);
const words = (parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ');
type Act = (work: () => Promise<unknown>) => Promise<boolean>;

function DeleteDialog({ plan, close, act, busy }: { plan: Plan; close: () => void; act: Act; busy: boolean }) {
  const remove = (forever: boolean) => void act(async () => { await api.post('/api/library/delete', { token: plan.token, forever }); pushToast('success', forever ? 'Deleted' : 'In the Recycle Bin', plan.name); }).then(close);
  return <Dialog open compact title={<span>{say('Delete {0}?', [plan.name])}</span>} onClose={() => !busy && close()} actions={<>
    <Btn disabled={busy} onClick={close}>Keep it</Btn>
    <Btn variant={plan.recycle ? 'secondary' : 'danger'} disabled={busy} onClick={() => remove(true)}>Delete for good</Btn>
    {plan.recycle ? <Btn variant="danger" disabled={busy} onClick={() => remove(false)}>Move to Recycle Bin</Btn> : null}
  </>}>
    <div className="stack stack--sm">
      <p>{plan.recycle ? say('{0} go to the Recycle Bin. The space is free once you empty it.', [size(plan.bytes)]) : say('{0} are too big for the Recycle Bin, so they can only be deleted for good. That cannot be undone.', [size(plan.bytes)])}</p>
      <ul className="lib-files">{plan.files.map(f => <li key={f.path}><span>{f.path}</span><span>{size(f.bytes)}</span></li>)}</ul>
      {plan.back < plan.bytes ? <p className="lib-sub lib-sub--warn">{say('Only {0} come back: some of these files also exist under another name on this drive.', [size(plan.back)])}</p> : null}
      {plan.kept.length ? <p className="lib-sub">{say('Stays, because another model uses it: {0}', [plan.kept.join(', ')])}</p> : null}
    </div>
  </Dialog>;
}

interface SetupAnswer { started: boolean; message?: string; launchOnly?: boolean; confirm?: SetupWhat; title?: string; custom?: boolean; label?: string | null }
interface SetupWhat { title: string; custom: boolean; label: string | null; gb: number; modelGb: number; atMost: boolean; drafterGb: number; diskNeededGb: number; diskFreeGb: number | null; folder: string | null; takes: string | null; ram: string | null }

/** One click: the engine checks the files and plans the setup; it starts at once, or asks first when it would fetch something (server/library-setup.mjs). */
function SetupDialog({ what, close, go, busy }: { what: SetupWhat; close: () => void; go: () => void; busy: boolean }) {
  return <Dialog open compact title={<span>{say('Set up {0}?', [what.title])}</span>} onClose={() => !busy && close()} actions={<>
    <Btn onClick={close} disabled={busy}>Cancel</Btn><Btn variant="primary" disabled={busy} onClick={go}>{say('Set up and download {0} GB', [what.gb.toFixed(1)])}</Btn></>}>
    <p>{what.modelGb > 0 ? say(what.atMost ? 'The engine could not tell that every file is here, so it may fetch up to {0} GB of the model (only what is missing).' : 'It fetches {0} GB of the model that is missing.', [what.modelGb.toFixed(1)]) : null}
      {what.drafterGb > 0 ? ` ${say('It also fetches the drafter that makes answers faster ({0} GB).', [what.drafterGb.toFixed(1)])}` : ''}</p>
    <p className="lib-sub">{say('It prepares about {0} GB in {1} ({2} GB free).', [what.diskNeededGb, what.folder ?? '?', what.diskFreeGb ?? '?'])}{what.takes ? ` ${say('It takes {0}.', [what.takes])}` : ''}{what.ram === 'fits' ? ` ${say('It fits in this computer\'s memory.')}` : what.ram ? ` ${what.ram}` : ''}</p>
  </Dialog>;
}

function ModelRow({ model, folders, act, busy, askDelete }: { model: Model; folders: Folder[]; act: Act; busy: boolean; askDelete: (id: string) => void }) {
  const [mode, setMode] = useState<'rename' | 'move' | null>(null), [name, setName] = useState(model.name);
  const [setup, setSetup] = useState<SetupAnswer | null>(null);
  const canSetUp = model.kind === 'chat' && model.engine && !model.usedBy && !model.problem && !model.own && !model.away;
  const startSetup = (confirm: boolean) => void act(async () => setSetup(await api.post<SetupAnswer>(`/api/library/models/${model.id}/setup`, { confirm })));
  const targets = folders.filter(f => !f.own && !f.away && f.path !== model.root), [to, setTo] = useState('');
  const locked = model.own ? 'Kairos keeps this one itself. Remove it on the Models page.' : model.usedBy ? say('In use: {0}. Remove that model there first.', [model.usedBy]) : model.away ? 'The drive does not answer right now.' : null;
  const state = model.problem ? <span className="lib-sub--warn">{model.problem}</span> : model.usedBy ? <span className="lib-sub--good">{say('In use: {0}', [model.usedBy])}</span> : model.kind !== 'chat' ? KIND[model.kind] : model.engine ? 'Kairos can run this type' : 'Needs another engine';
  return <li className="lib-row">
    <div className="lib-row__head">
      <div className="lib-row__text">
        {mode === 'rename' ? <form className="lib-inline" onSubmit={e => { e.preventDefault(); void act(() => api.patch(`/api/library/models/${model.id}`, { name })).then(ok => { if (ok) setMode(null); }); }}>
          <input className="st-input" aria-label={say('New name')} autoFocus maxLength={180} value={name} onChange={e => setName(e.target.value)}/><Btn size="sm" type="submit" variant="primary" disabled={busy || !name.trim() || name.trim() === model.name}>Rename</Btn><Btn size="sm" onClick={() => { setName(model.name); setMode(null); }}>Cancel</Btn></form>
          : <p className="lib-row__name">{model.name}</p>}
        <p className="lib-sub">{state}{[model.title && !model.name.toLowerCase().includes(model.title.toLowerCase().slice(0, 12)) ? model.title : null, context(model.context), model.readers?.length ? 'reads pictures' : null, model.files.length > 1 ? say('{0} files', [model.files.length]) : null].filter(Boolean).map(t => ` · ${t}`).join('')}</p>
      </div>
      <span className="lib-row__size">{size(model.bytes)}</span>
      <span className="lib-row__acts" title={locked ?? undefined}>
        {canSetUp ? <Btn size="sm" variant="primary" disabled={busy || setup?.started} title={say('Make {0} ready to load in Kairos', [model.name])} onClick={() => startSetup(false)}>{setup?.started ? say('Setting up…') : say('Set up')}</Btn> : null}
        <IconBtn name="pencil" size={16} title={say('Rename {0}', [model.name])} disabled={busy || !!locked} onClick={() => setMode(mode === 'rename' ? null : 'rename')}/>
        <IconBtn name="folder" size={16} title={targets.length ? say('Move {0}', [model.name]) : 'Add a second folder to move models'} disabled={busy || !!locked || !targets.length} onClick={() => { setTo(targets[0].path); setMode(mode === 'move' ? null : 'move'); }}/>
        <IconBtn name="trash" size={16} title={say('Delete {0}', [model.name])} disabled={busy || !!locked} onClick={() => askDelete(model.id)}/>
      </span>
    </div>
    {setup?.started ? <div className="lib-inline"><span className="lib-sub lib-sub--good">{say('Setting up {0}. Follow it on the Models page; it can be loaded there when it is ready.', [setup.label ?? setup.title ?? model.name])}</span><Btn size="sm" onClick={() => { window.location.hash = '#/models'; }}>Models</Btn></div> : null}
    {setup && !setup.started && !setup.confirm && setup.message ? <div className="lib-inline"><span className="lib-sub lib-sub--warn">{setup.message}</span><Btn size="sm" onClick={() => setSetup(null)}>OK</Btn></div> : null}
    {setup?.confirm ? <SetupDialog what={setup.confirm} busy={busy} close={() => setSetup(null)} go={() => startSetup(true)}/> : null}
    {mode === 'move' ? <div className="lib-inline"><span>{say('Move to')}</span><Select ariaLabel={say('Move to')} value={to} translateLabels={false} options={targets.map(f => ({ value: f.path, label: `${f.path} (${f.free === null ? '?' : size(f.free)} free)` }))} onChange={setTo}/><Btn size="sm" variant="primary" disabled={busy || !to} onClick={() => void act(() => api.post(`/api/library/models/${model.id}/move`, { folder: to })).then(ok => { if (ok) setMode(null); })}>Move</Btn><Btn size="sm" onClick={() => setMode(null)}>Cancel</Btn></div> : null}
  </li>;
}

function Here({ library, act, busy }: { library: Library; act: Act; busy: boolean }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const askDelete = (id: string) => void act(async () => setPlan(await api.get<Plan>(`/api/library/models/${id}/delete`)));
  const add = () => void act(async () => { await postWithFolderFallback('/api/library/folders/pick'); });
  const job = library.job, mine = library.folders.filter(f => !f.own);
  return <>
    {job?.state === 'running' ? <section className="lib-job" role="status"><p>{say('Moving {0} to {1}', [job.name, job.to])}</p><div className="native-progress__bar" role="progressbar" aria-label={say('Moving')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.total ? Math.floor((100 * job.done) / job.total) : 0}><i style={{ transform: `scaleX(${job.total ? job.done / job.total : 0})` }}/></div><Btn size="sm" onClick={() => void api.post('/api/library/move/cancel')}>Stop</Btn></section> : null}
    {job?.state === 'failed' ? <ErrorNotice message={say('{0} was not moved. {1}', [job.name, job.error ?? ''])}/> : null}
    {!mine.length ? <div className="lib-empty"><h2 className="h3">{say('Where do you keep your models?')}</h2><p>{say('Add the folders, on any drive. Every model in them shows up here by itself, and you can rename, move or delete it.')}</p><Btn variant="primary" icon="folder-plus" disabled={busy} onClick={add}>Add a folder</Btn></div> : null}
    {library.folders.map(f => {
      const items = library.items.filter(i => i.root === f.path && i.kind !== 'prepared' && !(i.kind === 'reader' && !i.alone)), left = library.leftovers.filter(l => l.root === f.path);
      return <section key={f.path} className="lib-folder" aria-label={f.path}>
        <header className="lib-folder__head">
          <div><h2 className="lib-folder__path">{f.path}</h2><p className="lib-sub">{words([f.own ? 'Kairos’s own folder' : f.main ? 'Main folder: downloads go here' : null, f.away ? (f.away === 'missing' ? 'This folder is gone' : 'The drive does not answer') : say('{0} in models', [size(f.bytes)]), f.free === null ? null : say('{0} free', [size(f.free)])])}</p></div>
          {f.own ? null : <span className="lib-row__acts">{!f.main ? <Btn size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => api.put('/api/library/folders', { path: f.path }))}>Make main</Btn> : null}<Btn size="sm" variant="ghost" disabled={busy} title="Takes the folder off this list. Nothing in it is touched." onClick={() => void act(() => api.del(`/api/library/folders?path=${encodeURIComponent(f.path)}`))}>Stop watching</Btn></span>}
        </header>
        {items.length || left.length ? <ul className="lib-rows">
          {items.map(i => <ModelRow key={i.id} model={i} folders={library.folders} act={act} busy={busy} askDelete={askDelete}/>)}
          {left.map(l => <li key={l.id} className="lib-row"><div className="lib-row__head"><div className="lib-row__text"><p className="lib-row__name">{l.name}</p><p className="lib-sub lib-sub--warn">{say('Unfinished download, last changed {0}', [new Date(l.newest).toLocaleDateString()])}</p></div><span className="lib-row__size">{size(l.bytes)}</span><span className="lib-row__acts"><IconBtn name="trash" size={16} title={say('Delete the unfinished download {0}', [l.name])} disabled={busy} onClick={() => askDelete(l.id)}/></span></div></li>)}
        </ul> : f.away ? null : <p className="lib-sub lib-none">{say('No models in it yet.')}</p>}
        {f.skipped.length ? <p className="lib-sub lib-none">{say('Left out: {0}', [f.skipped.map(s => `${s.path} (${s.why})`).join(', ')])}</p> : null}
      </section>;
    })}
    {mine.length ? <div><Btn size="sm" icon="folder-plus" disabled={busy} onClick={add}>Add a folder</Btn></div> : null}
    {plan ? <DeleteDialog plan={plan} close={() => setPlan(null)} act={act} busy={busy}/> : null}
  </>;
}

function Versions({ repo, main, act, busy }: { repo: Repo; main: string | null; act: Act; busy: boolean }) {
  const [chosen, setChosen] = useState<{ version: Version; confirm: Confirm } | null>(null);
  const body = (v: Version, reader?: Version) => ({ repo: repo.repo, versions: [v.id, ...(reader ? [reader.id] : [])] });
  const reader = repo.versions.find(v => v.reader);
  const ask = (version: Version) => void act(async () => setChosen({ version, confirm: (await api.post<{ confirm: Confirm }>('/api/library/download', body(version, version.helper ? undefined : reader))).confirm }));
  if (!repo.versions.length) return <p className="lib-sub">{say('There are no GGUF files in this repository.')}</p>;
  return <ul className="lib-versions">{repo.versions.map(v => <li key={v.id}>
    <div className="lib-row__head"><div className="lib-row__text"><p className="lib-row__name">{v.name}</p><p className={`lib-sub${v.fit === 'fits' ? '' : ' lib-sub--warn'}`}>{words([v.reader ? 'Picture reader' : v.helper ? 'Helper file' : FIT[v.fit], v.whole ? null : 'other parts are not in this place'])}</p></div><span className="lib-row__size">{size(v.bytes)}</span><Btn size="sm" icon="download" disabled={busy || !main || repo.gated} title={main ? undefined : 'Add a model folder first'} onClick={() => ask(v)}>Download</Btn></div>
    {chosen?.version.id === v.id ? <div className="lib-confirm"><p>{say('Download {0} in {1} to {2}? {3} stay free.', [size(chosen.confirm.bytes), chosen.confirm.files === 1 ? '1 file' : `${chosen.confirm.files} files`, chosen.confirm.folder, size(chosen.confirm.left)])}</p><div className="lib-inline"><Btn size="sm" variant="primary" disabled={busy} onClick={() => void act(async () => { await api.post('/api/library/download', { ...body(v, v.helper ? undefined : reader), confirm: true }); pushToast('success', 'Downloading', 'See Downloads in the side bar.'); }).then(ok => { if (ok) setChosen(null); })}>Yes, download</Btn><Btn size="sm" onClick={() => setChosen(null)}>Cancel</Btn></div></div> : null}
  </li>)}</ul>;
}

function Web({ main, act, busy }: { main: string | null; act: Act; busy: boolean }) {
  const [text, setText] = useState(''), [sort, setSort] = useState('downloads'), [engine, setEngine] = useState(false), [found, setFound] = useState<Found[] | null>(null), [open, setOpen] = useState<Repo | null>(null);
  const search = (next: { sort?: string; engine?: boolean } = {}) => { if (text.trim()) void act(async () => { const q = new URLSearchParams({ q: text, sort: next.sort ?? sort, ...((next.engine ?? engine) ? { engine: '1' } : {}) }); setOpen(null); setFound((await api.get<{ models: Found[] }>(`/api/library/search?${q}`)).models); }); };
  let results: ReactNode = null;
  if (found && !found.length) results = <p className="lib-sub lib-none">{engine ? say('Nothing found for Kairos’s engine. Look without that filter.') : say('Nothing found. Try fewer words.')}</p>;
  else if (found) results = <ul className="lib-rows">{found.map(m => { const on = open?.repo === m.repo; return <li key={m.repo} className="lib-row">
    <button type="button" className="lib-found" aria-expanded={on} disabled={busy} onClick={() => (on ? setOpen(null) : void act(async () => setOpen(await api.get<Repo>(`/api/library/versions?repo=${encodeURIComponent(m.repo)}`))))}>
      <span className="lib-row__name">{m.repo}</span>
      <span className="lib-sub">{words([m.engine ? 'Kairos can run this type' : m.type ? say('{0}: needs another engine', [m.type]) : 'Type unknown', (m.parameters ?? 0) > 5e8 && say('{0}B', [((m.parameters ?? 0) / 1e9).toFixed(0)]), m.pictures && 'reads pictures', context(m.context), m.license ?? 'no licence named', say('{0} downloads', [short(m.downloads)]), say('{0} likes', [short(m.likes)]), m.updated?.slice(0, 10)])}</span>
    </button>
    {on && open ? <div className="lib-open">{m.gated ? <p className="lib-sub lib-sub--warn">{say('Its makers ask you to accept their terms on the Hugging Face page first. Kairos cannot download these yet.')}</p> : null}<Versions repo={open} main={main} act={act} busy={busy}/><a className="lib-sub" href={open.page} target="_blank" rel="noreferrer">{say('Read about it on Hugging Face')}</a></div> : null}
  </li>; })}</ul>;
  return <>
    <form className="lib-search" role="search" onSubmit={e => { e.preventDefault(); search(); }}>
      <input className="st-input" type="search" aria-label={say('Search Hugging Face')} placeholder={say('A name, what it is for, or a Hugging Face link')} value={text} onChange={e => setText(e.target.value)}/><Btn type="submit" variant="primary" icon="search" disabled={busy || !text.trim()}>{busy ? 'Searching…' : 'Search'}</Btn>
      <div className="lib-inline"><Select ariaLabel={say('Order')} value={sort} options={[{ value: 'downloads', label: 'Most downloaded' }, { value: 'trending', label: 'Trending' }, { value: 'likes', label: 'Most liked' }, { value: 'new', label: 'Newest' }]} onChange={v => { setSort(v); search({ sort: v }); }}/><label className="todo-check"><input type="checkbox" checked={engine} onChange={e => { setEngine(e.target.checked); search({ engine: e.target.checked }); }}/>{say('Only types Kairos can run')}</label></div>
    </form>
    {results ?? <div className="lib-empty"><h2 className="h3">{say('Find a model')}</h2><p>{say('Every GGUF model on Hugging Face, with its size and whether it fits this computer. Only the words you type are sent.')}</p></div>}
  </>;
}

export function ModelLibrary({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<'here' | 'web'>('here'), [library, setLibrary] = useState<Library | null>(null), [error, setError] = useState(''), [away, setAway] = useState(''), [busy, setBusy] = useState(false);
  const load = async (fresh = false) => { try { setLibrary(await api.get<Library>(`/api/library${fresh ? '?fresh=1' : ''}`)); setAway(''); } catch (e) { setAway(e instanceof Error ? e.message : String(e)); } };
  useEffect(() => {
    void load(true);
    const changed = () => void load(), timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
    window.addEventListener('strata:library', changed);
    return () => { clearInterval(timer); window.removeEventListener('strata:library', changed); };
  }, []);
  const act: Act = async work => { setBusy(true); setError(''); try { await work(); await load(); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); } };
  return <Screen plainHeader title="Models" actions={<><Seg ariaLabel="Library" value={view} onChange={setView} options={[{ value: 'here', label: 'On this computer', icon: 'disk' }, { value: 'web', label: 'Hugging Face', icon: 'search' }]}/><Btn onClick={onBack}>Back</Btn></>}>
    <div className="lib">
      {error || away ? <ErrorNotice message={error || away} onDismiss={() => { setError(''); setAway(''); }}/> : null}
      {view === 'web' ? <Web main={library?.main ?? null} act={act} busy={busy}/> : library ? <Here library={library} act={act} busy={busy}/> : away ? null : <p className="muted" role="status"><Icon name="search" size={15}/> {say('Looking through your folders…')}</p>}
    </div>
  </Screen>;
}
