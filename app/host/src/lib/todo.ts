/** The to-do list as the host keeps it (server/todo.mjs). */
import { useEffect, useState } from 'react';
import { api } from './client';

export type TodoStatus = 'queued' | 'running' | 'checking' | 'waiting' | 'done' | 'attention' | 'stopped';
export interface TodoAsk { kind: 'approval' | 'question'; text: string; preview?: string | null; questions?: { id: string; question: string; options: string[] }[] }
export interface TodoJob { id: string; title: string; prompt: string; doneWhen: string; folder: string | null; mode: 'manual' | 'plan' | 'bypass'; check: boolean; status: TodoStatus; chatId: string | null; ask: TodoAsk | null; held?: boolean; line: string | null; error: string | null; result?: string; fixes: number; checks: { result: 'pass' | 'fail' | 'unsure'; text: string }[]; startedAt: string | null; finishedAt: string | null }
export interface TodoState { on: boolean; startAt: string | null; blocked: 'no-model' | 'no-agent' | 'chatting' | null; counts: Record<Exclude<TodoStatus, 'checking'>, number>; jobs: TodoJob[] }

/** The list, read again whenever the host says it changed (and every few seconds, in case an event was missed). */
export function useTodo() {
  const [list, setList] = useState<TodoState | null>(null), [error, setError] = useState('');
  useEffect(() => {
    let alive = true, asking = false, again = false;
    const load = async () => {
      if (asking) { again = true; return; }
      asking = true;
      try { const next = await api.get<TodoState>('/api/todo'); if (alive) { setList(next); setError(''); } }
      catch (e) { if (alive) setError(e instanceof Error ? e.message : String(e)); }
      finally { asking = false; if (again && alive) { again = false; void load(); } }
    };
    void load();
    const changed = () => void load(), timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000);
    window.addEventListener('strata:todo', changed);
    return () => { alive = false; clearInterval(timer); window.removeEventListener('strata:todo', changed); };
  }, []);
  return { list, error, setList };
}

/** "One job per line": the lines of a text without their list marks. */
export const jobLines = (text: string) => text.split('\n').map(l => l.trim().replace(/^([-*]|\d+[.)])\s+/, '')).filter(Boolean);

export const spent = (job: Pick<TodoJob, 'startedAt' | 'finishedAt'>, now = Date.now()) => {
  if (!job.startedAt) return '';
  const m = Math.round(((job.finishedAt ? Date.parse(job.finishedAt) : now) - Date.parse(job.startedAt)) / 60_000);
  return m < 1 ? 'under 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
