/**
 * The parts Kairos's memory runs on (docs/MEMORY.md), set up like the voice (voice-setup.mjs): every file pinned and checked.
 *
 * - engine: llama.cpp's processor build (MIT), for the embedding model.
 * - runtime: the ONNX runtime for Node (MIT, only its Windows x64 files are kept) and Hugging Face's tokenizers (Apache-2.0),
 *   for the re-ranker.
 * - embed: Qwen3-Embedding-0.6B, Q8_0 GGUF (Apache-2.0): search by meaning.
 * - rerank: hindsight-ai's hs-rerank-1, int8 ONNX (MIT): orders what both searches found.
 *
 * A file already on this computer with the same size and checksum (a copy in the model library's folders, say) is copied
 * instead of downloaded. Kairos keeps its own copy: it never runs another application's files in place.
 */
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { hashMatches } from '../voice-setup.mjs';

const HF = (repo, rev, path) => `https://huggingface.co/${repo}/resolve/${rev}/${path.split('/').map(encodeURIComponent).join('/')}`;
const NPM = (scope, name, version) => `https://registry.npmjs.org/${scope ? `${scope}/` : ''}${name}/-/${name}-${version}.tgz`;
const LLAMA = 'b13435';
const QWEN_EMBED = ['Qwen/Qwen3-Embedding-0.6B-GGUF', '370f27d7550e0def9b39c1f16d3fbaa13aa67728'];
const HS_RERANK = ['hindsight-ai/hs-rerank-1', '6bc7caf42bfcd5873ed76309cd0785cb1f550f51'];

export const MEMORY_PARTS = [
  {
    id: 'engine', label: 'Embedding engine (llama.cpp, processor build)', license: 'MIT', dir: 'engine', platforms: ['win32-x64'],
    files: [{ name: `llama-${LLAMA}-bin-win-cpu-x64.zip`, url: `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA}/llama-${LLAMA}-bin-win-cpu-x64.zip`, size: 27614131, hash: 'sha256:370cb8d2d0c1735a5fb83eec6d4a6916f39566b9fbb864baee9f0d409b47189c', unzip: true }],
    check: 'llama-server.exe',
  },
  {
    id: 'runtime', label: 'Re-ranker runtime (ONNX Runtime, tokenizers)', license: 'MIT, Apache-2.0', dir: 'runtime', platforms: ['win32-x64'],
    files: [
      { name: 'onnxruntime-node.tgz', url: NPM(null, 'onnxruntime-node', '1.31.1'), size: 115391311, hash: 'sha512-ijnSghbDHVWaQ2nDPmVccPlCHI8kH1Mx1aJ4a/qzRP16bBcVs4E3EqZQKZCkhWnbqN1tuQWxagimFtDpbPYYQw==', unpack: 'onnxruntime-node' },
      { name: 'onnxruntime-common.tgz', url: NPM(null, 'onnxruntime-common', '1.31.1'), size: 72322, hash: 'sha512-F+nnYNiQtmNJ95V6R/isBJqiVpdANCrsMEg1OaF+Bkbl3GAtzWLR7Ng17Ld0QtYtYJyotOHPJzOQn1Y6PLZjpg==', unpack: 'onnxruntime-common' },
      { name: 'tokenizers.tgz', url: NPM('@huggingface', 'tokenizers', '0.2.0'), size: 87011, hash: 'sha512-LidMHe1FpcSYH4vcSjXooda34pC0M8m1gmDOv7SQi6Iv+ib1zX7J3sHBCC9/3FPCkn2k1b55FneVqMRxrr99pg==', unpack: '@huggingface/tokenizers' },
    ],
    check: 'node_modules/onnxruntime-node/package.json',
  },
  {
    id: 'embed', label: 'Search by meaning (Qwen3-Embedding 0.6B)', license: 'Apache-2.0', dir: 'embed',
    files: [{ name: 'Qwen3-Embedding-0.6B-Q8_0.gguf', url: HF(...QWEN_EMBED, 'Qwen3-Embedding-0.6B-Q8_0.gguf'), size: 639150592, hash: 'sha256:06507c7b42688469c4e7298b0a1e16deff06caf291cf0a5b278c308249c3e439' }],
  },
  {
    id: 'rerank', label: 'Re-ranker (hs-rerank-1)', license: 'MIT', dir: 'rerank',
    files: [
      { name: 'model.onnx', url: HF(...HS_RERANK, 'onnx/model.onnx'), size: 160582339, hash: 'sha256:c866580692c6bf274b11ca622db4329f4cbfd6f08f96af964badc31d748ef243' },
      { name: 'tokenizer.json', url: HF(...HS_RERANK, 'tokenizer.json'), size: 34363188, hash: 'sha256:609d8f4c067cd3950f88594c5a802616cea245823836ef5848ee4fc40aab5b6f' },
      { name: 'tokenizer_config.json', url: HF(...HS_RERANK, 'tokenizer_config.json'), size: 524, hash: 'git:8b7a20c656c11a316932f41e0c46207665c3a31a' },
    ],
  },
];

const partSize = p => p.files.reduce((n, f) => n + f.size, 0);

/** Windows' own tar (System32) reads drive paths and zip files; another tar earlier on the PATH (Git's, say) may not. */
export function systemTar() {
  const own = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  return process.platform === 'win32' && existsSync(own) ? own : 'tar';
}

/** Files of `size` bytes under `folders` (a few levels deep, links followed): candidates to copy instead of downloading. */
export function filesOfSize(folders, size, { depth = 7 } = {}) {
  const found = [];
  const walk = (dir, left) => {
    let entries; try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { if (left > 0 && !/^(\$RECYCLE\.BIN|System Volume Information|node_modules|\.git)$/i.test(e.name)) walk(p, left - 1); continue; }
      try { if ((e.isFile() || e.isSymbolicLink()) && statSync(p).size === size) found.push(p); } catch { /* unreadable: skipped */ }
    }
  };
  for (const f of folders) if (f && existsSync(f)) walk(f, depth);
  return found;
}

export function createMemoryParts({ dir, places = () => [], fetchImpl = fetch, platform = `${process.platform}-${process.arch}`, changed = () => {}, tar = systemTar() }) {
  const state = { running: null, part: null, file: null, done: 0, total: 0, copied: [], error: null };
  let controller = null;
  const partDir = p => join(dir, p.dir);
  const marker = p => join(partDir(p), '.whole');
  const ready = p => {
    if (p.platforms && !p.platforms.includes(platform)) return false;
    try { return JSON.parse(readFileSync(marker(p), 'utf8')).hashes === p.files.map(f => f.hash).join(',') && (!p.check || existsSync(join(partDir(p), p.check))); } catch { return false; }
  };

  function status() {
    const parts = MEMORY_PARTS.map(p => ({ id: p.id, label: p.label, license: p.license, size: partSize(p),
      state: p.platforms && !p.platforms.includes(platform) ? 'unavailable' : ready(p) ? 'ready' : state.part === p.id ? 'setting-up' : 'missing' }));
    return { ready: parts.every(p => p.state === 'ready'), parts, dir, missingBytes: parts.filter(p => p.state !== 'ready').reduce((n, p) => n + p.size, 0),
      setup: state.running ? { part: state.part, file: state.file, done: state.done, total: state.total } : null, copied: state.copied, error: state.error };
  }

  async function copyIfHere(f, final) {
    for (const p of filesOfSize(places(), f.size)) {
      if (await hashMatches(p, f.hash)) {
        mkdirSync(dirname(final), { recursive: true });
        copyFileSync(p, `${final}.part`);
        if (await hashMatches(`${final}.part`, f.hash)) { renameSync(`${final}.part`, final); state.copied.push({ file: f.name, from: p }); return true; }
        rmSync(`${final}.part`, { force: true });
      }
    }
    return false;
  }

  async function fetchFile(f, into, signal) {
    const final = join(into, f.name), part = `${final}.part`;
    if (existsSync(final) && statSync(final).size === f.size && await hashMatches(final, f.hash)) { state.done += f.size; changed(); return final; }
    if (await copyIfHere(f, final)) { state.done += f.size; changed(); return final; }
    mkdirSync(into, { recursive: true });
    let have = existsSync(part) ? statSync(part).size : 0;
    if (have > f.size) { rmSync(part, { force: true }); have = 0; }
    state.done += have;
    for (let attempt = 0; ; attempt++) {
      if (have < f.size) {
        const res = await fetchImpl(f.url, { headers: have ? { range: `bytes=${have}-` } : {}, signal, redirect: 'follow' });
        if (have && res.status === 200) { state.done -= have; have = 0; }
        else if (!res.ok && res.status !== 206) throw new Error(`${f.name}: the server answered ${res.status}`);
        let written = have;
        const count = new Transform({ transform(chunk, _e, done) {
          written += chunk.length; state.done += chunk.length;
          if (written > f.size) return done(new Error(`${f.name} is larger than it should be; it was removed.`));
          changed(); done(null, chunk);
        } });
        try { await pipeline(Readable.fromWeb(res.body), count, createWriteStream(part, { flags: have ? 'a' : 'w' })); }
        catch (e) { if (written > f.size) rmSync(part, { force: true }); throw e; }
      }
      if (await hashMatches(part, f.hash)) { renameSync(part, final); return final; }
      rmSync(part, { force: true }); have = 0;
      if (attempt >= 1) throw new Error(`${f.name} did not match its checksum twice; nothing was kept.`);
    }
  }

  function unpackTgz(tgz, to) {
    const tmp = `${to}.unpack`;
    rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
    const r = spawnSync(tar, ['-xzf', tgz, '-C', tmp], { windowsHide: true, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`Could not unpack ${tgz}: ${r.stderr || r.error?.message || r.status}`);
    rmSync(to, { recursive: true, force: true }); mkdirSync(dirname(to), { recursive: true });
    renameSync(join(tmp, 'package'), to); rmSync(tmp, { recursive: true, force: true });
  }

  function unzip(zip, to) {
    mkdirSync(to, { recursive: true });
    const r = spawnSync(tar, ['-xf', zip, '-C', to], { windowsHide: true, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`Could not unpack ${zip}: ${r.stderr || r.error?.message || r.status}`);
  }

  /** The ONNX runtime ships every platform's files; only this one's are kept. */
  function pruneRuntime(into) {
    const bin = join(into, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6');
    const [os, arch] = platform.split('-');
    for (const o of existsSync(bin) ? readdirSync(bin) : []) {
      if (o !== os) { rmSync(join(bin, o), { recursive: true, force: true }); continue; }
      for (const a of readdirSync(join(bin, o))) if (a !== arch) rmSync(join(bin, o, a), { recursive: true, force: true });
    }
  }

  async function run(ids) {
    const parts = MEMORY_PARTS.filter(p => (!ids || ids.includes(p.id)) && !ready(p));
    const unavailable = parts.find(p => p.platforms && !p.platforms.includes(platform));
    if (unavailable) throw Object.assign(new Error(`Memory's ${unavailable.label} is not available for ${platform} yet.`), { status: 409 });
    if (state.running) return state.running;
    controller = new AbortController();
    Object.assign(state, { error: null, done: 0, copied: [], total: parts.reduce((n, p) => n + partSize(p), 0) });
    state.running = (async () => {
      try {
        for (const p of parts) {
          state.part = p.id; changed();
          const into = partDir(p), staged = f => f.unzip || f.unpack;
          for (const f of p.files) {
            state.file = f.name; changed();
            const got = await fetchFile(f, staged(f) ? join(dir, 'downloads') : into, controller.signal);
            if (f.unzip) unzip(got, into);
            if (f.unpack) unpackTgz(got, join(into, 'node_modules', f.unpack));
          }
          if (p.id === 'runtime') { pruneRuntime(into); writeFileSync(join(into, 'package.json'), JSON.stringify({ name: 'kairos-memory-runtime', private: true })); }
          if (p.check && !existsSync(join(into, p.check))) throw new Error(`${p.label}: ${p.check} is missing after setup.`);
          writeFileSync(marker(p), JSON.stringify({ hashes: p.files.map(f => f.hash).join(','), at: new Date().toISOString() }));
        }
        rmSync(join(dir, 'downloads'), { recursive: true, force: true });
      } catch (e) {
        state.error = e?.name === 'AbortError' ? 'Setting up was stopped. Starting it again goes on from where it stopped.' : String(e?.message ?? e);
      } finally { state.running = null; state.part = null; state.file = null; changed(); }
    })();
    changed();
    return state.running;
  }

  return {
    status, ready: () => MEMORY_PARTS.every(ready), partReady: id => ready(MEMORY_PARTS.find(p => p.id === id)),
    path: (id, file = '') => join(partDir(MEMORY_PARTS.find(p => p.id === id)), file),
    start: ids => run(ids), stop: () => controller?.abort(),
  };
}
