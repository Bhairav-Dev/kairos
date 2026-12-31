import test from 'node:test';
import assert from 'node:assert/strict';
import { createConversationLimit, validLimit } from '../server/conversation-limit.mjs';
import { limitCommand } from '../cli/kairos.mjs';

const tick = () => new Promise(r => setTimeout(r, 5));

test('no limit changes nothing', async () => {
  const c = createConversationLimit({ limit: () => null, pollMs: 1 });
  for (const id of ['a', 'b', 'c', 'd']) assert.equal(await c.enter(id), true);
  assert.deepEqual(c.state(), { limit: null, running: 4, waiting: 0 });
});

test('over the limit a conversation waits its turn, first come first served, and says why', async () => {
  let max = 2;
  const c = createConversationLimit({ limit: () => max, pollMs: 1 });
  assert.equal(await c.enter('a'), true);
  assert.equal(await c.enter('b'), true);
  const said = { c: [], d: [] }, started = [];
  const pc = c.enter('c', { say: t => said.c.push(t) }).then(ok => { started.push(['c', ok]); });
  await tick();
  const pd = c.enter('d', { say: t => said.d.push(t) }).then(ok => { started.push(['d', ok]); });
  await tick();
  assert.deepEqual(started, [], 'both wait');
  assert.match(said.c[0], /2 conversations are working and your limit is 2/);
  assert.match(said.d[0], /1 more is waiting before this one/);
  assert.deepEqual(c.state(), { limit: 2, running: 2, waiting: 2 });
  c.leave('a');
  await pc; await tick();
  assert.deepEqual(started, [['c', true]], 'the first in line starts, the second still waits');
  assert.equal(said.d.length >= 2 && /starts as soon as/.test(said.d.at(-1)), true, 'the second is told it is next');
  max = 4; await pd;
  assert.deepEqual(started.at(-1), ['d', true], 'a raised limit lets it start');
  assert.equal(await c.enter('b'), true, 'a conversation already running is not counted twice');
});

test('a conversation stopped while it waits leaves the line', async () => {
  const c = createConversationLimit({ limit: () => 1, pollMs: 1 });
  await c.enter('a');
  const stop = new AbortController();
  const waiting = c.enter('b', { signal: stop.signal });
  await tick(); stop.abort();
  assert.equal(await waiting, false);
  assert.equal(c.state().waiting, 0);
  c.leave('a');
  assert.equal(await c.enter('c'), true);
});

test('the setting takes no limit or one of the choices', () => {
  assert.deepEqual([validLimit(null), validLimit('none'), validLimit(0), validLimit(2), validLimit('3'), validLimit(5), validLimit(-1)], [null, null, null, 2, 3, undefined, undefined]);
});

test('kairos limit: shows it, sets it, and clears it', async () => {
  const sent = [], lines = [], p = new Proxy({}, { get: () => s => String(s) });
  const api = { get: async () => ({ limit: null, running: 1, waiting: 0 }), post: async (_, b) => { sent.push(b); return { limit: b.max, running: 1, waiting: 0 }; } };
  await limitCommand([], { api, p, print: l => lines.push(l) });
  assert.match(lines.at(-1), /no limit · now 1 working, 0 waiting/);
  await limitCommand(['2'], { api, p, print: l => lines.push(l) });
  assert.deepEqual(sent.at(-1), { max: 2 }); assert.match(lines.at(-1), /Conversations at once: 2/);
  await limitCommand(['none'], { api, p, print: l => lines.push(l) });
  assert.deepEqual(sent.at(-1), { max: null });
  await assert.rejects(limitCommand(['lots'], { api, p }), /kairos limit N/);
});
