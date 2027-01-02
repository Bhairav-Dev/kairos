// Kairos: Auto thinking - steps after tool results that worked think at most AUTO_ROUTINE_BUDGET tokens, the first step of a turn and
// a step after a failure keep the chat's own budget (server/agent/llm-shape.mjs), the `~a` routes that carry it (profile.mjs,
// agent-bridge.mjs agentProvider), the terminal's --auto-think and /auto (cli/kairos.mjs), and the chat's Effort menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { resolve } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { AUTO_ROUTINE_BUDGET, autoThinkBudget, createLlmProxy } from '../server/agent/llm-shape.mjs';
import { buildProfile } from '../server/agent/profile.mjs';
import { agentProvider } from '../server/agent/agent-bridge.mjs';
import { parseArgs, createSession } from '../cli/kairos.mjs';

const user = text => ({ role: 'user', content: text });
const call = (id, name) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: '{}' } }] });
const result = (id, content) => ({ role: 'tool', tool_call_id: id, content });

test('the first step of a turn thinks with the chat budget; a step after results that worked thinks little', () => {
  assert.equal(autoThinkBudget({ messages: [user('fix the test')] }, 0), 0, 'no limit stays no limit on the first step');
  assert.equal(autoThinkBudget({ messages: [user('fix the test')] }, 8192), 8192);
  const read = { messages: [user('fix the test'), call('a', 'read'), result('a', 'export function add(a, b) {\n  return a + b;\n}')] };
  assert.equal(autoThinkBudget(read, 0), AUTO_ROUTINE_BUDGET);
  assert.equal(autoThinkBudget(read, 8192), AUTO_ROUTINE_BUDGET);
  assert.equal(autoThinkBudget(read, 512), 512, 'never more than the chat allows');
  // several results of one round, as content parts
  const parts = { messages: [user('x'), call('a', 'ls'), call('b', 'grep'), result('a', [{ type: 'text', text: 'src\ntests' }]), result('b', [{ type: 'text', text: 'src/a.ts:3: add' }])] };
  assert.equal(autoThinkBudget(parts, 0), AUTO_ROUTINE_BUDGET);
  // a new message from the person after tool use: a new turn
  assert.equal(autoThinkBudget({ messages: [...read.messages, { role: 'assistant', content: 'done' }, user('now the other one')] }, 0), 0);
});

test('a step after anything that looks like a failure keeps the full budget', () => {
  for (const text of ['Error: ENOENT: no such file or directory', 'npm test\n1 failing', 'Traceback (most recent call last):', 'Command exited with code 2',
    'exit code: 1', 'Permission denied', 'fatal: not a git repository', 'TypeError: cannot read properties of undefined', 'Timed out after 120 s']) {
    assert.equal(autoThinkBudget({ messages: [user('x'), call('a', 'bash'), result('a', text)] }, 0), 0, text);
  }
  // one failed result among several in the round is enough
  const mixed = { messages: [user('x'), call('a', 'read'), call('b', 'bash'), result('a', 'ok'), result('b', 'Build failed')] };
  assert.equal(autoThinkBudget(mixed, 8192), 8192);
  assert.equal(autoThinkBudget({}, 0), 0);
  assert.equal(autoThinkBudget({ messages: [] }, 2048), 2048);
});

test('the forwarder lowers only the Auto routes, and only after routine results', async (t) => {
  const seen = [];
  const upstream = http.createServer((req, res) => {
    let raw = ''; req.on('data', c => { raw += c; }); req.on('end', () => {
      seen.push({ headers: req.headers, body: JSON.parse(raw) });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}');
    });
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const proxy = createLlmProxy({ targetOf: () => `http://127.0.0.1:${upstream.address().port}/v1`, samplingNow: () => null });
  const front = http.createServer((req, res) => { const m = /^\/api\/internal\/agent-llm\/([^/]+)(\/.*)$/.exec(req.url); proxy(req, res, m[1], m[2]); });
  await new Promise(r => front.listen(0, '127.0.0.1', r));
  t.after(() => { front.close(); upstream.close(); });
  const send = (key, headers, messages) => new Promise((done, fail) => {
    const r = http.request({ host: '127.0.0.1', port: front.address().port, path: `/api/internal/agent-llm/${key}/v1/chat/completions`, method: 'POST', headers: { 'content-type': 'application/json', ...headers } }, res => { res.resume(); res.on('end', done); });
    r.on('error', fail); r.end(JSON.stringify({ model: 'm', messages }));
  });
  const routine = [user('x'), call('a', 'read'), result('a', 'all good')];
  await send('strata-local~a0', { 'x-strata-auto-think': '1' }, [user('x')]);
  await send('strata-local~a0', { 'x-strata-auto-think': '1' }, routine);
  await send('strata-local~a8192', { 'x-strata-auto-think': '1', 'x-strata-budget': '8192' }, [user('x'), call('a', 'bash'), result('a', 'Error: failed')]);
  await send('strata-local~s0', {}, routine);
  assert.equal(seen[0].body.reasoning_budget_tokens, undefined, 'the first step: no limit');
  assert.equal(seen[1].body.reasoning_budget_tokens, AUTO_ROUTINE_BUDGET, 'after a routine result');
  assert.equal(seen[2].body.reasoning_budget_tokens, 8192, 'after a failure: the chat budget');
  assert.equal(seen[3].body.reasoning_budget_tokens, undefined, 'without Auto thinking nothing changes');
  assert.ok(seen.every(s => !s.headers['x-strata-auto-think']), 'the switch header is not passed on to the engine');
});

test('the profile has an Auto copy of each budget route, and a chat with Auto thinking takes it', () => {
  const profile = buildProfile({ local: [{ id: 'a', modelId: 'm', baseUrl: 'http://127.0.0.1:9001', context: 65536 }], connections: [], proxyBase: 'http://127.0.0.1:8791/api/internal/agent-llm' });
  const local = profile.routes.find(r => r.kind === 'local');
  assert.equal(local.shaped.a0, 'strata-local~a0');
  assert.equal(local.shaped.a2048, 'strata-local~a2048');
  assert.match(profile.patch, /strata-local~a0\/v1/);
  assert.equal(profile.shapeTargets['strata-local~a0'], 'http://127.0.0.1:9001');
  assert.equal(agentProvider(local, { budget: 0, autoThink: true }), 'strata-local~a0');
  assert.equal(agentProvider(local, { budget: 8192, autoThink: true }), 'strata-local~a8192');
  assert.equal(agentProvider(local, { budget: 8192 }), 'strata-local~s8192');
  // a route that cannot be shaped (a cloud model) keeps its own address
  assert.equal(agentProvider({ route: 'cloud' }, { budget: 0, autoThink: true }), 'cloud');
});

test('kairos --auto-think and /auto send the switch with each message', async () => {
  assert.equal(parseArgs(['--auto-think', 'fix it']).autoThink, true);
  assert.equal(parseArgs(['--no-auto-think']).autoThink, false);
  assert.equal(parseArgs(['fix it']).autoThink, null);
  const sent = [];
  const api = { stream: async (body, onFrame) => { sent.push(body); await onFrame({ type: 'done', durationMs: 10 }); }, post: async () => ({}), put: async () => ({}), get: async () => ({}) };
  const session = createSession({ api, io: { write: () => {}, status: () => {} }, p: new Proxy({}, { get: () => s => s }), chat: { id: 's_t', messages: [], preferences: {} }, autoThink: true });
  await session.turn('hello');
  assert.equal(sent[0].autoThink, true);
  session.autoThink = false;
  await session.turn('again');
  assert.equal(sent[1].autoThink, false);
});

// the Effort menu, rendered
const root = resolve(import.meta.dirname, '..');
const bundle = await build({
  stdin: { contents: "import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { EffortMenu, effortLabel } from './src/components/EffortMenu.tsx'; export const html = p => renderToStaticMarkup(React.createElement(EffortMenu, p)); export { effortLabel };", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime'],
});
const dir = mkdtempSync(resolve(root, 'node_modules', '.effort-menu-'));
const file = resolve(dir, 'bundle.mjs');
writeFileSync(file, bundle.outputFiles[0].text);
const { html, effortLabel } = await import(`file://${file.replaceAll('\\', '/')}`);
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('the Effort menu: what effort means, the levels with the model default Recommended, the limit, and the Auto thinking switch', () => {
  const props = { levels: ['Off', 'Low', 'High', 'X-High'], effort: 'High', recommended: 'High', budget: 0, autoThink: true, onEffort() {}, onBudget() {}, onAutoThink() {} };
  const out = html(props);
  assert.match(out, /More effort means more thorough answers/);
  assert.match(out, /High<\/span><span class="effort-menu__badge">Recommended/);
  assert.match(out, /X-High<\/span><span class="effort-menu__badge effort-menu__badge--slow">Slowest/);
  assert.match(out, /Thinking limit/);
  assert.match(out, /Auto thinking/);
  assert.match(out, /role="switch" aria-checked="true"/);
  // thinking Off: the switch cannot be on and says why
  const off = html({ ...props, effort: 'Off' });
  assert.match(off, /role="switch" aria-checked="false"[^>]*disabled/);
  assert.match(off, /Turn thinking on to use it/);
  // a model online: no thinking limit
  assert.doesNotMatch(html({ ...props, budgets: false }), /Thinking limit/);
  assert.equal(effortLabel('High', true), 'High · Auto');
  assert.equal(effortLabel('High', false), 'High');
  assert.equal(effortLabel('Off', true), 'Off');
});

// a real agent turn through the bridge (as tests/agent-shape.test.mjs runs one): the read tool's result is routine
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startScriptedWorker } from './helpers/scripted-worker.mjs';
import { createAgentBridge } from '../server/agent/agent-bridge.mjs';
import { resolveHarness } from '../server/agent/harness-runtime.mjs';
const HARNESS = process.env.STRATA_HARNESS_DIR;
const noHarness = !HARNESS || !resolveHarness({ env: process.env }).ok ? 'STRATA_HARNESS_DIR is not set to a built Harness' : false;

test('a turn with Auto thinking: the first request thinks fully, the one after a routine read is capped', { skip: noHarness }, async (t) => {
  const worker = await startScriptedWorker({});
  const work = mkdtempSync(join(tmpdir(), 'kairos-auto-'));
  const ws = join(work, 'ws'); mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, 'notes.txt'), 'the lamp is in the shed\n');
  let bridge;
  const proxy = createLlmProxy({ targetOf: key => bridge.llmTarget(key), samplingNow: () => null });
  const front = http.createServer((req, res) => { const m = /^\/api\/internal\/agent-llm\/([^/]+)(\/.*)$/.exec(req.url); proxy(req, res, m[1], m[2]); });
  await new Promise(r => front.listen(0, '127.0.0.1', r));
  bridge = createAgentBridge({ dataDir: work, localInstances: () => [{ id: 'i', label: 'S', baseUrl: worker.url, modelId: 'scripted-model', context: 65536, slots: 2 }], connections: () => [], env: process.env, startTimeoutMs: 90_000,
    proxyBase: `http://127.0.0.1:${front.address().port}/api/internal/agent-llm`, expertSampling: () => null });
  t.after(async () => { await bridge.close(); await worker.close(); front.close(); try { rmSync(work, { recursive: true, force: true, maxRetries: 3 }); } catch { /* best effort */ } });
  await bridge.runTurn({ chatId: 'auto1', message: 'SCRIPT:read notes.txt', workspacePath: ws, mode: 'bypass', thinking: 'High', autoThink: true, onFrame: () => {} });
  const reqs = worker.requests.filter(r => r.directive === 'read').map(r => r.params);
  assert.ok(reqs.length >= 2, `two requests: ${reqs.length}`);
  assert.equal(reqs[0].reasoning_budget_tokens, undefined, 'the first step: no limit');
  assert.equal(reqs.at(-1).reasoning_budget_tokens, AUTO_ROUTINE_BUDGET, 'after the read: capped');
  assert.equal(reqs.at(-1).chat_template_kwargs.reasoning_effort, 'high', 'the level is unchanged');
});
