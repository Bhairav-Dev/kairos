import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type WheelEvent } from 'react';
import { api } from '../../lib/client';
import { useBrowserView } from '../../lib/browser-view';
import { useImeKeys } from '../../lib/ime-keys';
import { say } from '../../lib/say';
import { useSideEvent } from '../../lib/side';
import { Btn, ErrorNotice, Icon, IconBtn } from '../ui';

/**
 * The agent's browser, in the person's hands too: the same page, the same sign-ins. What is shown is the browser's own picture; a click, a scroll or a
 * key on it goes to the page. Above it the project's apps, from its .claude/launch.json, each with a play button.
 */
interface App { name: string; command: string | null; port: number | null; url: string | null; state: 'running' | 'starting' | 'stopped' | 'failed' | 'elsewhere' }
const mods = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

function Apps({ chat, open, act, busy }: { chat: string; open: (url: string) => void; act: (w: () => Promise<unknown>) => Promise<boolean>; busy: boolean }) {
  const [apps, setApps] = useState<{ file: string | null; apps: App[]; problem: string | null } | null>(null), [log, setLog] = useState<{ name: string; text: string } | null>(null);
  const load = () => { void api.get<{ file: string | null; apps: App[]; problem: string | null }>(`/api/side/apps?chat=${encodeURIComponent(chat)}`).then(setApps, () => setApps(null)); };
  useSideEvent(load, [chat], { what: 'apps', ms: 4000 });
  if (!apps?.file) return null;
  return <section className="side-apps" aria-label={say('Apps of this project')}>
    {apps.problem ? <p className="side-sub side-sub--warn">{apps.problem}</p> : null}
    {apps.apps.map(a => {
      const on = ['running', 'starting', 'elsewhere'].includes(a.state);
      return <div key={a.name} className="side-app" data-state={a.state}>
        <span className="side-app__dot" aria-hidden="true"/>
        <span className="side-app__name" title={a.command ?? undefined}>{a.name}</span>
        <span className="side-sub">{a.state === 'starting' ? say('starting…') : a.state === 'failed' ? say('stopped with an error') : a.state === 'elsewhere' ? say('already running') : a.port ? `:${a.port}` : ''}</span>
        <span className="spacer"/>
        {a.url && on ? <Btn size="sm" variant="ghost" icon="globe" disabled={a.state === 'starting'} onClick={() => open(a.url!)}>Open</Btn> : null}
        {a.state === 'running' || a.state === 'starting' ? <IconBtn name="stop" size={15} title={say('Stop {0}', [a.name])} disabled={busy} onClick={() => void act(() => api.post('/api/side/apps/stop', { chat, name: a.name })).then(load)}/> : a.command && a.state !== 'elsewhere' ? <IconBtn name="play" size={15} title={say('Start {0}', [a.name])} disabled={busy} onClick={() => void act(async () => { await api.post('/api/side/apps/start', { chat, name: a.name }); if (a.url) setTimeout(() => open(a.url!), 2500); }).then(load)}/> : null}
        {a.command ? <IconBtn name="file" size={15} title={say('What {0} printed', [a.name])} onClick={() => void api.get<{ log: string }>(`/api/side/apps/log?chat=${encodeURIComponent(chat)}&name=${encodeURIComponent(a.name)}`).then(r => setLog(log?.name === a.name ? null : { name: a.name, text: r.log || say('Nothing yet.') }))}/> : null}
      </div>;
    })}
    {log ? <pre className="side-log">{log.text}</pre> : null}
  </section>;
}

export function BrowserTab({ chat }: { chat: string | null }) {
  const id = chat ?? 'side', view = useBrowserView(id), [address, setAddress] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const stage = useRef<HTMLDivElement>(null), ime = useImeKeys(), typing = useRef(false);
  const act = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); } };
  const send = (action: object) => api.post('/api/side/browser', { chat: chat ?? '', ...action });
  const open = (url: string) => void act(() => send({ kind: 'open', url }));
  const [full, setFull] = useState(false), [note, setNote] = useState(''), root = useRef<HTMLDivElement | null>(null);
  const realFull = useRef(false);
  // Esc in Windows' full screen ends it: the browser goes back to the panel too.
  useEffect(() => { const changed = () => { if (document.fullscreenElement) realFull.current = true; else if (realFull.current) { realFull.current = false; setFull(false); } }; document.addEventListener('fullscreenchange', changed); return () => document.removeEventListener('fullscreenchange', changed); }, []);
  const [fit, setFit] = useState(() => localStorage.getItem('kairos.side.fit') !== '0');
  useEffect(() => {
    try { localStorage.setItem('kairos.side.fit', fit ? '1' : '0'); } catch { /* private window */ }
    if (!view?.active) return;
    const size = () => { const r = stage.current?.getBoundingClientRect(); void send(fit && r ? { kind: 'size', fit: true, width: r.width - 20, height: Math.max(400, r.height - 20) } : { kind: 'size', width: 1280, height: 800 }).catch(() => {}); };
    size(); if (!fit || !stage.current) return;
    let timer: ReturnType<typeof setTimeout> | null = null; const ro = new ResizeObserver(() => { if (timer) clearTimeout(timer); timer = setTimeout(size, 400); }); ro.observe(stage.current);
    return () => { ro.disconnect(); if (timer) clearTimeout(timer); };
  }, [fit, view?.active, id]);
  useEffect(() => { if (!typing.current) setAddress(view?.displayUrl || ''); }, [view?.displayUrl]);
  useEffect(() => { if (!view?.active) return; void send({ kind: 'watch' }).catch(() => {}); const t = setInterval(() => { if (document.visibilityState === 'visible') void send({ kind: 'watch' }).catch(() => {}); }, 8000); return () => clearInterval(t); }, [id, view?.active]);
  /** Where on the page a point of the picture is. */
  const at = (e: { clientX: number; clientY: number }) => { const img = stage.current?.querySelector('img'), r = img?.getBoundingClientRect(); if (!r || !view) return null; return { x: ((e.clientX - r.left) / r.width) * view.viewport.width, y: ((e.clientY - r.top) / r.height) * view.viewport.height }; };
  const mouse = (type: string) => (e: MouseEvent) => { const p = at(e); if (!p) return; if (type === 'down') stage.current?.focus(); e.preventDefault(); void send({ kind: 'mouse', type, ...p, button: e.button, clicks: e.detail, modifiers: mods(e) }).catch(() => {}); };
  let last = 0;
  const move = (e: MouseEvent) => { if (Date.now() - last < 60) return; last = Date.now(); const p = at(e); if (p) void send({ kind: 'mouse', type: 'move', ...p }).catch(() => {}); };
  const wheel = (e: WheelEvent) => { const p = at(e); if (p) void send({ kind: 'wheel', ...p, dx: e.deltaX, dy: e.deltaY }).catch(() => {}); };
  const key = (e: KeyboardEvent) => {
    if (ime.owns(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); void navigator.clipboard.readText().then(text => send({ kind: 'text', text })).catch(() => {}); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); void send({ kind: 'text', text: e.key }).catch(() => {}); return; }
    if (e.key === 'Tab' || e.key.length > 1 || e.ctrlKey || e.metaKey) { e.preventDefault(); void send({ kind: 'key', key: e.key, code: e.code, keyCode: e.keyCode, modifiers: mods(e) }).catch(() => {}); }
  };
  const toggleFull = () => {
    const next = !full; setFull(next);
    // The whole screen when Windows lets the window go full screen; else the browser fills the Kairos window.
    if (next) void root.current?.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  const signInYourself = () => void act(async () => { await send({ kind: 'normal-window', url: view?.url ?? '' }); setNote(say('A normal browser window opened with this page. Sign in there yourself (Google and "verify you are human" checks work there), tick "remember me", then close that window: this browser then uses the sign-in and keeps it.')); });
  return <div ref={root} className={`side-browser${full ? ' side-browser--full' : ''}`} onKeyDown={e => { if (e.key === 'Escape' && full && e.target === e.currentTarget) toggleFull(); }}>
    <form className="side-addr" onSubmit={e => { e.preventDefault(); typing.current = false; if (address.trim()) open(address); }}>
      <IconBtn name="chevron" size={15} title="Back" disabled={busy || !view?.active} onClick={() => void act(() => send({ kind: 'back' }))}/>
      <span className="side-fwd"><IconBtn name="chevron" size={15} title="Forward" disabled={busy || !view?.active} onClick={() => void act(() => send({ kind: 'forward' }))}/></span>
      <IconBtn name="refresh" size={15} title="Reload" disabled={busy || !view?.active} onClick={() => void act(() => send({ kind: 'reload' }))}/>
      <IconBtn name={fit ? 'contract' : 'expand'} size={15} title={fit ? say('Show the page at desktop size') : say('Fit the page to the panel, so it can be read')} disabled={busy || !view?.active} onClick={() => setFit(!fit)}/>
      <IconBtn name="globe" size={15} title={say('Sign in yourself, in a normal browser window (for Google, and sites that check you are human)')} disabled={busy} onClick={signInYourself}/>
      <IconBtn name={full ? 'contract' : 'fullscreen'} size={15} title={full ? say('Leave full screen (Esc)') : say('Full screen')} onClick={toggleFull}/>
      <input className="st-input" aria-label={say('Address or words to search')} placeholder={say('Address, or words to search')} value={address} onFocus={() => { typing.current = true; }} onBlur={() => { typing.current = false; }} onChange={e => setAddress(e.target.value)}/>
    </form>
    {note ? <p className="side-note side-note--action"><Icon name="info" size={14}/><span>{note}</span><button type="button" className="side-link" onClick={() => setNote('')}>{say('OK')}</button></p> : null}
    {chat && !full ? <Apps chat={chat} open={open} act={act} busy={busy}/> : null}
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {view?.active && view.frame ? <div ref={stage} className="side-stage" tabIndex={0} role="application" aria-label={say('The page. Click it to use it with the mouse and keyboard.')} {...ime.events} onMouseDown={mouse('down')} onMouseUp={mouse('up')} onMouseMove={move} onWheel={wheel} onKeyDown={key} onContextMenu={e => e.preventDefault()}>
      <img src={view.frame} alt={view.title || say('The page')} draggable={false} style={{ aspectRatio: `${view.viewport.width} / ${view.viewport.height}` }}/>
      {view.status !== 'idle' && view.steps.at(-1) && Date.now() - view.steps.at(-1)!.at < 6000 && !view.steps.at(-1)!.label.startsWith('You ') ? <p className="side-stage__agent"><Icon name="bolt" size={13}/>{view.steps.at(-1)!.label}</p> : null}
    </div> : <div className="side-empty"><Icon name="globe" size={28}/><p>{say('Type an address above. The agent uses this same browser, so you can sign in for it, or watch what it does.')}</p></div>}
  </div>;
}
