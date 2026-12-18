/** The side panel's state: open or not, which tab, how wide. Kept in this window only. */
import { useEffect, useState } from 'react';

export type SideTab = 'browser' | 'terminal' | 'files' | 'changes' | 'activity' | 'tasks' | 'artifacts' | 'memory' | 'vault';
export const SIDE_TABS: SideTab[] = ['browser', 'terminal', 'files', 'changes', 'activity', 'tasks', 'artifacts', 'memory', 'vault'];
const KEY = 'kairos.side.v1';
interface Side { open: boolean; tab: SideTab; width: number }
const read = (): Side => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? ''); return { open: s.open === true, tab: SIDE_TABS.includes(s.tab) ? s.tab : 'browser', width: Number.isFinite(s.width) ? s.width : 520 }; } catch { return { open: false, tab: 'browser', width: 520 }; } };
let state = read();
const listeners = new Set<() => void>();
export function setSide(patch: Partial<Side>) { state = { ...state, ...patch }; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window */ } listeners.forEach(l => l()); }
/** Opens a tab; the open tab's own button closes the panel again. */
export const showSide = (tab: SideTab, toggle = false) => setSide(toggle && state.open && state.tab === tab ? { open: false } : { open: true, tab });
export function useSide() {
  const [, tick] = useState(0);
  useEffect(() => { const l = () => tick(n => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  return state;
}
/** Re-run `load` when the host says something of this panel changed (the 'side' event), and every `ms` while it is shown. */
export function useSideEvent(load: () => void, deps: unknown[], { what = null, ms = 0 }: { what?: string | null; ms?: number } = {}) {
  useEffect(() => {
    load();
    const on = (e: Event) => { const d = (e as CustomEvent).detail as { what?: string } | undefined; if (!what || d?.what === what) load(); };
    window.addEventListener('strata:side', on);
    const timer = ms ? setInterval(() => { if (document.visibilityState === 'visible') load(); }, ms) : null;
    return () => { window.removeEventListener('strata:side', on); if (timer) clearInterval(timer); };
  }, deps);
}
export const sizeText = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
export const when = (at: string | number) => { const d = new Date(at), m = Math.round((Date.now() - d.getTime()) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : d.toLocaleDateString(); };
