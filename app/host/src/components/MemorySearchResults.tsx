import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import { say } from '../lib/say';

interface Hit { chat: string; msg: string; role: string; at: string | null; title: string | null; text: string; window?: string; score?: number }

/**
 * Below the chat search (Sidebar's "All chats"): passages of earlier chats that match the words by meaning too (server/memory/),
 * so "the shirt shop" finds a chat about "the clothing store". The same search as `kairos recall`.
 */
export function MemorySearchResults({ query, onOpen }: { query: string; onOpen: (chat: string) => void }) {
  const [hits, setHits] = useState<Hit[] | null>(null), [how, setHow] = useState(''), [busy, setBusy] = useState(false);
  const q = query.trim();
  useEffect(() => {
    if (q.length < 3) { setHits(null); return; }
    let live = true; setBusy(true);
    const t = setTimeout(() => void api.get<{ results: Hit[]; how: string }>(`/api/recall?q=${encodeURIComponent(q)}&limit=6`)
      .then(r => { if (live) { setHits(r.results.filter(h => h.score === undefined || h.score >= 0.05)); setHow(r.how); } })
      .catch(() => { if (live) setHits([]); }).finally(() => { if (live) setBusy(false); }), 450);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  if (q.length < 3) return null;
  return <div className="stack" aria-live="polite">
    <span className="xs muted">{busy ? say('Searching what was said in every chat…') : say('Said in earlier chats (by {0})', [how])}</span>
    {hits?.map(h => <button key={`${h.chat}:${h.msg}`} className="recent-chat" onClick={() => onOpen(h.chat)}>
      <span>{h.title || say('Untitled chat')}</span>
      <span className="xs muted">{(h.at ?? '').slice(0, 10)} · {h.role === 'user' ? say('you') : 'Kairos'}: {(h.window ?? h.text).replace(/\s+/g, ' ').slice(0, 140)}</span>
    </button>)}
    {hits && !hits.length && !busy ? <span className="small muted">{say('Nothing in earlier chats matches well.')}</span> : null}
  </div>;
}
