/**
 * Talking with Kairos in the window.
 *
 * The microphone is open while voice is on. Its sound goes to the host (`/api/voice/listen`), which hears when someone speaks, writes it
 * down, and says whether it was meant for Kairos (voice-heard.mjs). What was meant for it is sent to the open chat as a spoken message;
 * the reply is spoken sentence by sentence while it is still being written. Speaking over Kairos works like with a person: its voice drops
 * at once, and if the words were for it, it stops and answers those instead. "Stop" or "wait" only stops it.
 *
 * Echo: the microphone is opened with the browser's echo cancelling, and the host also leaves alone words that match what Kairos is
 * saying, so its own voice from the speakers is not taken for the person.
 */
import { useSyncExternalStore } from 'react';
import { getState, sendMessage, stopStreaming, subscribeStore } from './store';
import { sentences, spokenText } from './voice-text';

const BASE = (globalThis as { __STRATA_HOST__?: string }).__STRATA_HOST__ ?? '';
const HEAD = { 'x-strata-client': 'ui' };
const MIC_KEY = 'kairos.voice.mic';

/** The microphones the window can use (names show once the microphone was allowed), and the one picked. */
export async function microphones(): Promise<{ list: { id: string; name: string }[]; picked: string | null }> {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
  return { list: all.filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications').map(d => ({ id: d.deviceId, name: d.label || 'Microphone' })), picked: localStorage.getItem(MIC_KEY) };
}
/** Picks the microphone (null: the system's default); a running conversation starts again on it. */
export function pickMicrophone(id: string | null) {
  if (id) localStorage.setItem(MIC_KEY, id); else localStorage.removeItem(MIC_KEY);
  if (live) { stopVoice(); void startVoice(); }
}

export type VoicePhase = 'off' | 'starting' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'error';
export interface Heard { text: string; for: 'me' | 'other' | 'echo' | 'listening' | 'empty'; why: string; at: number }
export interface VoiceView { phase: VoicePhase; level: number; muted: boolean; heard: Heard[]; error: string; open: boolean; shown: boolean; needsSetup: boolean }

let view: VoiceView = { phase: 'off', level: 0, muted: false, heard: [], error: '', open: false, shown: false, needsSetup: false };
const watchers = new Set<() => void>();
function show(patch: Partial<VoiceView>) { view = { ...view, ...patch }; for (const w of watchers) w(); }
export function useVoice(): VoiceView { return useSyncExternalStore(w => { watchers.add(w); return () => watchers.delete(w); }, () => view, () => view); }
export const voiceOn = () => view.phase !== 'off';

/* ------------------------------------------------------------- the session */

interface Live {
  listener: string; stream: MediaStream; input: AudioContext; output: AudioContext; gain: GainNode;
  node: ScriptProcessorNode; source: MediaStreamAudioSourceNode;
  outgoing: Int16Array[]; sending: boolean; closed: boolean;
  playAt: number; sources: Set<AudioBufferSourceNode>; queue: string[]; saying: AbortController | null; talking: boolean;
  reply: { sessionId: string; messageId: string | null; queued: number; since: number } | null;
  unsubscribe: () => void; ducked: ReturnType<typeof setTimeout> | null; settings: { speakReplies: boolean };
}
let live: Live | null = null;

async function post<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: body === undefined ? HEAD : { ...HEAD, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `The voice answered ${res.status}.`);
  return data as T;
}

const speaking = (l: Live) => l.talking || l.playAt > l.output.currentTime + 0.05 || l.queue.length > 0;

/** Starts voice: microphone, engine, and the conversation. */
export async function startVoice(): Promise<void> {
  if (live || view.phase === 'starting') return;
  show({ phase: 'starting', error: '', heard: [], level: 0, shown: true, needsSetup: false });
  let stream: MediaStream | null = null;
  try {
    const status = await fetch(`${BASE}/api/voice`, { headers: HEAD }).then(r => r.json()) as { ready: boolean; settings: { speakReplies: boolean } };
    if (!status.ready) { show({ phase: 'off', needsSetup: true }); return; }
    const mic = localStorage.getItem(MIC_KEY);
    const wanted = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
    stream = await navigator.mediaDevices.getUserMedia({ audio: mic ? { ...wanted, deviceId: { exact: mic } } : wanted })
      .catch(e => mic && e?.name === 'OverconstrainedError' ? navigator.mediaDevices.getUserMedia({ audio: wanted }) : Promise.reject(e));
    if (!stream) throw new Error('No microphone.');
    const { id } = await post<{ id: string }>('/api/voice/listen');
    const input = new AudioContext({ sampleRate: 16000 }), output = new AudioContext();
    const source = input.createMediaStreamSource(stream);
    const node = input.createScriptProcessor(2048, 1, 1);
    const gain = output.createGain(); gain.connect(output.destination);
    const l: Live = {
      listener: id, stream, input, output, gain, node, source, outgoing: [], sending: false, closed: false,
      playAt: 0, sources: new Set(), queue: [], saying: null, talking: false, reply: null, unsubscribe: () => {}, ducked: null,
      settings: { speakReplies: status.settings?.speakReplies !== false },
    };
    node.onaudioprocess = e => {
      const f = e.inputBuffer.getChannelData(0);
      let sum = 0; const pcm = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); sum += v * v; pcm[i] = v < 0 ? v * 32768 : v * 32767; }
      const level = Math.min(1, Math.sqrt(sum / f.length) * 6);
      if (Math.abs(level - view.level) > 0.04) show({ level });
      if (!view.muted) { l.outgoing.push(pcm); void pump(l); }
    };
    source.connect(node); node.connect(input.destination);
    l.unsubscribe = subscribeStore(() => followReply(l));
    live = l;
    show({ phase: 'listening' });
  } catch (e) {
    stream?.getTracks().forEach(t => t.stop());
    const message = e instanceof DOMException && e.name === 'NotAllowedError' ? 'The microphone was not allowed. Allow it for Kairos, then try again.' : e instanceof Error ? e.message : String(e);
    show({ phase: 'error', error: message });
  }
}

/** Ends voice: closes the microphone and stops speaking. */
export function stopVoice() {
  const l = live; live = null;
  if (l) {
    l.closed = true; hush(l); l.unsubscribe();
    l.node.disconnect(); l.source.disconnect(); l.stream.getTracks().forEach(t => t.stop());
    void l.input.close(); void l.output.close();
    void fetch(`${BASE}/api/voice/listen/${l.listener}`, { method: 'DELETE', headers: HEAD }).catch(() => {});
  }
  show({ phase: 'off', level: 0, open: false, shown: false, needsSetup: false });
}
export function toggleVoice() { if (voiceOn() || view.shown) stopVoice(); else void startVoice(); }
export function setMuted(muted: boolean) { show({ muted, level: muted ? 0 : view.level }); }
/** Stops Kairos talking (the reply goes on being written in the chat). */
export function stopTalking() { if (live) { hush(live); show({ phase: getState().streaming ? 'thinking' : 'listening' }); } }

/* ---------------------------------------------------------------- hearing */

async function pump(l: Live) {
  if (l.sending || l.closed || !l.outgoing.length) return;
  l.sending = true;
  try {
    while (l.outgoing.length && !l.closed) {
      const parts = l.outgoing.splice(0), n = parts.reduce((a, p) => a + p.length, 0), all = new Int16Array(n);
      let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
      const res = await fetch(`${BASE}/api/voice/listen/${l.listener}?speaking=${speaking(l) ? 1 : 0}`, { method: 'POST', headers: { ...HEAD, 'content-type': 'application/octet-stream' }, body: all });
      if (res.status === 404) { stopVoice(); show({ phase: 'error', error: 'The voice stopped listening. Turn it on again.' }); return; }
      const data = await res.json() as { events: Array<{ type: string } & Partial<Heard> & { heard?: string; act?: string; closes?: boolean; message?: string }>; open: boolean };
      if (data.open !== view.open) show({ open: data.open });
      for (const e of data.events) onEvent(l, e);
    }
  } catch { /* the next chunk tries again */ }
  finally { l.sending = false; }
}

function duck(l: Live, down: boolean) {
  l.gain.gain.setTargetAtTime(down ? 0.2 : 1, l.output.currentTime, 0.04);
  if (l.ducked) clearTimeout(l.ducked);
  l.ducked = down ? setTimeout(() => duck(l, false), 4000) : null;
}

function onEvent(l: Live, e: { type: string; heard?: string; text?: string; for?: Heard['for']; why?: string; act?: string; closes?: boolean; message?: string }) {
  if (e.type === 'hearing') { if (speaking(l)) duck(l, true); if (!speaking(l) && !getState().streaming) show({ phase: 'hearing' }); return; }
  if (e.type === 'quiet') { if (view.phase === 'hearing') show({ phase: 'listening' }); return; }
  if (e.type === 'error') { show({ error: e.message ?? '' }); return; }
  if (e.type !== 'heard') return;
  const heard: Heard = { text: e.for === 'me' ? String(e.text ?? '') : String(e.heard ?? e.text ?? ''), for: e.for ?? 'other', why: e.why ?? '', at: Date.now() };
  if (heard.for !== 'empty') show({ heard: [...view.heard, heard].slice(-6) });
  if (heard.for !== 'me') { duck(l, false); if (view.phase === 'hearing') show({ phase: speaking(l) ? 'speaking' : getState().streaming ? 'thinking' : 'listening' }); return; }
  duck(l, false);
  if (e.act === 'stop') { hush(l); if (getState().streaming) stopStreaming(); show({ phase: 'listening' }); return; }
  if (e.act !== 'answer') { hush(l); say(l, ['Yes?']); return; }
  void answer(l, heard.text);
}

async function answer(l: Live, text: string) {
  hush(l);
  if (getState().streaming) {
    stopStreaming();
    for (let i = 0; i < 100 && getState().streaming; i++) await new Promise(r => setTimeout(r, 100));
  }
  if (l.closed) return;
  l.reply = { sessionId: '', messageId: null, queued: 0, since: Date.now() };
  show({ phase: 'thinking' });
  try { await sendMessage(text, { voice: true }); }
  catch (e) { show({ error: e instanceof Error ? e.message : String(e) }); }
}

/* --------------------------------------------------------------- speaking */

/** Speaks the reply of the open chat as it is written. */
function followReply(l: Live) {
  if (l.closed || !l.settings.speakReplies) return;
  const s = getState(), session = s.sessions.find(x => x.id === s.activeSession);
  const last = session?.messages?.[session.messages.length - 1];
  if (!session || !last || last.role !== 'assistant') return;
  // Any reply that starts while voice is on is spoken: to a spoken message, and to one typed meanwhile.
  if (!l.reply || l.reply.messageId && l.reply.messageId !== last.id) {
    if (!last.streaming || l.reply?.messageId === last.id) return;
    l.reply = { sessionId: session.id, messageId: last.id, queued: 0, since: Date.now() };
  }
  if (!l.reply.messageId) { if (!last.streaming && Date.parse(last.at ?? '') < l.reply.since) return; l.reply.messageId = last.id; l.reply.sessionId = session.id; }
  if (l.reply.messageId !== last.id) return;
  const final = !last.streaming && !s.streaming;
  const { done } = sentences(spokenText(String(last.content ?? '')), final);
  const fresh = done.slice(l.reply.queued);
  if (fresh.length) { l.reply.queued = done.length; say(l, fresh); }
  if (final) {
    l.reply = null;
    void post(`/api/voice/listen/${l.listener}/touch`, {}).catch(() => {});
    if (!speaking(l)) show({ phase: 'listening' });
  } else if (view.phase === 'listening' || view.phase === 'hearing') show({ phase: 'thinking' });
}

function say(l: Live, pieces: string[]) {
  l.queue.push(...pieces);
  if (!l.talking) void talk(l);
}

/** Speaks the queue, one piece at a time; the next is made while the one before plays. */
async function talk(l: Live) {
  l.talking = true;
  try {
    while (l.queue.length && !l.closed) {
      const piece = l.queue.shift()!;
      const abort = new AbortController(); l.saying = abort;
      const res = await fetch(`${BASE}/api/voice/say`, { method: 'POST', headers: { ...HEAD, 'content-type': 'application/json' }, body: JSON.stringify({ sentences: [piece], listener: l.listener }), signal: abort.signal });
      if (!res.ok || !res.body) continue;
      const rate = Number(res.headers.get('x-sample-rate')) || 24000;
      const reader = res.body.getReader();
      let carry: Uint8Array | null = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        let bytes = value;
        if (carry) { const b = new Uint8Array(carry.length + value.length); b.set(carry); b.set(value, carry.length); bytes = b; carry = null; }
        if (bytes.length % 2) { carry = bytes.slice(-1); bytes = bytes.slice(0, -1); }
        play(l, new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), rate);
      }
    }
  } catch { /* stopped */ }
  finally { l.talking = false; l.saying = null; }
}

function play(l: Live, pcm: Int16Array, rate: number) {
  if (!pcm.length || l.closed) return;
  const buffer = l.output.createBuffer(1, pcm.length, rate), ch = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
  const src = l.output.createBufferSource(); src.buffer = buffer; src.connect(l.gain);
  const at = Math.max(l.output.currentTime + 0.03, l.playAt);
  src.start(at); l.playAt = at + buffer.duration;
  l.sources.add(src);
  if (view.phase !== 'hearing') show({ phase: 'speaking' });
  src.onended = () => {
    l.sources.delete(src);
    if (!l.sources.size && !l.talking && !l.queue.length && !l.closed && view.phase === 'speaking') show({ phase: getState().streaming ? 'thinking' : 'listening' });
  };
}

/** Stops speaking now: what plays, what is being made, and what waits. */
function hush(l: Live) {
  l.queue.length = 0;
  l.saying?.abort(); l.saying = null;
  for (const s of l.sources) { try { s.stop(); } catch { /* ended */ } }
  l.sources.clear(); l.playAt = 0;
  if (l.reply) l.reply.queued = Number.MAX_SAFE_INTEGER;     // the rest of this reply is not spoken
  duck(l, false);
}

/** Settings changed in the bar while talking. */
export function voiceSettingsChanged(settings: { speakReplies: boolean }) { if (live) live.settings = { speakReplies: settings.speakReplies }; }

/** Says a short text in the chosen voice once, for trying voices in Settings. */
export async function previewVoice(text: string, voice: number, speed: number): Promise<void> {
  const res = await fetch(`${BASE}/api/voice/say`, { method: 'POST', headers: { ...HEAD, 'content-type': 'application/json' }, body: JSON.stringify({ text, voice, speed }) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'The voice did not answer.');
  const rate = Number(res.headers.get('x-sample-rate')) || 24000, data = new Uint8Array(await res.arrayBuffer());
  const pcm = new Int16Array(data.buffer, data.byteOffset, Math.floor(data.length / 2));
  const ctx = new AudioContext(), buffer = ctx.createBuffer(1, Math.max(1, pcm.length), rate), ch = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
  const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(ctx.destination); src.start();
  await new Promise(r => { src.onended = r; });
  void ctx.close();
}
