/** Talks to the running Kairos app's local server. The terminal and the window share its chats, agent, approvals and model. */
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_PORT } from '../server/shell-prefs.mjs';

export class KairosError extends Error {
  constructor(message, { status = 0, code = '' } = {}) { super(message); this.status = status; this.code = code; }
}

/** The port the app was told to use (Settings > App port), else its usual one. */
export function appPort(env = process.env) {
  if (env.KAIROS_PORT) return Number(env.KAIROS_PORT);
  try { const p = JSON.parse(readFileSync(join(dirname(env.STRATA_COMPONENTS_DIR), 'shell-prefs.json'), 'utf8')).port; if (Number.isInteger(p) && p > 0) return p; } catch { /* no choice made */ }
  return DEFAULT_PORT;
}

export function createApi({ base, fetcher = fetch }) {
  const headers = { 'content-type': 'application/json', 'x-strata-client': 'Kairos terminal' };
  const failure = async res => {
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    return new KairosError(body?.error?.message ?? body?.error ?? body?.message ?? `The app answered ${res.status}.`, { status: res.status, code: body?.code ?? '' });
  };
  async function call(method, path, body, extra = {}) {
    let res;
    try { res = await fetcher(base + path, { method, headers: { ...headers, ...extra }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }); }
    catch { throw new KairosError('Kairos is not running.', { code: 'offline' }); }
    if (!res.ok) throw await failure(res);
    return res.json();
  }
  return {
    get: path => call('GET', path),
    post: (path, body = {}) => call('POST', path, body),
    put: (path, body, extra) => call('PUT', path, body, extra),
    patch: (path, body = {}) => call('PATCH', path, body),
    remove: path => call('DELETE', path),
    async up() {
      try { const s = await call('GET', '/api/health'); return s?.ok === true; } catch { return false; }
    },
    /** One agent turn: every frame as it comes. Ends when the turn ends. */
    async stream(body, onFrame, signal) {
      let res;
      try { res = await fetcher(`${base}/api/chat/stream`, { method: 'POST', headers, body: JSON.stringify(body), signal }); }
      catch (e) { if (signal?.aborted) return; throw new KairosError('Kairos is not running.', { code: 'offline', cause: e }); }
      if (!res.ok) throw await failure(res);
      let rest = '';
      const decoder = new TextDecoder();
      for await (const chunk of res.body) {
        rest += decoder.decode(chunk, { stream: true });
        const lines = rest.split('\n');
        rest = lines.pop();
        for (const line of lines) if (line.trim()) await onFrame(JSON.parse(line));
      }
      if (rest.trim()) await onFrame(JSON.parse(rest));
    },
  };
}

/** Kairos.exe beside the host folder (the installed layout), or null in a source checkout. */
export function appProgram(hostDir) {
  const exe = join(hostDir, '..', 'Kairos.exe');
  return existsSync(exe) ? exe : null;
}

export async function startApp(exe, api, { timeoutMs = 45_000, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  spawn(exe, [], { detached: true, stdio: 'ignore', cwd: dirname(exe) }).unref();
  for (const end = Date.now() + timeoutMs; Date.now() < end;) { if (await api.up()) return true; await wait(400); }
  return false;
}

/**
 * Where the engine tools find the model the app has loaded, as the two variables they read. The app gives its model a port from 18500 up and
 * a key of its own for every load; the tools would look at 8080 (where `kairos launch` serves) and see nothing. The key stays on this
 * computer: it is read from the run file the app wrote for this user. Null when no model is loaded or another server was named.
 */
export async function loadedModelAddress(api, env = process.env) {
  if (env.STRATA_URL || env.STRATA_CONNECTION) return null;
  let instances;
  try { instances = (await api.get('/api/native')).instances ?? []; } catch { return null; }
  const model = instances.find(i => i.status === 'ready' && Number.isInteger(i.port) && /^[\w-]+$/.test(i.id ?? ''));
  if (!model) return null;
  let key = null;
  try { key = JSON.parse(readFileSync(join(env.STRATA_HOME, 'data', 'native-instances', `${model.id}.json`), 'utf8')).api_key; } catch { /* the tool says that a key is needed */ }
  return { STRATA_URL: `http://127.0.0.1:${model.port}`, ...(key ? { STRATA_API_KEY: key } : {}) };
}

/* ---- chats: the same files the window shows ---- */
const id = kind => `${kind}_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
const now = () => new Date().toISOString();

export function newChat({ folder, preferences }) {
  return { id: id('s'), title: 'New conversation', defaultTitle: true, createdAt: now(), updatedAt: now(), messages: [], workspace: folder, tokensIn: 0, tokensOut: 0, preferences };
}
export const userMessage = text => ({ id: id('m'), role: 'user', content: text, at: now() });
export const replyMessage = () => ({ id: id('m'), role: 'assistant', content: '', at: now() });

/** What the model is told of the earlier messages, the way the window sends it. */
export const historyOf = chat => chat.messages.filter(m => m.content).map(m => ({ role: m.role, content: m.content }));

/** Applies one frame of an answer to the saved reply. */
export function applyFrame(reply, chat, frame) {
  if (frame.type === 'delta') reply.content += frame.text ?? '';
  else if (frame.type === 'reasoning') reply.reasoning = (reply.reasoning ?? '') + (frame.text ?? '');
  else if (frame.type === 'start') { reply.model = String(frame.model ?? ''); if (Number(frame.contextMax)) reply.contextMax = Number(frame.contextMax); }
  else if (frame.type === 'agent-tool' && frame.tool?.id) {
    const tools = reply.tools ??= [];
    const at = tools.findIndex(t => t.id === frame.tool.id);
    if (at < 0) tools.push({ ...frame.tool, live: true }); else tools[at] = { ...tools[at], ...frame.tool, live: true };
  } else if (frame.type === 'context' && Number(frame.contextTokens) > 0) { reply.contextUsed = Number(frame.contextTokens); if (Number(frame.contextMax)) reply.contextMax = Number(frame.contextMax); }
  else if (frame.type === 'error') reply.error = String(frame.message ?? 'The answer stopped.');
  else if (frame.type === 'done') {
    if (typeof frame.durationMs === 'number') reply.durationMs = frame.durationMs;
    if (typeof frame.tokensOut === 'number') { reply.tokens = frame.tokensOut; chat.tokensOut += frame.tokensOut; }
    if (typeof frame.tokensIn === 'number') { reply.inputTokens = frame.tokensIn; chat.tokensIn += frame.tokensIn; }
    if (typeof frame.tps === 'number') reply.tps = frame.tps;
    for (const k of ['promptTps', 'promptRead', 'promptMs', 'reused', 'ttftMs']) if (typeof frame[k] === 'number') reply[k] = frame[k];   // Kairos: the speed line
  }
}

/** Opens a saved chat. The store keeps it in an envelope ({ v, rev, savedAt, session }). */
export async function openChat(api, chatId) {
  const file = await api.get(`/api/chats/${encodeURIComponent(chatId)}`);
  const chat = file?.session;
  if (!chat || !Array.isArray(chat.messages)) throw new KairosError('That chat could not be read.');
  revs.set(chat.id, file.rev);
  return chat;
}

const revs = new Map();
export function chatSaver(api) {
  return async chat => {
    chat.updatedAt = now();
    const rev = revs.get(chat.id);
    const saved = await api.put(`/api/chats/${encodeURIComponent(chat.id)}`, JSON.stringify(chat), rev === undefined ? {} : { 'x-strata-base-rev': String(rev) });
    if (Number.isInteger(saved?.rev)) revs.set(chat.id, saved.rev);
  };
}
