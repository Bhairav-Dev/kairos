/** The `kairos` terminal agent: one turn against a stand-in server, and how text is made safe and shown. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ENGINE_COMMANDS, createSession, parseArgs } from '../cli/kairos.mjs';
import { applyFrame, createApi, historyOf, loadedModelAddress, newChat, openChat } from '../cli/api.mjs';
import { clean, markdownWriter, palette, toolLine } from '../cli/render.mjs';

const plain = palette(false);

/** Serves scripted frames. A frame may be a function: it is run when its turn comes and waits for what it returns. */
async function host(frames) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    calls.push({ method: req.method, path: req.url, body: body ? JSON.parse(body) : null, client: req.headers['x-strata-client'], rev: req.headers['x-strata-base-rev'] });
    if (req.url === '/api/chat/stream') {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      for (const f of frames) { const frame = typeof f === 'function' ? await f(calls) : f; if (frame) res.write(`${JSON.stringify(frame)}\n`); }
      return res.end();
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(req.method === 'PUT' ? { rev: calls.filter(c => c.method === 'PUT').length } : { ok: true }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { calls, api: createApi({ base: `http://127.0.0.1:${server.address().port}` }), close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }) };
}
const screen = (...answers) => { let text = ''; const asked = []; return { io: { write: t => { text += t; }, status() {}, ask: async q => { asked.push(q); return answers.shift() ?? ''; } }, asked, get text() { return text; } }; };
const waitFor = async (calls, path) => { for (let i = 0; i < 200; i++) { const c = calls.find(x => x.path === path); if (c) return c; await new Promise(r => setTimeout(r, 10)); } throw new Error(`no ${path}`); };
const write = state => ({ type: 'agent-tool', tool: { id: 't1', name: 'write', verb: 'Write a file', target: 'a.txt', preview: '+ hello', state } });
const chat = () => newChat({ folder: 'C:\\work', preferences: {} });

test('a turn streams the answer, asks before a change, and saves the chat for the window', async () => {
  const h = await host([{ type: 'start', model: 'qwen', contextMax: 1000 }, { type: 'reasoning', text: 'hm' }, write('proposed'),
    async calls => { await waitFor(calls, '/api/chat/approval'); return write('done'); },
    { type: 'delta', text: 'I wrote **a.txt**.\nDone' }, { type: 'done', durationMs: 2000, tokensIn: 10, tokensOut: 5, tps: 30 }]);
  const s = screen('y');
  const session = createSession({ api: h.api, io: s.io, p: plain, chat: chat() });
  const reply = await session.turn('write a.txt');
  await h.close();
  assert.equal(reply.content, 'I wrote **a.txt**.\nDone');
  assert.deepEqual(h.calls.find(c => c.path === '/api/chat/approval').body, { sessionId: session.chat.id, toolId: 't1', decision: 'approve' });
  assert.match(s.text, /Kairos wants to: Write a file a\.txt/);
  assert.match(s.text, /✓ Write a file a\.txt/);
  assert.match(s.text, /I wrote a\.txt\.\nDone\n/);
  const saves = h.calls.filter(c => c.method === 'PUT');
  assert.equal(saves.length, 2);
  assert.equal(saves[1].rev, '1');
  assert.deepEqual(saves[1].body.messages.map(m => m.role), ['user', 'assistant']);
  assert.equal(saves[1].body.title, 'write a.txt');
  assert.ok(h.calls.every(c => c.client === 'Kairos terminal'));
});

test('anything but a yes is a no, and a one-shot run never allows a change', async () => {
  for (const [answer, interactive] of [['', true], ['sure', true], ['y', false]]) {
    const h = await host([write('proposed'), async calls => { await waitFor(calls, '/api/chat/approval'); return write('denied'); }, { type: 'done' }]);
    const s = screen(answer);
    await createSession({ api: h.api, io: s.io, p: plain, chat: chat(), interactive }).turn('x');
    await h.close();
    assert.equal(h.calls.find(c => c.path === '/api/chat/approval').body.decision, 'deny', `${answer}/${interactive}`);
  }
});

test('a question takes a number or own words', async () => {
  const questions = [{ id: 'q1', question: 'Which?', options: [{ label: 'Red' }, { label: 'Blue' }] }, { id: 'q2', question: 'Name?', options: [{ label: 'A' }] }];
  const h = await host([{ type: 'agent-question', callId: 'c1', questions }, async calls => { await waitFor(calls, '/api/chat/answer'); return { type: 'done' }; }]);
  const s = screen('2', 'something else');
  await createSession({ api: h.api, io: s.io, p: plain, chat: chat() }).turn('x');
  await h.close();
  assert.deepEqual(h.calls.find(c => c.path === '/api/chat/answer').body.answers, [{ id: 'q1', selected: ['Blue'] }, { id: 'q2', selected: [], custom: 'something else' }]);
});

test('an error is shown and kept, and a tool cut off is not left as running', async () => {
  const h = await host([write('running'), { type: 'error', message: 'The model stopped.' }]);
  const s = screen();
  const reply = await createSession({ api: h.api, io: s.io, p: plain, chat: chat() }).turn('x');
  await h.close();
  assert.equal(reply.error, 'The model stopped.');
  assert.equal(reply.tools[0].state, 'error');
  assert.match(s.text, /The model stopped\./);
});

test('a saved chat is opened from its envelope and saved on top of the right version', async () => {
  const saved = { ...chat(), messages: [{ id: 'm1', role: 'user', content: 'before' }] };
  const h = await host([{ type: 'delta', text: 'again' }, { type: 'done' }]);
  const open = await openChat({ get: async path => { assert.equal(path, `/api/chats/${saved.id}`); return { v: 1, rev: 7, savedAt: 'x', session: saved }; } }, saved.id);
  await createSession({ api: h.api, io: screen().io, p: plain, chat: open }).turn('more');
  await h.close();
  assert.equal(h.calls.find(c => c.method === 'PUT').rev, '7');
  assert.deepEqual(h.calls.find(c => c.path === '/api/chat/stream').body.history, [{ role: 'user', content: 'before' }]);
  await assert.rejects(openChat({ get: async () => ({}) }, 'x'), /could not be read/);
});

test('the next turn tells the model what was said', () => {
  const c = chat();
  c.messages.push({ role: 'user', content: 'a' }, { role: 'assistant', content: 'b', reasoning: 'private' }, { role: 'assistant', content: '' });
  assert.deepEqual(historyOf(c), [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);
  const reply = { content: '' };
  applyFrame(reply, c, { type: 'context', contextTokens: 5, contextMax: 10 });
  assert.equal(reply.contextUsed, 5);
});

test('text from a model cannot drive the terminal', () => {
  assert.equal(clean('a\x1b[2Jb\x1b]0;title\x07c\x1b[31md\r\x08e\tf\ng'), 'abcde\tf\ng');
  assert.doesNotMatch(toolLine({ state: 'done', name: 'x', target: 'a\x1b[1Ab\nc' }, plain), /\x1b|\n/);
});

test('Markdown is drawn a whole line at a time', () => {
  let out = ''; const w = markdownWriter(t => { out += t; }, plain);
  w.push('# Ti'); assert.equal(out, '');
  w.push('tle\n- one\n```js\nlet a = "**x**"\n```\nend'); w.end();
  assert.equal(out, 'Title\n• one\n  ╭─ js\n  │ let a = "**x**"\n  ╰─\nend\n');
});

test('options', () => {
  assert.deepEqual(parseArgs(['--mode', 'read', 'fix', 'it']).task, ['fix', 'it']);
  assert.equal(parseArgs(['--mode', 'auto']).mode, 'bypass');
  assert.throws(() => parseArgs(['--mode', 'yolo']), /one of/);
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
  assert.deepEqual(parseArgs(['--', '--nope']).task, ['--nope']);
  assert.ok(!ENGINE_COMMANDS.includes('code') && !ENGINE_COMMANDS.includes('update') && !ENGINE_COMMANDS.includes('install'));
});

test('status, monitor and logs look at the model the app loaded', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kairos-cli-'));
  try {
    mkdirSync(join(home, 'data', 'native-instances'), { recursive: true });
    writeFileSync(join(home, 'data', 'native-instances', 'abc-1.json'), JSON.stringify({ api_key: 'k1' }));
    const app = (...instances) => ({ get: async () => ({ instances }) });
    const env = { STRATA_HOME: home };
    assert.deepEqual(await loadedModelAddress(app({ id: 'x', status: 'loading', port: 1 }, { id: 'abc-1', status: 'ready', port: 18501 }), env), { STRATA_URL: 'http://127.0.0.1:18501', STRATA_API_KEY: 'k1' });
    assert.deepEqual(await loadedModelAddress(app({ id: 'gone', status: 'ready', port: 18500 }), env), { STRATA_URL: 'http://127.0.0.1:18500' });
    assert.equal(await loadedModelAddress(app(), env), null, 'nothing loaded: the tools keep their own address');
    assert.equal(await loadedModelAddress(app({ id: '../../x', status: 'ready', port: 18500 }), env), null);
    assert.equal(await loadedModelAddress({ get: async () => { throw new Error('offline'); } }, env), null);
    assert.equal(await loadedModelAddress(app({ id: 'abc-1', status: 'ready', port: 18500 }), { ...env, STRATA_URL: 'http://127.0.0.1:9' }), null, 'a server that was named is kept');
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test('the engine tools say Kairos, not in JSON, paths or the names of Strata\'s parts', { skip: spawnSync('python', ['--version']).status !== 0 }, () => {
  const run = text => spawnSync('python', ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import engine_tools as e; sys.stdout.write(e.rebrand(sys.argv[2])); sys.stdout.write("|" + str(e.machine_output(["models", "--output", "json"])))', resolve(import.meta.dirname, '../cli'), text], { encoding: 'utf8' }).stdout;
  assert.equal(run('Strata: run `strata models list`; the Strata engine; C:\\x\\Strata\\y; strata-q.json; strata.exe'), 'Kairos: run `kairos models list`; the Strata engine; C:\\x\\Strata\\y; strata-q.json; strata.exe|True');
  assert.equal(run('strata: cannot reach it').split('|')[0], 'kairos: cannot reach it');
});
