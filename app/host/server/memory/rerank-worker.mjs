/**
 * The re-ranker in a process of its own (engine.mjs starts it with fork): hs-rerank-1 on the ONNX runtime for Node. Its own process,
 * because the voice engine loads another copy of the ONNX runtime into the host.
 *
 * Messages: { id, query, docs: [text…] } → { id, scores: [0..1…] } or { id, error }. MEMORY_RUNTIME and MEMORY_RERANK name the
 * folders memory/parts.mjs set up; MEMORY_THREADS how many processor threads it may use.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const runtime = process.env.MEMORY_RUNTIME, model = process.env.MEMORY_RERANK, threads = Number(process.env.MEMORY_THREADS) || 4;
const MAX_TOKENS = 512;   // the question and one passage together; longer passages are cut (chunks are about 250 words)

let ready;
async function load() {
  const require = createRequire(join(runtime, 'node_modules', 'x.js'));
  const ort = require('onnxruntime-node');
  const { Tokenizer } = await import(pathToFileURL(join(runtime, 'node_modules', '@huggingface', 'tokenizers', 'dist', 'tokenizers.mjs')).href);
  const json = JSON.parse(readFileSync(join(model, 'tokenizer.json'), 'utf8'));
  const tok = new Tokenizer(json, JSON.parse(readFileSync(join(model, 'tokenizer_config.json'), 'utf8')));
  const sess = await ort.InferenceSession.create(join(model, 'model.onnx'), { intraOpNumThreads: threads, interOpNumThreads: 1, executionProviders: ['cpu'] });
  const sample = tok.encode('a', { text_pair: 'b', add_special_tokens: true }).ids;
  const bos = sample[0], eos = sample[sample.length - 1], pad = json.model.vocab['<pad>'] ?? 0;
  const words = t => tok.encode(t, { add_special_tokens: false }).ids;
  return { ort, sess, bos, eos, pad, words };
}

async function score(query, docs) {
  const { ort, sess, bos, eos, pad, words } = await (ready ??= load());
  const q = words(query).slice(0, 128);
  const rows = docs.map(d => [bos, ...q, eos, ...words(d).slice(0, Math.max(16, MAX_TOKENS - q.length - 3)), eos]);
  const L = Math.max(...rows.map(r => r.length));
  const ids = new BigInt64Array(rows.length * L).fill(BigInt(pad)), mask = new BigInt64Array(rows.length * L);
  rows.forEach((r, i) => r.forEach((v, j) => { ids[i * L + j] = BigInt(v); mask[i * L + j] = 1n; }));
  const feed = { input_ids: new ort.Tensor('int64', ids, [rows.length, L]), attention_mask: new ort.Tensor('int64', mask, [rows.length, L]) };
  const out = await sess.run(Object.fromEntries(Object.entries(feed).filter(([k]) => sess.inputNames.includes(k))));
  return Array.from(out[sess.outputNames[0]].data, x => 1 / (1 + Math.exp(-x)));
}

process.on('message', async m => {
  try { process.send({ id: m.id, scores: m.docs?.length ? await score(String(m.query ?? ''), m.docs.map(String)) : [] }); }
  catch (e) { process.send({ id: m.id, error: String(e?.message ?? e) }); }
});
process.on('disconnect', () => process.exit(0));
