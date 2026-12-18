/**
 * The voice engine, on a thread of its own so hearing and speaking never hold up the host.
 *
 * In:  { type: 'init', runtime, vad, listen, speak, threads }
 *      { type: 'open', id } · { type: 'audio', id, pcm (Int16, 16 kHz, mono) } · { type: 'close', id }
 *      { type: 'say', req, text, voice, speed } · { type: 'hush', req }
 * Out: { type: 'ready', voices, rate } · { type: 'failed', message }
 *      { type: 'hearing', id } (speech started) · { type: 'quiet', id } (it stopped without words yet) · { type: 'heard', id, text, seconds, ms }
 *      { type: 'audio', req, pcm (Int16), rate } · { type: 'said', req, seconds, ms, stopped } · { type: 'error', req?, id?, message }
 */
import { parentPort } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { createPronouncer, readLexicon } from './voice-words.mjs';

let sherpa = null, asr = null, tts = null, vadConfig = null, pronouncer = null;
const listeners = new Map();
const hushed = new Set();
let queue = Promise.resolve();      // one voice at a time: Kokoro is not asked to speak two texts at once
const post = (msg, transfer) => parentPort.postMessage(msg, transfer ?? []);

const toFloat = int16 => { const f = new Float32Array(int16.length); for (let i = 0; i < int16.length; i++) f[i] = int16[i] / 32768; return f; };
const toInt16 = f => { const out = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); out[i] = v < 0 ? v * 32768 : v * 32767; } return out; };

function init({ runtime, vad, listen, speak, threads = 2 }) {
  const require = createRequire(join(runtime, 'package.json'));
  sherpa = require('sherpa-onnx-node');
  vadConfig = { sileroVad: { model: vad, threshold: 0.5, minSpeechDuration: 0.25, minSilenceDuration: 0.6, maxSpeechDuration: 25, windowSize: 512 }, sampleRate: 16000, numThreads: 1, debug: false };
  asr = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder: join(listen, 'encoder.int8.onnx'), decoder: join(listen, 'decoder.int8.onnx'), joiner: join(listen, 'joiner.int8.onnx') }, tokens: join(listen, 'tokens.txt'), numThreads: threads, provider: 'cpu', modelType: 'nemo_transducer', debug: 0 },
  });
  tts = new sherpa.OfflineTts({
    model: { kokoro: { model: join(speak, 'model.onnx'), voices: join(speak, 'voices.bin'), tokens: join(speak, 'tokens.txt'), lexicon: join(speak, 'lexicon-us-en.txt') }, numThreads: threads, provider: 'cpu', debug: false },
    maxNumSentences: 1,
  });
  pronouncer = createPronouncer(readLexicon(readFileSync(join(speak, 'lexicon-us-en.txt'), 'utf8')));
  post({ type: 'ready', voices: tts.numSpeakers, rate: tts.sampleRate });
}

function transcribe(id, samples) {
  const t = Date.now();
  const stream = asr.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples });
  asr.decode(stream);
  const text = String(asr.getResult(stream)?.text ?? '').trim();
  post({ type: 'heard', id, text, seconds: samples.length / 16000, ms: Date.now() - t });
}

function audio({ id, pcm }) {
  const l = listeners.get(id);
  if (!l) return;
  l.pending = l.pending.length ? concat(l.pending, toFloat(new Int16Array(pcm))) : toFloat(new Int16Array(pcm));
  while (l.pending.length >= 512) {
    remember(l, l.pending.subarray(0, 512));
    l.vad.acceptWaveform(l.pending.subarray(0, 512));
    l.pending = l.pending.slice(512);
    const on = l.vad.isDetected();
    if (on && !l.speaking) { l.speaking = true; post({ type: 'hearing', id }); }
    else if (!on && l.speaking) { l.speaking = false; if (l.vad.isEmpty()) post({ type: 'quiet', id }); }
    while (!l.vad.isEmpty()) { const seg = l.vad.front(false); l.vad.pop(); transcribe(id, withLeadIn(l, seg)); }
  }
}
/* The detector notices speech a little after it starts, and a short word ("stop") loses its first sound. The last few seconds are kept,
   and each piece is written down from a quarter of a second before the detector's start. */
const LEAD_IN = 4000, KEEP = 16000 * 30;
function remember(l, frame) {
  l.history.set(frame, l.fill); l.fill += frame.length; l.total += frame.length;
  if (l.fill + 512 > l.history.length) { const keep = l.history.slice(l.fill - KEEP / 2, l.fill); l.history.fill(0); l.history.set(keep, 0); l.fill = keep.length; }
}
function withLeadIn(l, seg) {
  const startAbs = Number(seg.start), from = Math.max(0, startAbs - LEAD_IN), lead = startAbs - from;
  const historyStart = l.total - l.fill;                       // the absolute sample number of history[0]
  if (!lead || from < historyStart) return seg.samples;
  const before = l.history.subarray(from - historyStart, startAbs - historyStart);
  return before.length === lead ? concat(before, seg.samples) : seg.samples;
}
const concat = (a, b) => { const c = new Float32Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };

async function say({ req, text, voice = 3, speed = 1 }) {
  const t = Date.now();
  let samples = 0, stopped = false;
  const sentences = (Array.isArray(text) ? text : [text]).map(s => pronouncer.sentence(String(s))).filter(s => s.length > 0);
  if (!sentences.length) return post({ type: 'said', req, seconds: 0, ms: 0, stopped: false });
  await tts.generateAsync({
    text: Array.isArray(text) ? text.join(' ') : String(text),
    enableExternalBuffer: false,
    generationConfig: new sherpa.GenerationConfig({ sid: voice, speed, silenceScale: 0.2, phonemeCodepoints: sentences.map(s => [...s].map(c => c.codePointAt(0))) }),
    onProgress: ({ samples: chunk }) => {
      if (hushed.has(req)) { stopped = true; return 0; }
      const pcm = toInt16(chunk); samples += pcm.length;
      post({ type: 'audio', req, pcm: pcm.buffer, rate: tts.sampleRate }, [pcm.buffer]);
      return 1;
    },
  });
  hushed.delete(req);
  post({ type: 'said', req, seconds: samples / tts.sampleRate, ms: Date.now() - t, stopped });
}

parentPort.on('message', msg => {
  try {
    if (msg.type === 'init') return init(msg);
    if (msg.type === 'open') return void listeners.set(msg.id, { vad: new sherpa.Vad(vadConfig, 30), pending: new Float32Array(0), speaking: false, history: new Float32Array(KEEP), fill: 0, total: 0 });
    if (msg.type === 'close') return void listeners.delete(msg.id);
    if (msg.type === 'audio') return audio(msg);
    if (msg.type === 'say') { queue = queue.then(() => hushed.has(msg.req) ? post({ type: 'said', req: msg.req, seconds: 0, ms: 0, stopped: true }) : say(msg)).catch(e => post({ type: 'error', req: msg.req, message: String(e?.message ?? e) })); return; }
    if (msg.type === 'hush') return void hushed.add(msg.req);
  } catch (e) {
    post(msg.type === 'init' ? { type: 'failed', message: String(e?.message ?? e) } : { type: 'error', id: msg.id, req: msg.req, message: String(e?.message ?? e) });
  }
});
