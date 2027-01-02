/**
 * The voice on the host's side: starts the engine thread when it is first needed, keeps one conversation per listener, and says what each
 * piece of heard speech was (for Kairos, for someone else, its own voice, a stop). The engine is let go after `idleMinutes` without use,
 * so its memory (about 1.5 GB) is not held while nobody talks.
 */
import { Worker } from 'node:worker_threads';
import { randomUUID } from 'node:crypto';
import { createConversation } from './voice-heard.mjs';

// Kokoro v1.0's English voices: id, name, and how it sounds.
export const VOICES = [
  [3, 'Heart', 'American woman, warm'], [2, 'Bella', 'American woman, bright'], [6, 'Nicole', 'American woman, soft'], [9, 'Sarah', 'American woman'],
  [7, 'Nova', 'American woman'], [0, 'Alloy', 'American woman'], [10, 'Sky', 'American woman'], [4, 'Jessica', 'American woman'],
  [16, 'Michael', 'American man'], [14, 'Fenrir', 'American man, deep'], [18, 'Puck', 'American man, lively'], [11, 'Adam', 'American man'],
  [13, 'Eric', 'American man'], [15, 'Liam', 'American man'], [17, 'Onyx', 'American man, low'], [12, 'Echo', 'American man'],
  [21, 'Emma', 'British woman'], [22, 'Isabella', 'British woman'], [20, 'Alice', 'British woman'], [23, 'Lily', 'British woman'],
  [26, 'George', 'British man'], [25, 'Fable', 'British man'], [24, 'Daniel', 'British man'], [27, 'Lewis', 'British man'],
].map(([id, name, sound]) => ({ id, name, sound }));

export const VOICE_DEFAULTS = { voice: 3, speed: 1.0, openSeconds: 30, speakReplies: true, mic: null, thinking: 'low' };

export function createVoiceEngine({ setup, settings = () => VOICE_DEFAULTS, workerUrl = new URL('./voice-worker.mjs', import.meta.url), idleMinutes = 10, threads = 2, now = Date.now, makeWorker = (url) => new Worker(url) }) {
  let worker = null, starting = null, loadedAt = null, lastUse = 0, idleTimer = null, failure = null;
  const listeners = new Map();   // id → { conversation, events: [], at }
  const says = new Map();        // req → { onAudio, onDone, listener, text }

  function stopWorker() { if (worker) { void worker.terminate(); worker = null; starting = null; loadedAt = null; } }
  function used() {
    lastUse = now();
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!listeners.size && !says.size) stopWorker(); }, idleMinutes * 60_000);
    idleTimer.unref?.();
  }

  function onMessage(msg) {
    if (msg.type === 'hearing' || msg.type === 'quiet') { const l = listeners.get(msg.id); if (l) l.events.push({ type: msg.type, at: now() }); return; }
    if (msg.type === 'heard') {
      const l = listeners.get(msg.id);
      if (!l) return;
      const verdict = l.conversation.judge(msg.text, { speaking: l.speaking });
      if (verdict.closes) l.closeAfterReply = true;
      l.events.push({ type: 'heard', heard: msg.text, ...verdict, seconds: msg.seconds, ms: msg.ms, at: now() });
      return;
    }
    if (msg.type === 'audio') { says.get(msg.req)?.onAudio(Buffer.from(msg.pcm), msg.rate); return; }
    if (msg.type === 'said') {
      const s = says.get(msg.req); says.delete(msg.req);
      if (s?.listener) listeners.get(s.listener)?.conversation.saying(s.text, msg.seconds);
      s?.onDone(null, msg); return;
    }
    if (msg.type === 'error') {
      if (msg.req) { const s = says.get(msg.req); says.delete(msg.req); s?.onDone(new Error(msg.message)); }
      else if (msg.id) listeners.get(msg.id)?.events.push({ type: 'error', message: msg.message, at: now() });
    }
  }

  function start() {
    if (worker && loadedAt) return Promise.resolve();
    if (starting) return starting;
    if (!setup.ready()) return Promise.reject(Object.assign(new Error('The voice is not set up yet. Settings > Voice, or `kairos voice setup`, downloads it.'), { status: 409 }));
    failure = null;
    worker = makeWorker(workerUrl);
    starting = new Promise((ok, no) => {
      const first = msg => {
        if (msg.type === 'ready') { loadedAt = now(); worker.off('message', first); worker.on('message', onMessage); ok(); }
        else if (msg.type === 'failed') { failure = msg.message; worker.off('message', first); stopWorker(); no(new Error(`The voice engine did not start: ${msg.message}`)); }
      };
      worker.on('message', first);
      worker.once('error', e => { failure = String(e?.message ?? e); stopWorker(); no(e); });
      worker.once('exit', () => { worker = null; starting = null; loadedAt = null; for (const [, s] of says) s.onDone(new Error('The voice engine stopped.')); says.clear(); });
      worker.postMessage({ type: 'init', runtime: setup.path('engine'), vad: setup.path('vad', 'silero_vad.onnx'), listen: setup.path('listen'), speak: setup.path('speak'), threads });
    });
    starting.catch(() => {});
    return starting;
  }

  return {
    VOICES,
    state: () => ({ loaded: !!loadedAt, starting: !!starting && !loadedAt, failure, listeners: listeners.size, lastUse: lastUse ? new Date(lastUse).toISOString() : null }),
    start,
    async open() {
      await start(); used();
      const id = randomUUID();
      listeners.set(id, { conversation: createConversation({ openSeconds: settings().openSeconds, now }), events: [], at: now(), speaking: false });
      worker.postMessage({ type: 'open', id });
      return id;
    },
    /** Microphone audio in (Int16 LE, 16 kHz, mono); what was heard since the last call out. */
    hear(id, pcm, { speaking = false } = {}) {
      const l = listeners.get(id);
      if (!l) throw Object.assign(new Error('This listener is closed.'), { status: 404 });
      l.at = now(); l.speaking = speaking; used();
      if (pcm?.length >= 2 && worker) {
        const copy = new Uint8Array(pcm.length - (pcm.length % 2)); copy.set(pcm.subarray(0, copy.length));
        worker.postMessage({ type: 'audio', id, pcm: copy.buffer }, [copy.buffer]);
      }
      const events = l.events.splice(0);
      return { events, open: l.conversation.open };
    },
    /** The person spoke to Kairos in the window by typing, or a reply ended: the conversation stays open. */
    touch(id, { closed = false } = {}) { const l = listeners.get(id); if (!l) return; if (closed || l.closeAfterReply) { l.conversation.close(); l.closeAfterReply = false; } else l.conversation.touch(); },
    close(id) { if (listeners.delete(id) && worker) worker.postMessage({ type: 'close', id }); used(); },
    /** Speaks `text` (one sentence or a few): `onAudio(int16Buffer, rate)` per piece, then the promise ends. `stop()` cuts it short. */
    say({ text, listener = null, voice = settings().voice, speed = settings().speed, onAudio }) {
      const req = randomUUID(), said = Array.isArray(text) ? text.join(' ') : String(text);
      if (listener) listeners.get(listener)?.conversation.saying(said, said.split(/\s+/).length * 0.4 + 2);
      let stop = () => { if (worker) worker.postMessage({ type: 'hush', req }); };
      const done = (async () => {
        await start(); used();
        return await new Promise((ok, no) => {
          says.set(req, { onAudio, listener, text: Array.isArray(text) ? text.join(' ') : String(text), onDone: (e, r) => e ? no(e) : ok(r) });
          worker.postMessage({ type: 'say', req, text, voice: Number(voice), speed: Number(speed) });
        });
      })();
      return { done, stop: () => stop() };
    },
    unload: stopWorker,
    /** Listeners nobody has heard from for a minute are closed (a window that went away). */
    sweep() { for (const [id, l] of listeners) if (now() - l.at > 60_000) this.close(id); },
  };
}
