/**
 * Runs memory's two models on the processor (the graphics card belongs to the chat model):
 * - the embedder: llama.cpp's llama-server with Qwen3-Embedding, on a free local port;
 * - the re-ranker: rerank-worker.mjs, a process of its own.
 * Both start at their first use and stop after a quiet spell, so memory costs no memory while it is not used.
 */
import { spawn as spawnProcess, fork as forkProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
export const QUERY_INSTRUCTION = 'Instruct: Given a question about earlier conversations, retrieve the passages that answer it\nQuery: ';
const BATCH = 16, MAX_CHARS = 6000;

const freePort = () => new Promise((ok, no) => { const s = createServer(); s.unref(); s.on('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

export function normalize(v) {
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
  const out = new Float32Array(v.length); for (let i = 0; i < v.length; i++) out[i] = v[i] / n; return out;
}

export function createMemoryEngine({ parts, threads = 4, idleMs = 15 * 60_000, spawn = spawnProcess, fork = forkProcess, fetchImpl = fetch, log = () => {} }) {
  let embedder = null, reranker = null;   // { proc, port|pending, ready: Promise, idle }
  const touch = h => { clearTimeout(h.idle); h.idle = setTimeout(() => stopOne(h), idleMs); h.idle.unref?.(); };
  function stopOne(h) {
    clearTimeout(h?.idle);
    try { h?.proc?.kill(); } catch { /* already gone */ }
    if (h === embedder) embedder = null;
    if (h === reranker) { for (const [, w] of reranker.pending) w.no(new Error('The re-ranker stopped.')); reranker = null; }
  }

  function startEmbedder() {
    const h = { proc: null, port: 0, idle: null };
    h.ready = (async () => {
      h.port = await freePort();
      const exe = parts.path('engine', 'llama-server.exe'), model = parts.path('embed', 'Qwen3-Embedding-0.6B-Q8_0.gguf');
      h.proc = spawn(exe, ['-m', model, '--embedding', '--pooling', 'last', '-t', String(threads), '-c', '8192', '-ub', '2048', '-b', '2048',
        '-ngl', '0', '--host', '127.0.0.1', '--port', String(h.port), '--no-webui'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let tail = '';
      h.proc.stderr?.on('data', d => { tail = (tail + d).slice(-2000); });
      h.proc.on('exit', code => { if (embedder === h) { embedder = null; log(`memory: the embedder stopped (${code})`); } });
      for (let i = 0; i < 240; i++) {
        if (h.proc.exitCode !== null) throw new Error(`The embedder did not start: ${tail.trim().split('\n').pop() ?? h.proc.exitCode}`);
        try { const r = await fetchImpl(`http://127.0.0.1:${h.port}/health`); if (r.ok) return; } catch { /* not listening yet */ }
        await new Promise(r => setTimeout(r, 250));
      }
      throw new Error('The embedder took more than a minute to start.');
    })();
    h.ready.catch(() => stopOne(h));
    return h;
  }

  /** Vectors for `texts` (unit length). `query: true` adds the instruction Qwen3-Embedding expects before a question. */
  async function embed(texts, { query = false } = {}) {
    embedder ??= startEmbedder();
    const h = embedder; await h.ready; touch(h);
    const out = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const input = texts.slice(i, i + BATCH).map(t => (query ? QUERY_INSTRUCTION : '') + String(t).slice(0, MAX_CHARS));
      const r = await fetchImpl(`http://127.0.0.1:${h.port}/v1/embeddings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input }) });
      if (!r.ok) throw new Error(`The embedder answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = await r.json();
      for (const d of j.data.sort((a, b) => a.index - b.index)) out.push(normalize(d.embedding));
      touch(h);
    }
    return out;
  }

  function startReranker() {
    const h = { proc: null, pending: new Map(), next: 1, idle: null };
    h.proc = fork(join(HERE, 'rerank-worker.mjs'), [], { env: { ...process.env, MEMORY_RUNTIME: parts.path('runtime'), MEMORY_RERANK: parts.path('rerank'), MEMORY_THREADS: String(threads) }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true });
    h.proc.on('message', m => { const w = h.pending.get(m.id); if (!w) return; h.pending.delete(m.id); m.error ? w.no(new Error(m.error)) : w.ok(m.scores); });
    h.proc.on('exit', () => { if (reranker === h) stopOne(h); });
    return h;
  }

  /** Scores 0..1 for how well each passage answers `query`. */
  async function rerank(query, docs) {
    if (!docs.length) return [];
    reranker ??= startReranker();
    const h = reranker; touch(h);
    const id = h.next++;
    const scores = await new Promise((ok, no) => { h.pending.set(id, { ok, no }); h.proc.send({ id, query, docs }); });
    touch(h);
    return scores;
  }

  return {
    embed, rerank,
    state: () => ({ embedder: embedder ? 'on' : 'off', reranker: reranker ? 'on' : 'off' }),
    stop: () => { stopOne(embedder); stopOne(reranker); },
  };
}
