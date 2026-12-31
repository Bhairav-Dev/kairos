// Kairos: the reading and writing speed under each answer (src/lib/speed-line.ts), the numbers behind it
// (server/agent/engine-speed.mjs, the done frame) and the terminal's line after an answer (cli/render.mjs, cli/api.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { sumEngineRequests } from '../server/agent/engine-speed.mjs';
import { summary } from '../cli/render.mjs';
import { applyFrame } from '../cli/api.mjs';

async function moduleAt(path) {
  const result = await build({ entryPoints: [fileURLToPath(new URL(path, import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}
const { speedParts, speedTitle } = await moduleAt('../src/lib/speed-line.ts');

// one agent turn of two requests on the GTX 1660 Ti: the second reuses the standing instructions from the conversation cache
const TURN = [
  { time: 1000.0, prompt_tokens: 10582, reused: 0, prompt_read: 10582, prompt_ms: 17600, decode_ms: 1200, engine_generated: 70 },
  { time: 1020.0, prompt_tokens: 10900, reused: 10582, prompt_read: 318, prompt_ms: 900, decode_ms: 5000, engine_generated: 300 },
];

test('the engine speed of a turn now says how many prompt tokens were read new and how many came from the cache', () => {
  const s = sumEngineRequests(TURN, { since: 999_000 });
  assert.equal(s.promptRead, 10900);
  assert.equal(s.promptMs, 18500);
  assert.equal(s.reused, 10582);
  assert.equal(s.promptTps, 589.2);
  assert.equal(s.tps, 59.7);
  // a request that only reused its prompt adds to the cache count, not to the reading time
  const cached = sumEngineRequests([{ time: 5, prompt_tokens: 900, reused: 900, prompt_read: 0, prompt_ms: 0, decode_ms: 1000, engine_generated: 60 }], { since: 0 });
  assert.equal(cached.promptRead, 0);
  assert.equal(cached.reused, 900);
  assert.equal(cached.promptTps, null);
});

test('the line under an answer: read and write speed, tokens and time', () => {
  const m = { promptTps: 589.2, tps: 59.7, tokens: 370, durationMs: 24300, promptRead: 10900, promptMs: 18500, reused: 10582, ttftMs: 640 };
  assert.deepEqual(speedParts(m), ['Read 589 tok/s', 'Write 59.7 tok/s', '370 tokens', '24.3 s']);
  const title = speedTitle(m);
  assert.match(title, /Read: 10,900 new prompt tokens in 18.5 s \(10,582 more were already in the conversation cache\)\./);
  assert.match(title, /Write: 370 tokens at 59.7 tok\/s\./);
  assert.match(title, /First word after 640 ms\./);
  assert.match(title, /The whole answer took 24.3 s\./);
});

test('the line without a reading speed: a model online, or a prompt that came all from the cache', () => {
  assert.deepEqual(speedParts({ tps: 42, tokens: 120, durationMs: 3000 }), ['Write 42.0 tok/s', '120 tokens', '3.0 s']);
  assert.deepEqual(speedParts({ tps: 61.2, tokens: 50, promptRead: 0, reused: 900 }), ['Read from cache', 'Write 61.2 tok/s', '50 tokens']);
  assert.match(speedTitle({ promptRead: 0, reused: 900 }), /all 900 prompt tokens came from the conversation cache/);
  assert.deepEqual(speedParts({}), []);
  assert.equal(speedTitle({}), '');
  assert.deepEqual(speedParts({ tokens: 5, demo: true }), ['5 tokens', 'Example']);
  assert.equal(speedParts({ durationMs: 90_500 })[0], '1 min 31 s');
});

test('the terminal says the same after an answer', () => {
  const plain = { dim: s => s };
  const reply = {};
  applyFrame(reply, {}, { type: 'done', durationMs: 24300, tokensOut: 370, tps: 59.7, promptTps: 589.2, promptRead: 10900, promptMs: 18500, reused: 10582, ttftMs: 640 });
  assert.equal(reply.promptTps, 589.2);
  assert.equal(reply.reused, 10582);
  const line = summary({ ...reply, tokens: 370 }, plain);
  assert.match(line, /read 589 tok\/s · write 59.7 tok\/s/);
  assert.match(summary({ tokens: 50, tps: 61.2, promptRead: 0, reused: 900 }, plain), /read from cache · write 61.2 tok\/s/);
  assert.doesNotMatch(summary({ tokens: 50, tps: 30 }, plain), /read/);
});
