/**
 * `kairos voice` and `kairos talk`: the voice in the terminal.
 *
 * `kairos talk` is a spoken conversation in this folder's chat: the microphone is read with ffmpeg and Kairos's voice played with ffplay
 * (ffmpeg's own player), since the terminal has neither. The host hears, writes down and judges (the same as the window); the reply is
 * shown as text and spoken. There is no echo cancelling here: with speakers, Kairos may hear itself, and the host leaves words that match
 * its own speech alone, but headphones are better. `--file question.wav` speaks a recording instead of the microphone (for trying it out).
 */
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';
import { sentences, spokenText } from '../server/voice-words.mjs';

export const VOICE_HELP = p => `${p.bold('kairos voice')}                     what is set up, the voice and its settings
  kairos voice setup               download the voice once (about 1.1 GB, stays on this computer)
  kairos voice voices              the voices · kairos voice set voice NAME|ID · speed 0.8-1.3 · open SECONDS · replies on|off · thinking off|low|chat
  kairos voice say TEXT [--out F]  say something (to the speakers, or into a .wav file)
  kairos voice remove              remove the downloaded voice
${p.bold('kairos talk')} [--mic NAME] [--file F.wav]   a spoken conversation here; say "Kairos" to start, "stop" to cut it short, Ctrl+C to end`;

const gb = n => `${(n / 1e9).toFixed(2)} GB`;
const which = name => spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8', windowsHide: true }).status === 0;

/** The microphones ffmpeg can record from on Windows (DirectShow names). */
export function microphones(run = spawnSync) {
  const r = run('ffmpeg', ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'], { encoding: 'utf8', windowsHide: true });
  return [...String(r.stderr ?? '').matchAll(/"([^"]+)" \(audio\)/g)].map(m => m[1]);
}

/** A WAV file → 16 kHz mono Int16 (a plain PCM WAV; anything else goes through ffmpeg). */
export function wavTo16k(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  if (r.status !== 0) throw new KairosError(`Could not read ${file}: ${String(r.stderr ?? '').trim() || 'ffmpeg failed'}`);
  return new Int16Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 2));
}

/** A WAV header for Int16 mono audio. */
export function wavFile(pcm, rate) {
  const h = Buffer.alloc(44), n = pcm.length;
  h.write('RIFF', 0); h.writeUInt32LE(36 + n, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(n, 40);
  return Buffer.concat([h, pcm]);
}

function voiceByName(voices, word) {
  const n = Number(word);
  return voices.find(v => v.id === n && String(n) === String(word)) ?? voices.find(v => v.name.toLowerCase() === String(word).toLowerCase()) ?? null;
}

export async function voiceCommand(argv, { api, p, base, print = t => console.log(t), ask = async () => '', fetcher = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), status = () => {} }) {
  const [verb = 'status', ...rest] = argv.filter(a => a !== '--help' && a !== '-h');
  if (argv.includes('--help') || argv.includes('-h')) { print(VOICE_HELP(p)); return 0; }
  if (verb === 'status') {
    const s = await api.get('/api/voice');
    for (const part of s.parts) print(`${part.state === 'ready' ? p.green('✓') : part.state === 'downloading' ? p.gold('↓') : p.dim('·')} ${part.label.padEnd(46)} ${p.dim(`${gb(part.size)} · ${part.license}${part.state === 'unavailable' ? ' · not for this system' : ''}`)}`);
    const v = s.voices.find(x => x.id === s.settings.voice);
    print(s.ready ? `${p.bold('Voice:')} ${v ? `${v.name} (${v.sound})` : s.settings.voice} · speed ${s.settings.speed} · a conversation stays open ${s.settings.openSeconds} s · replies ${s.settings.speakReplies ? 'spoken' : 'not spoken'} · thinking ${s.settings.thinking ?? 'low'} · engine ${s.engine.loaded ? 'loaded' : 'not loaded'}`
      : `Not set up: ${gb(s.missingBytes)} to download. ${p.bold('kairos voice setup')}`);
    if (s.error) print(p.red(s.error));
    return 0;
  }
  if (verb === 'setup') {
    await api.post('/api/voice/setup', {});
    for (;;) {
      await wait(700);
      const s = await api.get('/api/voice');
      if (s.download) status(p.dim(`downloading ${s.download.file} · ${gb(s.download.done)} of ${gb(s.download.total)}`));
      else { status(''); if (s.ready) { print(`${p.green('✓')} The voice is set up. ${p.bold('kairos talk')} starts a conversation.`); return 0; } print(p.red(s.error ?? 'The download stopped.')); return 1; }
    }
  }
  if (verb === 'remove') {
    if (!/^(y|yes)$/i.test((await ask('Remove the downloaded voice (about 1.1 GB)? It can be downloaded again. [y/N] ')).trim())) { print('Nothing was removed.'); return 0; }
    await api.remove('/api/voice/setup'); print(`${p.green('✓')} Removed.`); return 0;
  }
  if (verb === 'voices') {
    const s = await api.get('/api/voice');
    for (const v of s.voices) print(`${v.id === s.settings.voice ? p.gold('●') : ' '} ${v.name.padEnd(10)} ${p.dim(v.sound)}`);
    return 0;
  }
  if (verb === 'set') {
    const [what, value] = rest, s = await api.get('/api/voice');
    const patch = what === 'voice' ? { voice: voiceByName(s.voices, value)?.id } : what === 'speed' ? { speed: Number(value) } : what === 'open' ? { openSeconds: Number(value) } : what === 'replies' ? { speakReplies: /^(on|yes|true)$/i.test(value ?? '') } : what === 'thinking' && ['off', 'low', 'chat'].includes(value) ? { thinking: value } : null;
    if (!patch || Object.values(patch).some(x => x === undefined || Number.isNaN(x))) throw new KairosError('kairos voice set voice NAME | speed 0.8-1.3 | open SECONDS | replies on|off | thinking off|low|chat');
    const after = await api.patch('/api/voice/settings', patch);
    print(`${p.green('✓')} ${what}: ${what === 'voice' ? after.voices.find(v => v.id === after.settings.voice)?.name : JSON.stringify(Object.values(patch)[0])}`);
    return 0;
  }
  if (verb === 'say') {
    const out = rest.includes('--out') ? rest[rest.indexOf('--out') + 1] : null;
    const text = rest.filter((a, i) => a !== '--out' && rest[i - 1] !== '--out').join(' ').trim();
    if (!text) throw new KairosError('kairos voice say TEXT');
    const res = await fetcher(`${base}/api/voice/say`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-strata-client': 'Kairos terminal' }, body: JSON.stringify({ text }) });
    if (!res.ok) throw new KairosError(((await res.json().catch(() => ({}))).error) ?? `The voice answered ${res.status}.`);
    const rate = Number(res.headers.get('x-sample-rate')) || 24000, pcm = Buffer.from(await res.arrayBuffer());
    if (out) { writeFileSync(out, wavFile(pcm, rate)); print(`${p.green('✓')} ${out} (${(pcm.length / 2 / rate).toFixed(1)} s)`); return 0; }
    if (!which('ffplay')) throw new KairosError('Playing needs ffplay (part of ffmpeg: winget install Gyan.FFmpeg), or use --out FILE.wav.');
    spawnSync('ffplay', ['-hide_banner', '-loglevel', 'error', '-nodisp', '-autoexit', '-f', 's16le', '-ar', String(rate), '-ch_layout', 'mono', '-i', '-'], { input: pcm, windowsHide: true });
    return 0;
  }
  throw new KairosError(`There is no kairos voice ${verb}. kairos voice --help lists them.`);
}

/* ------------------------------------------------------------------ talk */

/** Kairos's voice to the speakers through one ffplay; `hush()` stops it at once. */
function createSpeaker({ rate = 24000, play = true }) {
  let player = null, until = 0;
  const start = () => {
    player = spawn('ffplay', ['-hide_banner', '-loglevel', 'error', '-nodisp', '-fflags', 'nobuffer', '-f', 's16le', '-ar', String(rate), '-ch_layout', 'mono', '-i', '-'], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    player.stdin.on('error', () => {});
    player.on('exit', () => { player = null; });
  };
  return {
    write(buf) { if (!play) { until = Math.max(Date.now(), until) + buf.length / 2 / rate * 1000; return; } if (!player) start(); player.stdin.write(buf); until = Math.max(Date.now(), until) + buf.length / 2 / rate * 1000; },
    get speaking() { return Date.now() < until; },
    hush() { until = 0; if (player) { player.kill(); player = null; } },
    close() { this.hush(); },
  };
}

export async function talkCommand(argv, { api, p, base, session, io, fetcher = fetch, onEnd = () => {} }) {
  const flag = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const file = flag('--file'), quiet = argv.includes('--quiet');
  if (!which('ffmpeg') || (!quiet && !which('ffplay'))) throw new KairosError('kairos talk needs ffmpeg and ffplay (winget install Gyan.FFmpeg). In the window, the Talk button needs nothing more.');
  const status = await api.get('/api/voice');
  if (!status.ready) throw new KairosError(`The voice is not set up: ${gb(status.missingBytes)} to download once. Run ${p.bold('kairos voice setup')}.`);

  let mic = flag('--mic') ?? status.settings.mic ?? null;
  if (!file) {
    const mics = microphones();
    if (!mics.length) throw new KairosError('No microphone was found.');
    if (mic && !mics.includes(mic)) mic = mics.find(m => m.toLowerCase().includes(String(mic).toLowerCase())) ?? mic;   // --mic usb: part of the name
    if (!mic || !mics.includes(mic)) {
      if (mics.length === 1) mic = mics[0];
      else {
        mics.forEach((m, i) => io.write(`  ${p.gold(i + 1)} ${m}\n`));
        const pick = Number(String(await io.ask(p.dim('Which microphone? '))).trim());
        mic = mics[pick - 1];
        if (!mic) throw new KairosError('No microphone was picked.');
      }
      await api.patch('/api/voice/settings', { mic }).catch(() => {});
    }
  }

  const head = { 'x-strata-client': 'Kairos terminal' };
  const { id } = await api.post('/api/voice/listen', {});
  const speaker = createSpeaker({ play: !quiet });
  const queue = [];
  let talking = false, ended = false, closeAfter = false, busy = null, sayAbort = null;

  async function talk() {
    if (talking) return; talking = true;
    try {
      while (queue.length && !ended) {
        sayAbort = new AbortController();
        const res = await fetcher(`${base}/api/voice/say`, { method: 'POST', headers: { ...head, 'content-type': 'application/json' }, body: JSON.stringify({ sentences: [queue.shift()], listener: id }), signal: sayAbort.signal });
        if (!res.ok) continue;
        for await (const chunk of res.body) speaker.write(Buffer.from(chunk));
      }
    } catch { /* hushed */ } finally { talking = false; sayAbort = null; }
  }
  const hush = () => { queue.length = 0; sayAbort?.abort(); speaker.hush(); };

  async function answer(text) {
    hush();
    if (session.busy) { await session.stop(); for (let i = 0; i < 100 && session.busy; i++) await new Promise(r => setTimeout(r, 100)); }
    io.write(`\n${p.gold('you')} ${clean(text)}\n`);
    let queued = 0;
    busy = session.turn(text, {
      voice: true,
      onText: (content, final) => { const { done } = sentences(spokenText(content), final); if (done.length > queued) { queue.push(...done.slice(queued)); queued = done.length; void talk(); } },
    }).catch(e => io.write(`${p.red('✗')} ${clean(e.message)}\n`)).finally(async () => {
      busy = null;
      await api.post(`/api/voice/listen/${id}/touch`, { closed: closeAfter }).catch(() => {});
      closeAfter = false;
    });
  }

  function onEvent(e) {
    if (e.type !== 'heard') return;
    if (e.for === 'me') {
      if (e.act === 'stop') { hush(); void session.stop(); io.write(p.dim(`\n(stopped) ${clean(e.heard ?? '')}\n`)); return; }
      if (e.act === 'answer') { if (e.closes) closeAfter = true; void answer(e.text); return; }
      hush(); queue.push('Yes?'); void talk(); io.write(p.dim(`\n${clean(e.heard ?? '')}\n`)); return;
    }
    if (e.for !== 'empty' && e.for !== 'echo') io.write(p.dim(`\n· heard (${e.why}): ${clean(e.heard ?? e.text ?? '')}\n`));
  }

  // The sound: the microphone through ffmpeg, or a file followed by quiet.
  let source = null, pending = [], sending = false;
  async function send() {
    if (sending || !pending.length) return; sending = true;
    try {
      while (pending.length && !ended) {
        const body = Buffer.concat(pending.splice(0));
        const res = await fetcher(`${base}/api/voice/listen/${id}?speaking=${speaker.speaking || talking ? 1 : 0}`, { method: 'POST', headers: { ...head, 'content-type': 'application/octet-stream' }, body });
        if (!res.ok) { ended = true; io.write(p.red('\nThe voice stopped listening.\n')); break; }
        for (const e of (await res.json()).events) onEvent(e);
      }
    } finally { sending = false; }
  }
  const stopAll = async () => { if (ended) return; ended = true; hush(); source?.kill?.(); await fetcher(`${base}/api/voice/listen/${id}`, { method: 'DELETE', headers: head }).catch(() => {}); onEnd(); };
  process.once('SIGINT', () => { void stopAll().then(() => process.exit(0)); });

  io.write(`${p.green('●')} ${file ? `Playing ${file} to Kairos` : `Listening on ${mic}`}. Say ${p.bold('"Kairos, …"')} to start; Ctrl+C ends.${file ? '' : p.dim(' Headphones keep Kairos from hearing itself.')}\n`);
  if (file) {
    const pcm = wavTo16k(file), step = 1600;
    const silence = Buffer.alloc(step * 2);
    for (let i = 0; i < pcm.length && !ended; i += step) { pending.push(Buffer.from(pcm.buffer, pcm.byteOffset + i * 2, Math.min(step, pcm.length - i) * 2)); void send(); await new Promise(r => setTimeout(r, 100)); }
    // Quiet until the answer has been spoken, or two minutes.
    const stop = Date.now() + 120_000;
    let heardOnce = false;
    while (!ended && Date.now() < stop) {
      pending.push(silence); void send(); await new Promise(r => setTimeout(r, 100));
      if (busy) heardOnce = true;
      if (heardOnce && !busy && !talking && !speaker.speaking && !queue.length) break;
    }
    await stopAll();
    return 0;
  }
  source = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'dshow', '-audio_buffer_size', '50', '-i', `audio=${mic}`, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let err = '';
  source.stderr.on('data', d => { err += d; });
  source.stdout.on('data', d => { pending.push(d); void send(); });
  await new Promise(r => source.on('exit', r));
  if (!ended) { io.write(p.red(`\nThe microphone stopped. ${clean(err.trim().split('\n').pop() ?? '')}\n`)); await stopAll(); return 1; }
  return 0;
}

export const readWav = file => existsSync(file) ? readFileSync(file) : null;
