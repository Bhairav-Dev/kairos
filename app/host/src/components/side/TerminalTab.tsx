import '@xterm/xterm/css/xterm.css';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/client';
import { say } from '../../lib/say';
import { useSideEvent } from '../../lib/side';
import { ErrorNotice, Icon, IconBtn } from '../ui';

/** Real shells of this computer, beside the chat, starting in the chat's folder. They keep running when the panel closes; Kairos ends them when it quits. */
interface Term { id: string; title: string; cwd: string; running: boolean; code: number | null }

function Screen({ term, shown }: { term: Term; shown: boolean }) {
  const box = useRef<HTMLDivElement>(null), xterm = useRef<{ t: Terminal; fit: FitAddon } | null>(null);
  useEffect(() => {
    const css = getComputedStyle(document.documentElement), v = (n: string, d: string) => css.getPropertyValue(n).trim() || d;
    const t = new Terminal({ fontFamily: 'Cascadia Mono, Consolas, ui-monospace, monospace', fontSize: 13, cursorBlink: true, scrollback: 5000, allowProposedApi: false,
      theme: { background: v('--st-surface', '#111'), foreground: v('--st-ink', '#eee'), cursor: v('--st-accent', '#f3bf41'), selectionBackground: v('--st-accent-tint', '#444') } });
    const fit = new FitAddon(); t.loadAddon(fit); t.open(box.current!); xterm.current = { t, fit };
    let queue = '', timer: ReturnType<typeof setTimeout> | null = null;
    t.onData(d => { queue += d; timer ??= setTimeout(() => { const data = queue; queue = ''; timer = null; void api.post(`/api/side/terminals/${term.id}/input`, { data }).catch(() => {}); }, 8); });
    t.onResize(({ cols, rows }) => { void api.post(`/api/side/terminals/${term.id}/size`, { cols, rows }).catch(() => {}); });
    const stop = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/side/terminals/${term.id}/stream`, { headers: { 'x-strata-client': 'Kairos window' }, signal: stop.signal });
        const reader = res.body!.getReader(), dec = new TextDecoder(); let rest = '';
        for (;;) {
          const { value, done } = await reader.read(); if (done) break;
          rest += dec.decode(value, { stream: true }); const lines = rest.split('\n'); rest = lines.pop() ?? '';
          for (const l of lines) { if (!l) continue; const m = JSON.parse(l) as { data?: string; exit?: number; first?: boolean }; if (m.first) t.reset(); if (m.data) t.write(m.data); if (m.exit !== undefined) t.write(`\r\n\x1b[90m${say('(ended with code {0})', [m.exit])}\x1b[0m\r\n`); }
        }
      } catch { /* the panel closed */ }
    })();
    const ro = new ResizeObserver(() => { try { if (box.current?.offsetWidth) fit.fit(); } catch { /* not laid out */ } }); ro.observe(box.current!);
    return () => { stop.abort(); ro.disconnect(); t.dispose(); };
  }, [term.id]);
  useEffect(() => { if (shown) setTimeout(() => { try { xterm.current?.fit.fit(); xterm.current?.t.focus(); } catch { /* hidden */ } }, 30); }, [shown]);
  return <div ref={box} className="side-xterm" hidden={!shown}/>;
}

export function TerminalTab({ chat }: { chat: string | null }) {
  const [list, setList] = useState<{ available: boolean; terminals: Term[] } | null>(null), [current, setCurrent] = useState<string | null>(null), [error, setError] = useState('');
  const load = () => { void api.get<{ available: boolean; terminals: Term[] }>('/api/side/terminals').then(r => { setList(r); setCurrent(c => (c && r.terminals.some(t => t.id === c) ? c : r.terminals.at(-1)?.id ?? null)); }, e => setError(String(e?.message ?? e))); };
  useSideEvent(load, [], { what: 'terminals' });
  const start = () => { if (!chat) { setError(say('Open a chat first: a terminal starts in its folder.')); return; } setError(''); void api.post<Term>('/api/side/terminals', { chat, cols: 100, rows: 30 }).then(t => { setCurrent(t.id); load(); }, e => setError(e instanceof Error ? e.message : String(e))); };
  useEffect(() => { if (list && list.available && !list.terminals.length && chat) start(); }, [list?.available, list?.terminals.length === 0]);
  if (list && !list.available) return <div className="side-empty"><Icon name="terminal" size={28}/><p>{say('The terminal part of Kairos is missing. Reinstall Kairos.')}</p></div>;
  return <div className="side-terms">
    <div className="side-subtabs" role="tablist" aria-label={say('Terminals')}>
      {list?.terminals.map(t => <span key={t.id} className="side-subtab" data-on={t.id === current || undefined}>
        <button type="button" role="tab" aria-selected={t.id === current} onClick={() => setCurrent(t.id)} title={t.cwd}>{t.title}{t.running ? '' : say(' (ended)')}</button>
        <IconBtn name="x" size={13} title={say('Close {0}', [t.title])} onClick={() => void api.del(`/api/side/terminals/${t.id}`).then(load)}/>
      </span>)}
      <IconBtn name="plus" size={15} title={say('New terminal')} onClick={start}/>
    </div>
    {error ? <ErrorNotice message={error} onDismiss={() => setError('')}/> : null}
    {list?.terminals.map(t => <Screen key={t.id} term={t} shown={t.id === current}/>)}
    {list && !list.terminals.length && !chat ? <div className="side-empty"><Icon name="terminal" size={28}/><p>{say('Open a chat. Its terminal starts in the chat\'s folder.')}</p></div> : null}
  </div>;
}
