/**
 * Helpers on an online model, kept on a short leash.
 *
 * One switch: Off (no helper tools at all), This computer (helpers run on the local model), Online (helpers run on one chosen model of a
 * connection, such as OpenRouter or Experiential Labs). The local model stays in charge either way.
 *
 * Online helpers' requests go through this host (the `~h` route of agent/profile.mjs, forwarded by agent/llm-shape.mjs), and before each
 * one Kairos checks:
 * - the internet: no answer from the connection's address in the last minute, and online helpers are off by themselves; the helper is told
 *   so and the main agent goes on alone. The window and the terminal say so once.
 * - the money: what this job and today have cost so far, against the person's limits. Over a limit, the request is refused, not sent.
 * After each reply it writes down what it cost: the provider's own figure when it gives one (OpenRouter does when asked), else the tokens
 * times the prices the person set for that model. A model with neither is refused while limits are on, so a limit always holds.
 * The limit stops the next request; one request already under way finishes, so the last one can go a little over.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const HELPER_DEFAULTS = { mode: 'local', connectionId: null, modelId: null, perJob: 1, perDay: 5, priceIn: null, priceOut: null };
const MODES = ['off', 'local', 'online'];
const money = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; };
const price = v => { if (v === null || v === '' || v === undefined) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };

export function normalizeHelpers(raw, previous = HELPER_DEFAULTS) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const p = { ...HELPER_DEFAULTS, ...previous };
  return {
    mode: MODES.includes(r.mode) ? r.mode : p.mode,
    connectionId: r.connectionId === undefined ? p.connectionId : r.connectionId ? String(r.connectionId).slice(0, 80) : null,
    modelId: r.modelId === undefined ? p.modelId : r.modelId ? String(r.modelId).slice(0, 200) : null,
    perJob: r.perJob === undefined ? p.perJob : money(r.perJob) ?? p.perJob,
    perDay: r.perDay === undefined ? p.perDay : money(r.perDay) ?? p.perDay,
    priceIn: r.priceIn === undefined ? p.priceIn : price(r.priceIn),
    priceOut: r.priceOut === undefined ? p.priceOut : price(r.priceOut),
  };
}

const day = t => new Date(t).toISOString().slice(0, 10);

/** Usage from a reply as it streams (SSE) or whole (JSON): the last `usage` object seen, with OpenRouter's `cost` when present. */
export class UsageTap {
  constructor(sse) { this.sse = sse; this.rest = ''; this.whole = ''; this.usage = null; this.model = null; }
  push(chunk) {
    const text = chunk.toString('utf8');
    if (!this.sse) { if (this.whole.length < 4_000_000) this.whole += text; return; }
    this.rest += text;
    const lines = this.rest.split('\n'); this.rest = lines.pop();
    for (const line of lines) this.line(line);
  }
  line(line) {
    const m = /^data:\s*(\{.*\})\s*$/.exec(line.trim());
    if (!m) return;
    try { const o = JSON.parse(m[1]); if (o.usage) this.usage = o.usage; if (o.model) this.model = o.model; } catch { /* a line that is not JSON */ }
  }
  end() {
    if (this.sse) { if (this.rest) this.line(this.rest); return this.usage; }
    try { const o = JSON.parse(this.whole); this.usage = o.usage ?? null; this.model = o.model ?? null; } catch { /* not JSON */ }
    return this.usage;
  }
}

/**
 * @param settings  () → the normalized settings
 * @param connections () → the app's connections (id, name, baseUrl, provider)
 * @param jobs      () → the jobs running now: [{ id, since }] (a chat's turn)
 */
export function createOnlineHelpers({ settings, connections, jobs = () => [], ledgerFile, now = Date.now, probe = defaultProbe, notify = () => {}, probeEveryMs = 60_000 }) {
  let net = { reachable: null, checkedAt: 0, address: null };
  let entries = null;

  function load() {
    if (entries) return entries;
    entries = [];
    try {
      if (existsSync(ledgerFile)) for (const line of readFileSync(ledgerFile, 'utf8').split('\n')) { if (!line.trim()) continue; try { entries.push(JSON.parse(line)); } catch { /* a torn line */ } }
    } catch { /* an unreadable ledger is a new one */ }
    return entries;
  }
  const connection = () => { const s = settings(); return (connections() ?? []).find(c => c.id === s.connectionId) ?? null; };
  const spentToday = () => load().filter(e => day(e.at) === day(now())).reduce((n, e) => n + (e.cost ?? 0), 0);
  const spentOn = job => load().filter(e => e.jobs?.includes(job)).reduce((n, e) => n + (e.cost ?? 0), 0);
  const jobKey = j => `${j.id}@${j.since}`;
  const reportsCost = c => /openrouter\.ai/i.test(c?.baseUrl ?? '') || c?.provider === 'openrouter';

  async function checkNet(force = false) {
    const c = connection();
    if (!c) return net;
    if (!force && net.address === c.baseUrl && now() - net.checkedAt < probeEveryMs) return net;
    const was = net.reachable;
    const reachable = await probe(c.baseUrl).catch(() => false);
    net = { reachable, checkedAt: now(), address: c.baseUrl };
    if (was !== null && was !== reachable) notify(reachable ? 'back' : 'offline', c);
    else if (was === null && !reachable) notify('offline', c);
    return net;
  }

  /** May an online helper's request go now? `{ ok }` or `{ ok: false, message }` (the words the helper and the agent read). */
  async function allow() {
    const s = settings(), c = connection();
    if (s.mode !== 'online' || !c || !s.modelId) return { ok: false, message: 'Online helpers are switched off in Kairos. Do this part yourself, on this computer.' };
    const n = await checkNet();
    if (!n.reachable) return { ok: false, message: `There is no internet connection to ${c.name}, so online helpers are off for now. Do this part yourself, on this computer.` };
    if (s.priceIn === null && !reportsCost(c)) return { ok: false, message: `Kairos does not know what ${s.modelId} costs, so it cannot keep the spending limit. The person sets its price in Settings (Helpers) or with \`kairos helpers price\`. Do this part yourself for now.` };
    if (s.perDay > 0 && spentToday() >= s.perDay) return { ok: false, message: `Today's limit for online helpers ($${s.perDay.toFixed(2)}) is reached. Do the rest yourself, on this computer.` };
    for (const j of jobs()) if (s.perJob > 0 && spentOn(jobKey(j)) >= s.perJob) return { ok: false, message: `This job's limit for online helpers ($${s.perJob.toFixed(2)}) is reached. Do the rest yourself, on this computer.` };
    return { ok: true };
  }

  /** The request body, asking the provider to report usage (and OpenRouter its cost). */
  function shape(body) {
    const c = connection();
    const out = { ...body };
    if (out.stream) out.stream_options = { ...(out.stream_options ?? {}), include_usage: true };
    if (reportsCost(c)) out.usage = { ...(out.usage ?? {}), include: true };
    return out;
  }

  /** Writes down one reply's usage. */
  function record(usage, model = null) {
    const s = settings();
    const tokensIn = Number(usage?.prompt_tokens ?? usage?.input_tokens ?? 0) || 0, tokensOut = Number(usage?.completion_tokens ?? usage?.output_tokens ?? 0) || 0;
    const reported = Number(usage?.cost);
    const priced = s.priceIn !== null ? (tokensIn * s.priceIn + tokensOut * (s.priceOut ?? s.priceIn)) / 1e6 : null;
    const cost = Number.isFinite(reported) ? reported : priced;
    const entry = { at: new Date(now()).toISOString(), connection: s.connectionId, model: model ?? s.modelId, tokensIn, tokensOut, cost: cost ?? 0, how: Number.isFinite(reported) ? 'reported' : priced !== null ? 'priced' : 'unknown', jobs: jobs().map(jobKey) };
    load().push(entry);
    try { mkdirSync(dirname(ledgerFile), { recursive: true }); appendFileSync(ledgerFile, `${JSON.stringify(entry)}\n`); } catch { /* the count in memory still holds */ }
    return entry;
  }

  function status() {
    const s = settings(), c = connection();
    return {
      settings: s,
      connection: c ? { id: c.id, name: c.name } : null,
      online: s.mode === 'online' ? { reachable: net.reachable, checkedAt: net.checkedAt ? new Date(net.checkedAt).toISOString() : null } : null,
      spent: { today: Math.round(spentToday() * 10000) / 10000, running: jobs().map(j => ({ job: j.id, spent: Math.round(spentOn(jobKey(j)) * 10000) / 10000 })) },
      reportsCost: reportsCost(c),
      recent: load().slice(-20).reverse(),
    };
  }

  return { allow, shape, record, status, checkNet, spentToday, connection };
}

/**
 * A refused request answered as the helper's own short reply, so the helper ends with the reason and the agent that started it reads it
 * (an HTTP error loses its words on the way: the agent only heard that the helper failed). Nothing is sent anywhere and nothing is spent.
 */
export function refusalReply(requestBody, message) {
  const model = requestBody?.model ?? 'online-helper', text = `[Kairos] ${message}`;
  if (requestBody?.stream) {
    const chunk = o => `data: ${JSON.stringify({ id: 'kairos-refused', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, ...o })}\n\n`;
    return { type: 'text/event-stream', body: chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: text } }] }) + chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + (requestBody.stream_options?.include_usage ? chunk({ choices: [], usage: { prompt_tokens: 0, completion_tokens: 0 } }) : '') + 'data: [DONE]\n\n' };
  }
  return { type: 'application/json', body: JSON.stringify({ id: 'kairos-refused', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 0, completion_tokens: 0 } }) };
}

/** Is the address answering at all? Any HTTP answer counts (401 included); no answer in 5 s does not. */
async function defaultProbe(baseUrl) {
  try { await fetch(`${String(baseUrl).replace(/\/+$/, '')}/models`, { method: 'GET', signal: AbortSignal.timeout(5000) }); return true; }
  catch { return false; }
}
