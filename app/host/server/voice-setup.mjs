/**
 * Setting up the voice: the engine (sherpa-onnx, Apache-2.0) and three models, all pinned and checked.
 *
 * - Engine: two npm packages, checked against the registry's sha512.
 * - Hearing speech: Silero VAD (MIT), from sherpa-onnx's release, sha256.
 * - Speech to text: NVIDIA Parakeet TDT 0.6B v3, int8 (CC-BY-4.0), Hugging Face at a fixed revision, sha256 per file.
 * - Text to speech: Kokoro 82M v1.0 (Apache-2.0), Hugging Face at a fixed revision, sha256 per file.
 * A file is fetched to `<name>.part`, resumed from where it stopped, never allowed past its known size, and renamed only when its hash matches.
 * Nothing runs until every file of a part is whole.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const HF = (repo, rev, path) => `https://huggingface.co/${repo}/resolve/${rev}/${path.split('/').map(encodeURIComponent).join('/')}`;
const KOKORO = ['csukuangfj/kokoro-multi-lang-v1_0', 'f7b96bb6bef5c5da4d3aa4f4e0498fbbf62dc78b'];
const PARAKEET = ['csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', '47ae16ffe8296c615b38407145d645adf5f9e8c0'];
const NPM = (name, version) => `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
const SHERPA = '2.0.4';

/** What the voice needs. `size` is the download; `files[].hash` is `sha256:…`, `sha512-…` (npm) or `git:…` (a Hugging Face blob). */
export const VOICE_PARTS = [
  {
    id: 'engine', label: 'Voice engine (sherpa-onnx)', license: 'Apache-2.0', dir: 'runtime',
    platforms: ['win32-x64'],
    files: [
      { name: 'sherpa-onnx-node.tgz', url: NPM('sherpa-onnx-node', SHERPA), size: null, hash: 'sha512-VAwp1vsgjFH7k9OyLiAldKujzEGW7fUqXxBLgYfxIA4nQoJL5sHbpuMA+xfT0bo6XIIlOMPQUMTHaVR96++BhA==', unpack: 'sherpa-onnx-node' },
      { name: 'sherpa-onnx-win-x64.tgz', url: NPM('sherpa-onnx-win-x64', SHERPA), size: null, hash: 'sha512-Lf1A2KpglbuiGpGDZYmZmsCmo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g==', unpack: 'sherpa-onnx-win-x64' },
    ],
    approx: 10_000_000,
  },
  {
    id: 'vad', label: 'Hearing when someone speaks (Silero VAD)', license: 'MIT', dir: 'vad',
    files: [{ name: 'silero_vad.onnx', url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx', size: 643854, hash: 'sha256:9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6' }],
  },
  {
    id: 'listen', label: 'Speech to text (NVIDIA Parakeet v3)', license: 'CC-BY-4.0', dir: 'parakeet-v3-int8',
    files: [
      { name: 'encoder.int8.onnx', size: 653312901, hash: 'sha256:269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8' },
      { name: 'decoder.int8.onnx', size: 11845274, hash: 'sha256:0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5' },
      { name: 'joiner.int8.onnx', size: 6355277, hash: 'sha256:cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98' },
      { name: 'tokens.txt', size: 93939, hash: 'git:fc43e1c723e262df60b70e1919614417162d1fe2' },
    ].map(f => ({ ...f, url: HF(...PARAKEET, f.name) })),
  },
  {
    id: 'speak', label: 'Text to speech (Kokoro v1.0)', license: 'Apache-2.0', dir: 'kokoro-v1_0',
    files: [
      { name: 'model.onnx', size: 325560556, hash: 'sha256:b40f62b166ac8164b0627ef48a0b358eda0985e272fb03ef5252e7206305da11' },
      { name: 'voices.bin', size: 28200960, hash: 'sha256:1c5a5b983d3d50d8586d437a51f3faa2da7919ce76a013c081e65671a3447c29' },
      { name: 'tokens.txt', size: 687, hash: 'git:4c5460434a54a6ce2b3fb6133d79dbc24f183e23' },
      { name: 'lexicon-us-en.txt', size: 5956885, hash: 'sha256:7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14' },
      { name: 'lexicon-gb-en.txt', size: 6366635, hash: 'sha256:c4cbb37316f62210dff52718a7afcaae24f50c032cc75ab47ae67b831d1049e7' },
      { name: 'LICENSE', size: 11358, hash: 'git:d645695673349e3947e8e5ae42332d0ac3164cd7' },
    ].map(f => ({ ...f, url: HF(...KOKORO, f.name) })),
  },
];

const partSize = p => p.approx ?? p.files.reduce((n, f) => n + (f.size ?? 0), 0);

/** Checks a file against `sha256:…`, `sha512-…` (base64) or `git:…`. */
export function hashMatches(file, hash) {
  return new Promise((ok, no) => {
    const [algo, want, enc, prefix] = hash.startsWith('sha256:') ? ['sha256', hash.slice(7), 'hex']
      : hash.startsWith('sha512-') ? ['sha512', hash.slice(7), 'base64']
      : hash.startsWith('git:') ? ['sha1', hash.slice(4), 'hex', `blob ${statSync(file).size}\0`] : [null];
    if (!algo) return no(new Error(`Unknown checksum ${hash}`));
    const h = createHash(algo); if (prefix) h.update(prefix);
    createReadStream(file).on('data', d => h.update(d)).on('end', () => ok(h.digest(enc) === want)).on('error', no);
  });
}

export function createVoiceSetup({ dir, fetchImpl = fetch, platform = `${process.platform}-${process.arch}`, changed = () => {}, unpack = defaultUnpack }) {
  const state = { running: null, part: null, file: null, done: 0, total: 0, error: null, startedAt: null };
  let controller = null;
  const partDir = p => join(dir, p.dir);
  const marker = p => join(partDir(p), '.whole');

  function ready(p) {
    if (p.platforms && !p.platforms.includes(platform)) return false;
    try { return existsSync(marker(p)) && JSON.parse(readFileSync(marker(p), 'utf8')).hashes === p.files.map(f => f.hash).join(','); } catch { return false; }
  }

  function status() {
    const parts = VOICE_PARTS.map(p => ({
      id: p.id, label: p.label, license: p.license, size: partSize(p), dir: partDir(p),
      state: p.platforms && !p.platforms.includes(platform) ? 'unavailable' : ready(p) ? 'ready' : state.part === p.id ? 'downloading' : 'missing',
    }));
    return {
      ready: parts.every(p => p.state === 'ready'), parts, dir,
      missingBytes: parts.filter(p => p.state !== 'ready').reduce((n, p) => n + p.size, 0),
      download: state.running ? { part: state.part, file: state.file, done: state.done, total: state.total, startedAt: state.startedAt } : null,
      error: state.error,
    };
  }

  async function fetchFile(f, into, signal) {
    const final = join(into, f.name), part = `${final}.part`;
    if (existsSync(final) && (!f.size || statSync(final).size === f.size) && await hashMatches(final, f.hash)) { state.done += statSync(final).size; changed(); return final; }
    mkdirSync(into, { recursive: true });
    let have = existsSync(part) ? statSync(part).size : 0;
    if (f.size && have > f.size) { rmSync(part, { force: true }); have = 0; }
    state.done += have;
    for (let attempt = 0; ; attempt++) {
      if (!f.size || have < f.size) {
        const res = await fetchImpl(f.url, { headers: have ? { range: `bytes=${have}-` } : {}, signal, redirect: 'follow' });
        if (have && res.status === 200) { state.done -= have; have = 0; }        // the server sent the whole file again
        else if (!res.ok && res.status !== 206) throw new Error(`${f.name}: the server answered ${res.status}`);
        const out = createWriteStream(part, { flags: have ? 'a' : 'w' });
        let written = have;
        const counted = new TransformCounter(n => {
          written += n; state.done += n;
          if (f.size && written > f.size) throw new Error(`${f.name} is larger than it should be; it was removed.`);
          changed();
        });
        try { await pipeline(Readable.fromWeb(res.body), counted, out); }
        catch (e) { if (f.size && written > f.size) rmSync(part, { force: true }); throw e; }
      }
      if (await hashMatches(part, f.hash)) { renameSync(part, final); return final; }
      rmSync(part, { force: true }); have = 0;
      if (attempt >= 1) throw new Error(`${f.name} did not match its checksum twice; nothing was kept.`);
    }
  }

  async function run(ids) {
    const parts = VOICE_PARTS.filter(p => (!ids || ids.includes(p.id)) && !ready(p));
    const unavailable = parts.find(p => p.platforms && !p.platforms.includes(platform));
    if (unavailable) throw Object.assign(new Error(`The voice engine is not available for ${platform} yet.`), { status: 409 });
    if (state.running) return state.running;
    controller = new AbortController();
    Object.assign(state, { error: null, done: 0, total: parts.reduce((n, p) => n + partSize(p), 0), startedAt: new Date().toISOString() });
    state.running = (async () => {
      try {
        for (const p of parts) {
          state.part = p.id; changed();
          const into = partDir(p);
          for (const f of p.files) {
            state.file = f.name; changed();
            const got = await fetchFile(f, f.unpack ? join(dir, 'downloads') : into, controller.signal);
            if (f.unpack) unpack(got, join(into, 'node_modules', f.unpack));
          }
          if (p.id === 'engine') writeFileSync(join(into, 'package.json'), JSON.stringify({ name: 'kairos-voice-runtime', private: true }));
          writeFileSync(marker(p), JSON.stringify({ hashes: p.files.map(f => f.hash).join(','), at: new Date().toISOString() }));
        }
        rmSync(join(dir, 'downloads'), { recursive: true, force: true });
      } catch (e) {
        state.error = e?.name === 'AbortError' ? 'The download was stopped. Starting it again goes on from where it stopped.' : String(e?.message ?? e);
      } finally {
        state.running = null; state.part = null; state.file = null; changed();
      }
    })();
    changed();
    return state.running;
  }

  return {
    status, ready: () => VOICE_PARTS.every(ready), partReady: id => ready(VOICE_PARTS.find(p => p.id === id)),
    path: (id, file) => join(partDir(VOICE_PARTS.find(p => p.id === id)), file ?? ''),
    start: ids => { const r = run(ids); return r; },
    stop: () => controller?.abort(),
    /** Removes the downloaded voice files (the folder holds nothing else). */
    remove() {
      if (state.running) throw Object.assign(new Error('Stop the download first.'), { status: 409 });
      for (const p of VOICE_PARTS) rmSync(partDir(p), { recursive: true, force: true });
      rmSync(join(dir, 'downloads'), { recursive: true, force: true });
      changed();
    },
  };
}

import { Transform } from 'node:stream';
class TransformCounter extends Transform {
  constructor(onBytes) { super(); this.onBytes = onBytes; }
  _transform(chunk, _enc, done) { try { this.onBytes(chunk.length); done(null, chunk); } catch (e) { done(e); } }
}

/** Unpacks an npm tarball (its files sit under `package/`) into `to`, with the tar that ships with Windows 10 and later. */
function defaultUnpack(tgz, to) {
  const tmp = `${to}.unpack`;
  rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  const r = spawnSync('tar', ['-xzf', tgz, '-C', tmp], { windowsHide: true, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Could not unpack ${tgz}: ${r.stderr || r.error?.message || r.status}`);
  rmSync(to, { recursive: true, force: true }); mkdirSync(dirname(to), { recursive: true });
  renameSync(join(tmp, 'package'), to);
  rmSync(tmp, { recursive: true, force: true });
}

export const voiceFolderEmpty = dir => !existsSync(dir) || readdirSync(dir).length === 0;
