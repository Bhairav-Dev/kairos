import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOnlineHelpers, normalizeHelpers, UsageTap, HELPER_DEFAULTS } from '../server/helpers-online.mjs';
import { createLlmProxy } from '../server/agent/llm-shape.mjs';
import { buildProfile } from '../server/agent/profile.mjs';
import { helpersCommand } from '../cli/helpers.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'kairos-helpers-'));
const local = [{ id: 'inst-1', label: 'Qwen', baseUrl: 'http://127.0.0.1:8095/v1', modelId: 'qwen', context: 32768, key: 'local-key' }];
const conn = { id: 'or-1', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', protocol: 'openai-chat', apiKey: 'test-key-not-real', models: [{ id: 'deepseek/deepseek-v3.2', name: 'DeepSeek V3.2', contextMax: 64000 }, { id: 'other/m', name: 'Other' }] };

test('settings: three modes, money rounded, prices may be cleared, anything odd keeps the old value', () => {
  assert.deepEqual(normalizeHelpers({}), HELPER_DEFAULTS);
  const s = normalizeHelpers({ mode: 'online', connectionId: 'or-1', modelId: 'm', perJob: '0.555', perDay: -3, priceIn: '0.27', priceOut: '' });
  assert.deepEqual([s.mode, s.perJob, s.perDay, s.priceIn, s.priceOut], ['online', 0.56, HELPER_DEFAULTS.perDay, 0.27, null]);
  assert.equal(normalizeHelpers({ mode: 'everything' }, s).mode, 'online');
});

test('usage is read from a stream and from a whole reply, with the provider\'s cost', () => {
  const sse = new UsageTap(true);
  sse.push(Buffer.from('data: {"choices":[{"delta":{"content":"Hi"}}],"model":"x"}\n\ndata: {"choices":[],"usage":{"prompt_tokens":120,"completion_tokens":30,"cost":0.0012}}\n'));
  sse.push(Buffer.from('\ndata: [DONE]\n'));
  assert.deepEqual(sse.end(), { prompt_tokens: 120, completion_tokens: 30, cost: 0.0012 });
  const whole = new UsageTap(false);
  whole.push(Buffer.from('{"model":"y","usage":{"prompt_tokens":5,'));
  whole.push(Buffer.from('"completion_tokens":2}}'));
  assert.deepEqual(whole.end(), { prompt_tokens: 5, completion_tokens: 2 });
  assert.equal(whole.model, 'y');
});

function helpers({ settings, reachable = true, jobs = [{ id: 'chat-1', since: 't0' }], dir }) {
  let s = normalizeHelpers(settings);
  const notes = [];
  let up = reachable, probes = 0;
  const h = createOnlineHelpers({ settings: () => s, connections: () => [conn, { id: 'xl', name: 'Experiential Labs', baseUrl: 'https://api.experientiallabs.ai/v1' }], jobs: () => jobs,
    ledgerFile: join(dir, 'spend.jsonl'), probe: async () => { probes++; return up; }, notify: (what, c) => notes.push([what, c.name]), probeEveryMs: 0 });
  return { h, notes, set: patch => { s = normalizeHelpers(patch, s); }, net: v => { up = v; }, probes: () => probes };
}

test('the leash: off, no internet, no price, and the limits each stop a request with words the agent can act on', async () => {
  const dir = temp();
  try {
    const t = helpers({ settings: { mode: 'local' }, dir });
    assert.match((await t.h.allow()).message, /switched off/);
    t.set({ mode: 'online', connectionId: 'or-1', modelId: 'deepseek/deepseek-v3.2', perJob: 0.01, perDay: 0.03 });
    assert.equal((await t.h.allow()).ok, true, 'OpenRouter reports its own cost, so no price is needed');
    t.net(false);
    const off = await t.h.allow();
    assert.match(off.message, /no internet connection to OpenRouter.*Do this part yourself/);
    assert.deepEqual(t.notes, [['offline', 'OpenRouter']], 'said once when it went away');
    await t.h.allow();
    assert.equal(t.notes.length, 1, 'not said again');
    t.net(true); await t.h.allow();
    assert.deepEqual(t.notes.at(-1), ['back', 'OpenRouter']);
    // What it cost: the provider's figure.
    const e = t.h.record({ prompt_tokens: 1000, completion_tokens: 200, cost: 0.006 });
    assert.deepEqual([e.cost, e.how, e.jobs], [0.006, 'reported', ['chat-1@t0']]);
    t.h.record({ prompt_tokens: 1000, completion_tokens: 200, cost: 0.006 });
    assert.match((await t.h.allow()).message, /This job's limit for online helpers \(\$0\.01\) is reached/);
    // Another job, same day: the day's limit comes next.
    const t2 = helpers({ settings: { mode: 'online', connectionId: 'or-1', modelId: 'deepseek/deepseek-v3.2', perJob: 1, perDay: 0.012 }, dir, jobs: [{ id: 'chat-2', since: 't1' }] });
    assert.match((await t2.h.allow()).message, /Today's limit .*\$0\.01\) is reached/, 'the ledger on disk is read back');
    // A provider that does not report the cost needs a price first, then the price counts.
    const t3 = helpers({ settings: { mode: 'online', connectionId: 'xl', modelId: 'x', perDay: 0 }, dir: temp() });
    assert.match((await t3.h.allow()).message, /does not know what x costs/);
    t3.set({ priceIn: 2, priceOut: 8 });
    assert.equal((await t3.h.allow()).ok, true);
    assert.equal(t3.h.record({ prompt_tokens: 1_000_000, completion_tokens: 500_000 }).cost, 6);
    assert.deepEqual(t.h.shape({ stream: true, messages: [] }), { stream: true, messages: [], stream_options: { include_usage: true }, usage: { include: true } });
    assert.deepEqual(t3.h.shape({ stream: false }), { stream: false }, 'only OpenRouter is asked for usage accounting');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** A stand-in for an OpenAI-compatible provider: streams a short reply and its usage, and remembers what it was sent. */
function fakeProvider() {
  const got = [];
  const server = http.createServer((req, res) => {
    let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
      got.push({ url: req.url, body: JSON.parse(b || '{}'), auth: req.headers.authorization, encoding: req.headers['accept-encoding'] ?? null });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"choices":[{"delta":{"content":"Done."}}],"model":"deepseek/deepseek-v3.2"}\n\n');
      res.write('data: {"choices":[],"usage":{"prompt_tokens":2000,"completion_tokens":100,"cost":0.006}}\n\n');
      res.end('data: [DONE]\n\n');
    });
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ server, got, base: `http://127.0.0.1:${server.address().port}/v1` })));
}

test('through the proxy: a helper request is shaped, sent, counted, and refused once the limit is reached', async () => {
  const dir = temp(), provider = await fakeProvider();
  let s = normalizeHelpers({ mode: 'online', connectionId: 'or-1', modelId: 'deepseek/deepseek-v3.2', perJob: 0.01, perDay: 1 });
  const h = createOnlineHelpers({ settings: () => s, connections: () => [conn], jobs: () => [{ id: 'chat-9', since: 'now' }], ledgerFile: join(dir, 'spend.jsonl'), probe: async () => true });
  const proxy = createLlmProxy({ targetOf: key => key === 'api-or~h' ? provider.base : null, samplingNow: () => null, metered: h });
  const front = http.createServer((req, res) => { const m = /^\/agent-llm\/([^/]+)(\/.*)$/.exec(req.url); proxy(req, res, m[1], m[2]); });
  await new Promise(ok => front.listen(0, '127.0.0.1', ok));
  const ask = () => fetch(`http://127.0.0.1:${front.address().port}/agent-llm/api-or~h/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer test-key-not-real', 'accept-encoding': 'gzip' }, body: JSON.stringify({ model: 'deepseek/deepseek-v3.2', stream: true, messages: [{ role: 'user', content: 'Sum 2+2' }] }) });
  try {
    const r1 = await ask();
    assert.equal(r1.status, 200);
    assert.match(await r1.text(), /Done\./);
    await new Promise(ok => setTimeout(ok, 50));
    assert.deepEqual(provider.got[0].body.stream_options, { include_usage: true });
    assert.deepEqual(provider.got[0].body.usage, { include: true });
    assert.equal(provider.got[0].auth, 'Bearer test-key-not-real', 'the key goes on to the provider');
    assert.equal(provider.got[0].encoding, null, 'asked for a plain reply so the usage can be read');
    const ledger = readFileSync(join(dir, 'spend.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
    assert.deepEqual([ledger[0].cost, ledger[0].tokensIn, ledger[0].tokensOut, ledger[0].jobs[0]], [0.006, 2000, 100, 'chat-9@now']);
    await (await ask()).text();
    await new Promise(ok => setTimeout(ok, 50));
    const r3 = await ask();
    assert.equal(r3.headers.get('x-kairos-helper'), 'refused');
    const said = (await r3.text()).split('\n').filter(l => l.startsWith('data: {')).map(l => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content ?? '').join('');
    assert.match(said, /^\[Kairos\] This job's limit .* is reached\. Do the rest yourself/, 'the helper ends with the reason, so the agent reads it');
    assert.equal(provider.got.length, 2, 'the refused request never left the computer');
  } finally { front.close(); provider.server.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('the profile: Off leaves the helper tools out, This computer keeps helpers local, Online adds one metered route and makes it the default', () => {
  const tools = { off: new Set(), search: { provider: 'builtin', key: '' } };
  const proxyBase = 'http://127.0.0.1:47841/api/internal/agent-llm';
  const before = buildProfile({ local, connections: [conn], tools, proxyBase });
  const offProfile = buildProfile({ local, connections: [conn], tools, proxyBase, helpers: { mode: 'off' } });
  assert.notEqual(offProfile.signature, before.signature);
  assert.doesNotMatch(offProfile.patch, /strata-models/, 'no helper model table when helpers are off');
  const localOnly = buildProfile({ local, connections: [conn], tools, proxyBase, helpers: { mode: 'local' } });
  const routesOf = p => JSON.parse(p.patch.replace(/^#.*\n/, '').replace(/!!js \S+/g, '""')).find(e => e.insert?.[0]?.id === 'strata-models')?.insert[0].config;
  assert.deepEqual(routesOf(localOnly).routes.map(r => r.local), [true]);
  const online = buildProfile({ local, connections: [conn], tools, proxyBase, helpers: { mode: 'online', connectionId: 'or-1', modelId: 'deepseek/deepseek-v3.2' } });
  const cfg = routesOf(online);
  const helper = cfg.routes.find(r => r.online);
  assert.match(helper.provider, /^api-.*~h$/);
  assert.equal(helper.model, 'deepseek/deepseek-v3.2');
  assert.deepEqual(cfg.helperDefault, { provider: helper.provider, model: 'deepseek/deepseek-v3.2', name: 'DeepSeek V3.2 (online helper)' });
  assert.equal(cfg.routes.filter(r => !r.local).length, 1, 'only the chosen online model, and only through the metered route');
  assert.equal(online.shapeTargets[helper.provider], 'https://openrouter.ai/api/v1');
  assert.match(online.patch, new RegExp(`"baseURL": "${proxyBase.replace(/\//g, '\\/')}\\/${helper.provider.replace('~', '~')}\\/v1"`));
  assert.doesNotMatch(online.patch, /test-key-not-real/, 'the key stays out of the profile');
});

test('kairos helpers: the switch, an online model by name, limits, prices, and what was spent', async () => {
  let state = { settings: { ...HELPER_DEFAULTS, mode: 'local' }, connection: null, online: null, spent: { today: 0.0123, running: [] }, reportsCost: true, recent: [{ at: '2026-12-17T10:00:00Z', model: 'deepseek/deepseek-v3.2', tokensIn: 2000, tokensOut: 100, cost: 0.004, how: 'reported' }], connections: [{ id: 'or-1', name: 'OpenRouter', models: [{ id: 'deepseek/deepseek-v3.2', name: 'DeepSeek V3.2' }] }] };
  const sent = [];
  const api = { get: async () => state, post: async () => state, patch: async (_, b) => { sent.push(b); state = { ...state, settings: { ...state.settings, ...b }, connection: b.connectionId ? { id: 'or-1', name: 'OpenRouter' } : state.connection }; return state; } };
  const lines = [], p = new Proxy({}, { get: () => s => String(s) });
  const run = argv => helpersCommand(argv, { api, p, print: l => lines.push(l) });
  await run(['online', 'openrouter', 'deepseek']);
  assert.deepEqual(sent.at(-1), { mode: 'online', connectionId: 'or-1', modelId: 'deepseek/deepseek-v3.2' });
  assert.match(lines.join('\n'), /online on deepseek\/deepseek-v3.2 \(OpenRouter\)/);
  await run(['limit', '0.5', '3']);
  assert.deepEqual(sent.at(-1), { perJob: 0.5, perDay: 3 });
  await run(['price', '0.27', '1.1']);
  assert.deepEqual(sent.at(-1), { priceIn: 0.27, priceOut: 1.1 });
  await run(['spent']);
  assert.match(lines.join('\n'), /Spent today: \$0\.01 of \$3\.00/);
  await run(['off']);
  assert.deepEqual(sent.at(-1), { mode: 'off' });
  await assert.rejects(run(['limit', 'lots']), /kairos helpers limit/);
});
