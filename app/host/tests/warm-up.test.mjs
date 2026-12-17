/** The assistant's standing text is read once for each load, stopped at the first word, and never in front of a person. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWarmUp, WARM_UP_CHAT } from '../server/agent/warm-up.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
function fake({ fail = false } = {}) {
  const calls = [];
  let end = null;
  return { calls, runTurn: async o => {
    calls.push(['run', o.chatId, o.choice.instanceId, o.mode]);
    if (fail) throw new Error('no harness');
    await new Promise(r => { end = r; o.onFrame({ type: 'start' }); o.onFrame({ type: 'reasoning', text: 'a' }); o.onFrame({ type: 'reasoning', text: 'b' }); });
  }, stop: async id => { calls.push(['stop', id]); end?.(); }, forget: id => calls.push(['forget', id]) };
}

test('one quiet turn after a load, stopped at the first word and forgotten', async () => {
  const agent = fake(); let loaded = [{ id: 'a' }];
  const warm = createWarmUp({ agent, ready: () => loaded, workspace: () => 'W', delayMs: 5 });
  warm.note(); warm.note(); await wait(30); await warm.settled(); warm.note(); await wait(30);
  assert.deepEqual(agent.calls, [['run', WARM_UP_CHAT, 'a', 'manual'], ['stop', WARM_UP_CHAT], ['forget', WARM_UP_CHAT]]);
  loaded = []; warm.note(); loaded = [{ id: 'a' }]; warm.note(); await wait(30); await warm.settled();
  assert.equal(agent.calls.filter(c => c[0] === 'run').length, 2, 'a new load reads it again');
});

test('a person who is already being answered is never made to wait', async () => {
  const agent = fake(), warm = createWarmUp({ agent, ready: () => [{ id: 'a' }], workspace: () => 'W', busy: () => true, delayMs: 5 });
  warm.note(); await wait(30);
  assert.deepEqual(agent.calls, []);
});

test('a model that is unloaded before it begins is left alone; a failure is logged and not repeated', async () => {
  const agent = fake(); let loaded = [{ id: 'a' }];
  const warm = createWarmUp({ agent, ready: () => loaded, workspace: () => 'W', delayMs: 10 });
  warm.note(); loaded = []; await wait(30);
  assert.deepEqual(agent.calls, []);
  const lines = [], bad = fake({ fail: true }), again = createWarmUp({ agent: bad, ready: () => [{ id: 'b' }], workspace: () => 'W', delayMs: 5, log: t => lines.push(t) });
  again.note(); await wait(30); await again.settled(); again.note(); await wait(30);
  assert.equal(bad.calls.filter(c => c[0] === 'run').length, 1);
  assert.match(lines[0], /not read ahead: no harness/);
});
