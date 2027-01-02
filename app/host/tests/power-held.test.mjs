import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNvidiaReadings, readGpuTelemetry } from '../server/device-probes.mjs';
import { HELD_SHARE, powerHeldBack, powerHeldText } from '../server/power-held.mjs';
import { powerCommand } from '../cli/kairos.mjs';

// the line nvidia-smi gives for the laptop of 2026-12-30: a GTX 1660 Ti held at 30 of its 80 W after a flat battery
const HELD = 'GPU-a, 45, 98, 4200, 27.3, 30.00, 3, 3, 8, 0, 1380, 80.00';
const FULL = 'GPU-a, 67, 99, 4400, 79.8, 80.00, 3, 3, 8, 0, 1875, 80.00';

test('the enforced power limit and the card\'s own limit are read from nvidia-smi', () => {
  const [r] = parseNvidiaReadings(HELD);
  assert.equal(r.powerLimitW, 30);
  assert.equal(r.powerDefaultW, 80);
  assert.equal(r.clockMhz, 1380);
  // an older line without the last field still parses, with no own limit
  assert.equal(parseNvidiaReadings('GPU-a, 45, 98, 4200, 27.3, 30.00, 3, 3, 8, 0, 1380')[0].powerDefaultW, null);
  assert.equal(parseNvidiaReadings('GPU-a, 45, 98, 4200, 27.3, [N/A], 3, 3, 8, 0, 1380, [N/A]')[0].powerLimitW, null);
});

test('the telemetry asks for the enforced limit, not power.limit (a laptop reports that as N/A)', async () => {
  let asked = null;
  const run = async (cmd, args) => { if (cmd === 'nvidia-smi' && args[0].startsWith('--query-gpu=')) { asked = args[0]; return HELD; } return ''; };
  const [g] = await readGpuTelemetry([{ id: 'GPU-a', index: 0, vendor: 'nvidia' }], { transfer: false, windowsPoll: false, run });
  assert.match(asked, /enforced\.power\.limit/);
  assert.match(asked, /power\.default_limit$/);
  assert.doesNotMatch(asked, /,power\.limit,/);
  assert.equal(g.powerLimitW, 30);
  assert.equal(g.powerDefaultW, 80);
});

test('a card is held back below 60% of its own limit, and only then', () => {
  const held = powerHeldBack(parseNvidiaReadings(HELD));
  assert.deepEqual(held, { id: 'GPU-a', limitW: 30, defaultW: 80 });
  assert.equal(powerHeldBack(parseNvidiaReadings(FULL)), null);
  assert.equal(powerHeldBack([{ id: 'x', powerLimitW: 80 * HELD_SHARE, powerDefaultW: 80 }]), null);   // exactly at the share: quiet
  assert.equal(powerHeldBack([{ id: 'x', powerLimitW: 200, powerDefaultW: 250 }]), null);   // a desktop card set a little lower
  assert.equal(powerHeldBack([{ id: 'x', powerLimitW: 30, powerDefaultW: null }]), null);   // no own limit: nothing to compare
  assert.equal(powerHeldBack([{ id: 'x', powerLimitW: 0, powerDefaultW: 80 }]), null);
  assert.equal(powerHeldBack(null), null);
  // the first held card of several
  assert.equal(powerHeldBack([{ id: 'a', powerLimitW: 80, powerDefaultW: 80 }, { id: 'b', powerLimitW: 20, powerDefaultW: 80 }]).id, 'b');
});

test('the text names the numbers and what to do', () => {
  const text = powerHeldText({ id: 'GPU-a', limitW: 30, defaultW: 80 });
  assert.match(text, /30 W of its 80 W/);
  assert.match(text, /charger/);
  assert.match(text, /15 seconds/);
  assert.equal(powerHeldText(null), null);
});

const plain = { bold: s => s, dim: s => s, orange: s => s };

test('kairos power prints the limits and the warning, and asks again when the first reading is empty', async () => {
  const answers = [
    { hardware: { gpus: [] } },
    { hardware: { gpus: [{ id: 'GPU-a', powerW: 27, powerLimitW: 30, powerDefaultW: 80 }], powerHeld: { id: 'GPU-a', limitW: 30, defaultW: 80, text: powerHeldText({ limitW: 30, defaultW: 80 }) } } },
  ];
  const lines = [];
  const code = await powerCommand([], { api: { get: async () => answers.shift() }, p: plain, print: t => lines.push(t), wait: async () => {} });
  assert.equal(code, 1);
  assert.match(lines[0], /30 W allowed now, 80 W its own limit/);
  assert.match(lines[0], /drawing 27 W/);
  assert.match(lines[1], /held at 30 W of its 80 W/);
});

test('kairos power says when nothing holds the card back, or when no card reports a limit', async () => {
  let lines = [];
  let code = await powerCommand([], { api: { get: async () => ({ hardware: { gpus: [{ id: 'GPU-a', powerLimitW: 80, powerDefaultW: 80 }], powerHeld: null } }) }, p: plain, print: t => lines.push(t), wait: async () => {} });
  assert.equal(code, 0);
  assert.equal(lines.at(-1), 'Not held back.');
  lines = [];
  code = await powerCommand([], { api: { get: async () => ({ hardware: { gpus: [] } }) }, p: plain, print: t => lines.push(t), wait: async () => {} });
  assert.equal(code, 0);
  assert.match(lines[0], /No graphics card reports its power limit/);
  await assert.rejects(powerCommand(['x'], { api: {}, p: plain }), /kairos power/);
});
