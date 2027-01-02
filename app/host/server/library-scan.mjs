/**
 * Looks through one folder for model files and prints what it found as JSON. It runs as a process of its own (library.mjs starts it with a time
 * limit), because reading a drive that does not answer blocks whoever asks: then this process is given up, not the app.
 *
 *   node library-scan.mjs FOLDER
 *
 * Only names, sizes and headers are read. Nothing is written. Links are not followed. The stores of Ollama and LM Studio are named and left out:
 * their files have names and shared parts of their own.
 */
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readGGUF } from './gguf.mjs';

const MAX_DEPTH = 8, MAX_ENTRIES = 60_000;
const SKIP = /^(\$RECYCLE\.BIN|System Volume Information|node_modules|\.git|\.venv|venv|__pycache__)$/i;
const SHARD = /^(.*)-(\d{5})-of-(\d{5})\.(gguf|safetensors)$/i;
/** Model types Kairos's engine reads, as their files name them. Whether this very file loads is only known when it is set up. */
export const ENGINE_TYPES = new Set(['qwen4exp', 'qwen35moe', 'inkling2', 'inkling2_loop', 'hy4', 'hy4flash', 'hy_v4_flash', 'ling32']);
const FILE_TYPES = { 0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 19: 'IQ2_XXS', 20: 'IQ2_XS', 21: 'Q2_K_S', 22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M', 28: 'IQ2_S', 29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16' };
/** The size name in a file name ("UD-Q4_K_M", "IQ2_S", "Q2_0", "fp16"): what people call it, more exact than the header's number. */
export const quantOf = name => /(?:^|[-_.])((?:UD-)?(?:I?Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32|FP16|FP8|NF4))(?=[-_.]|$)/i.exec(name.replace(SHARD, '$1').replace(/\.(gguf|safetensors|strata)$/i, ''))?.[1].toUpperCase() ?? null;
export const modelId = path => createHash('sha256').update(path.toLowerCase()).digest('hex').slice(0, 12);

/** What a part of an image or video model is, from the folder names image programs use. */
function imagePart(path) {
  const p = path.toLowerCase();
  if (/[\\/](loras?|lycoris)[\\/]/.test(p)) return 'lora';
  if (/[\\/](vae|text_encoders?|clip|clip_vision|controlnet|upscale_models|embeddings)[\\/]/.test(p)) return 'part';
  if (/[\\/](checkpoints|diffusion_models|unet|stable-diffusion)[\\/]/.test(p)) return 'image';
  return null;
}

export function scanFolder(root) {
  const items = [], skipped = [], groups = new Map(), unfinished = new Map(), configs = new Map();
  let entries = 0, truncated = false;
  const walk = (dir, depth) => {
    let list;
    try { list = readdirSync(dir, { withFileTypes: true }); } catch (e) { if (dir === root) throw e; skipped.push({ path: dir, why: 'could not be opened' }); return; }
    const names = new Set(list.map(e => e.name));
    if (names.has('blobs') && names.has('manifests')) { skipped.push({ path: dir, why: 'Ollama' }); return; }
    if (/lm[-_ ]?studio/i.test(basename(dir))) { skipped.push({ path: dir, why: 'LM Studio' }); return; }
    if (names.has('config.json')) configs.set(dir, true);
    for (const e of list) {
      if (++entries > MAX_ENTRIES) { truncated = true; return; }
      const path = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (depth < MAX_DEPTH && !SKIP.test(e.name)) walk(path, depth + 1); continue; }
      if (!e.isFile()) continue;
      if (/\.(incomplete|part|crdownload)$/i.test(e.name)) {
        const cache = path.toLowerCase().indexOf(`${sep}.cache${sep}huggingface${sep}`), owner = cache > 0 ? path.slice(0, cache) : dir;
        unfinished.set(owner, [...(unfinished.get(owner) ?? []), path]); continue;
      }
      const ext = /\.(gguf|safetensors|strata)$/i.exec(e.name)?.[1].toLowerCase();
      if (!ext) continue;
      const shard = SHARD.exec(e.name), key = join(dir, shard ? `${shard[1]}|${shard[3]}|${ext}` : e.name);
      groups.set(key, { dir, ext, stem: shard ? shard[1] : e.name.replace(/\.[^.]+$/, ''), of: shard ? Number(shard[3]) : 1, paths: [...(groups.get(key)?.paths ?? []), path] });
    }
  };
  walk(root, 0);

  const fileOf = path => { const s = statSync(path, { bigint: true }); return { path, bytes: Number(s.size), key: `${s.dev}:${s.ino}`, links: Number(s.nlink), mtimeMs: Number(s.mtimeMs) }; };
  for (const g of groups.values()) {
    g.paths.sort();
    let files;
    try { files = g.paths.map(fileOf); } catch { continue; }   // it went away while we looked
    const first = g.paths[0], item = { id: modelId(first), name: g.stem, title: null, folder: g.dir, files, bytes: files.reduce((n, f) => n + f.bytes, 0), format: g.ext, quant: quantOf(basename(first)), type: null, context: null, kind: 'chat', engine: false, problem: null };
    if (g.of > 1 && files.length < g.of) item.problem = `${g.of - files.length} of ${g.of} parts ${g.of - files.length === 1 ? 'is' : 'are'} missing`;
    if (g.ext === 'gguf') {
      try {
        const m = readGGUF(first).metadata, type = m['general.architecture'] ?? null;
        item.type = type; item.title = String(m['general.name'] ?? '').trim().slice(0, 160) || null; item.context = m[`${type}.context_length`] ?? null;
        item.quant ??= FILE_TYPES[m['general.file_type']] ?? null;
        item.engine = ENGINE_TYPES.has(type);
        if (type === 'clip' || m['general.type'] === 'mmproj' || /^mmproj/i.test(g.stem)) item.kind = 'reader';
        else if (m['general.type'] === 'adapter') item.kind = 'lora';
        else if (/encoder|bert|embed/i.test(type ?? '')) item.kind = imagePart(first) ? 'part' : 'search';
        else if (!type) item.kind = 'other';
      } catch (e) { item.problem ??= e.message; }
    } else if (g.ext === 'strata') { item.engine = true; item.type = 'strata'; if (/vision|mtp|engram|loop/i.test(g.stem)) item.kind = 'reader'; }
    else {
      item.kind = imagePart(first) ?? (configs.has(g.dir) ? 'chat' : 'other');
      if (item.kind === 'chat') { try { const c = JSON.parse(readFileSync(join(g.dir, 'config.json'), 'utf8')); item.type = c.model_type ?? null; item.context = c.max_position_embeddings ?? c.text_config?.max_position_embeddings ?? null; } catch { /* named by its file only */ } }
      const head = Buffer.alloc(8), fd = openSync(first, 'r');
      try { if (readSync(fd, head, 0, 8, 0) !== 8 || Number(head.readBigUInt64LE()) > files[0].bytes) item.problem ??= 'This file is not whole.'; } finally { closeSync(fd); }
    }
    // Kairos's own cut of a model it has set up ("trunk40-…"): part of that model, not a second one.
    if (/^trunk\d+-/.test(g.stem)) item.kind = 'prepared';
    items.push(item);
  }
  // A picture reader goes with the models of its folder; without one it stands alone.
  for (const reader of items.filter(i => i.kind === 'reader')) {
    const with_ = items.filter(i => i.folder === reader.folder && i.kind === 'chat');
    for (const model of with_) (model.readers ??= []).push(reader.id);
    reader.alone = !with_.length;
  }
  const leftovers = [...unfinished].map(([owner, paths]) => { const files = paths.flatMap(p => { try { return [fileOf(p)]; } catch { return []; } }); return { id: modelId(`${owner}|unfinished`), name: relative(dirname(root), owner) || basename(owner), folder: owner, files, bytes: files.reduce((n, f) => n + f.bytes, 0), newest: Math.max(0, ...files.map(f => f.mtimeMs)) }; }).filter(l => l.bytes > 0);
  return { root, items, leftovers, skipped, truncated };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.stdout.write(JSON.stringify(scanFolder(process.argv[2]))); }
  catch (e) { process.stdout.write(JSON.stringify({ root: process.argv[2], error: e.code === 'ENOENT' ? 'missing' : e.message })); }
}
