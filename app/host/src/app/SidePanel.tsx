import '../styles/side.css';
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useBrowserView } from '../lib/browser-view';
import { useLocation } from '../lib/router';
import { useStore } from '../lib/store';
import { say } from '../lib/say';
import { SIDE_TABS, setSide, showSide, useSide, type SideTab } from '../lib/side';
import { Icon, IconBtn, type IconName } from '../components/ui';
import { BrowserTab } from '../components/side/BrowserTab';
import { TerminalTab } from '../components/side/TerminalTab';
import { FilesTab } from '../components/side/FilesTab';
import { ChangesTab } from '../components/side/ChangesTab';
import { ActivityTab } from '../components/side/ActivityTab';
import { TasksTab } from '../components/side/TasksTab';
import { ArtifactsTab } from '../components/side/ArtifactsTab';
import { MemoryTab } from '../components/side/MemoryTab';
import { VaultTab } from '../components/side/VaultTab';

/**
 * The side panel, beside every screen: Browser (with the project's apps), Terminal, Files, Changes, Activity and Tasks. A strip of icons on the right
 * opens it; Ctrl+J shows or hides it. It follows the chat that is open.
 */
const TABS: Record<SideTab, { icon: IconName; label: string }> = {
  browser: { icon: 'globe', label: 'Browser' }, terminal: { icon: 'terminal', label: 'Terminal' }, files: { icon: 'folder', label: 'Files' },
  changes: { icon: 'diff', label: 'Changes' }, activity: { icon: 'activity', label: 'Activity' }, tasks: { icon: 'clock', label: 'Tasks' }, artifacts: { icon: 'layers', label: 'Artifacts' }, memory: { icon: 'memory', label: 'Memory' }, vault: { icon: 'shield', label: 'Vault' },
};

export function SidePanel() {
  const side = useSide(), location = useLocation(), active = useStore(s => s.activeSession);
  const chat = location.route === 'chat' ? location.param ?? active ?? null : active ?? null;
  const browser = useBrowserView(chat ?? 'side'), started = useRef<string>('');
  // The agent opens a page: the Browser tab comes to the front once, so the person sees it; closing the panel again is theirs.
  useEffect(() => { const key = browser?.active ? `${chat}:${browser.steps[0]?.id ?? ''}` : ''; if (key && started.current !== key) { if (started.current && !browser!.steps.at(-1)?.label.startsWith('You ')) showSide('browser'); started.current = key; } }, [browser?.active, browser?.steps[0]?.id]);
  useEffect(() => { const toggle = () => setSide({ open: !side.open }); window.addEventListener('strata:side-toggle', toggle); return () => window.removeEventListener('strata:side-toggle', toggle); }, [side.open]);
  const drag = (e: ReactPointerEvent) => {
    e.preventDefault(); const startX = e.clientX, startW = side.width, target = e.currentTarget as HTMLElement; target.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => setSide({ width: Math.max(340, Math.min(window.innerWidth - 480, startW + startX - m.clientX)) });
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up);
  };
  return <>
    {side.open ? <aside className="side" style={{ width: side.width }} aria-label={say('Side panel')}>
      <div className="side__grip" role="separator" aria-orientation="vertical" aria-label={say('Panel width')} tabIndex={0} onPointerDown={drag} onKeyDown={e => { if (e.key === 'ArrowLeft') setSide({ width: Math.min(window.innerWidth - 480, side.width + 40) }); if (e.key === 'ArrowRight') setSide({ width: Math.max(340, side.width - 40) }); }}/>
      <header className="side__head"><Icon name={TABS[side.tab].icon} size={16}/><h2>{TABS[side.tab].label}</h2><span className="spacer"/><IconBtn name="x" size={16} title={say('Close the panel (Ctrl+J)')} onClick={() => setSide({ open: false })}/></header>
      <div className="side__body">
        {side.tab === 'browser' ? <BrowserTab chat={chat}/> : side.tab === 'terminal' ? <TerminalTab chat={chat}/> : side.tab === 'files' ? <FilesTab chat={chat}/> : side.tab === 'changes' ? <ChangesTab chat={chat}/> : side.tab === 'activity' ? <ActivityTab chat={chat}/> : side.tab === 'vault' ? <VaultTab/> : side.tab === 'memory' ? <MemoryTab/> : side.tab === 'artifacts' ? <ArtifactsTab/> : <TasksTab/>}
      </div>
    </aside> : null}
    <nav className="side-strip" aria-label={say('Side panel')}>
      {SIDE_TABS.map(t => <button key={t} type="button" className="side-strip__btn" aria-pressed={side.open && side.tab === t} title={`${TABS[t].label}${t === 'browser' && browser?.active ? say(' · a page is open') : ''}`} aria-label={TABS[t].label} onClick={() => showSide(t, true)}>
        <Icon name={TABS[t].icon} size={18}/>{t === 'browser' && browser?.active ? <span className="side-strip__live" aria-hidden="true"/> : null}
      </button>)}
    </nav>
  </>;
}
