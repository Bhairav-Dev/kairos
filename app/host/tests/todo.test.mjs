/** The to-do list: its order, one job at a time, waiting for a yes, the check at the end, and going on after a restart. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTodo, readVerdict, todoFile, validateJob, RESUME } from '../server/todo.mjs';
import { answersOf, createTodoRunner, readJobs } from '../server/todo-run.mjs';
import { createApi } from '../cli/api.mjs';

const settle = () => new Promise(r => setTimeout(r, 15));
/** A list whose turns end when the test says so. */
function list({ saved, verdicts = [], blocked = () => null, ...more } = {}) {
  const turns = [], checks = [], reports = []; let state = saved;
  const todo = createTodo({
    read: () => state, write: s => { state = structuredClone(s); }, blocked,
    turn: t => new Promise((yes, no) => { t.onChat(t.job.chatId ?? `chat-${t.job.id}`); turns.push({ ...t, end: (text = 'done it') => yes({ text }), fail: m => no(new Error(m)) }); t.signal.addEventListener('abort', () => no(new Error('stopped'))); }),
    check: async (job, report) => { checks.push({ id: job.id, report }); return verdicts.shift() ?? 'PASS: seen'; },
    finished: r => reports.push(r), ...more,
  });
  const of = id => todo.view().jobs.find(j => j.id === id);
  return { todo, turns, checks, reports, of, get state() { return state; } };
}

test('jobs run one at a time in the order given, and nothing starts before Start', async () => {
  const l = list();
  l.todo.add([{ prompt: 'one' }, { prompt: 'two' }, { prompt: 'three' }]);
  await settle(); assert.equal(l.turns.length, 0);
  l.todo.order(['3', '1']);
  l.todo.start(); await settle();
  assert.deepEqual(l.turns.map(t => t.message), ['three']);
  l.turns[0].end(); await settle();
  assert.deepEqual(l.turns.map(t => t.message), ['three', 'one']);
  l.turns[1].end(); await settle(); l.turns[2].end(); await settle();
  assert.deepEqual(l.todo.view().counts, { queued: 0, running: 0, waiting: 0, done: 3, attention: 0, stopped: 0 });
  assert.equal(l.reports.length, 1); assert.equal(l.reports[0].done, 3);
  assert.equal(l.todo.view().on, false, 'a job added tomorrow does not start by itself');
});

test('a finished job is checked, what is missing goes back to the worker, and after three tries the person is asked', async () => {
  const l = list({ verdicts: ['FAIL: the footer is missing', 'All good.\n**PASS**: footer seen'] });
  l.todo.add({ prompt: 'make a page', doneWhen: 'it has a footer' }); l.todo.start(); await settle();
  assert.match(l.turns[0].message, /make a page\n\nDone when: it has a footer/);
  l.turns[0].end('I made it'); await settle();
  assert.equal(l.checks[0].report, 'I made it');
  assert.match(l.turns[1].message, /the footer is missing/); assert.equal(l.of('1').status, 'running');
  l.turns[1].end(); await settle();
  assert.equal(l.of('1').status, 'done'); assert.deepEqual(l.of('1').checks.map(c => c.result), ['fail', 'pass']);

  const b = list({ verdicts: ['FAIL: a', 'FAIL: b', 'FAIL: c'] });
  b.todo.add([{ prompt: 'x' }, { prompt: 'y', check: false }]); b.todo.start(); await settle();
  for (let i = 0; i < 3; i++) { b.turns[i].end(); await settle(); }
  assert.equal(b.of('1').status, 'attention'); assert.match(b.of('1').error, /after 3 tries\. c/);
  assert.equal(b.turns[3].message, 'y', 'the list goes on'); b.turns[3].end(); await settle();
  assert.equal(b.checks.length, 3, 'a job without a check is not checked'); assert.equal(b.of('2').status, 'done');
});

test('a check without a verdict, or one that breaks, never counts as passed', async () => {
  assert.equal(readVerdict('Looks fine to me').result, 'unsure');
  assert.deepEqual(readVerdict('PASS is what I hoped\nFAIL: price is 9, not 19'), { result: 'fail', text: 'price is 9, not 19' });
  assert.equal(readVerdict('Verdict: UNSURE - cannot see the mail').result, 'unsure');
  const l = list({ check: async () => { throw new Error('engine away'); } });
  l.todo.add({ prompt: 'a' }); l.todo.start(); await settle(); l.turns[0].end(); await settle();
  assert.equal(l.of('1').checks[0].result, 'unsure'); assert.match(l.of('1').checks[0].text, /engine away/);
  assert.equal(l.reports[0].unsure, 1);
});

test('a job that needs a yes steps aside; its answer waits until the job running then is finished', async () => {
  const l = list();
  l.todo.add([{ prompt: 'first' }, { prompt: 'second' }, { prompt: 'third' }]); l.todo.start(); await settle();
  let said; void l.turns[0].onAsk({ kind: 'approval', id: 'c1', text: 'write a.txt' }).then(d => { said = d; }); await settle();
  assert.equal(l.of('1').status, 'waiting'); assert.equal(l.of('1').ask.text, 'write a.txt');
  assert.equal(l.turns[1].message, 'second');
  l.todo.answer('1', { yes: true }); await settle();
  assert.equal(said, undefined); assert.equal(l.of('1').held, true);
  l.turns[1].end(); await settle();
  assert.deepEqual(said, { yes: true }); assert.equal(l.of('1').status, 'running');
  assert.equal(l.turns.length, 2, 'the third job waits for the answered one');
  l.turns[0].end(); await settle(); assert.equal(l.turns[2].message, 'third');
  assert.throws(() => l.todo.answer('3', { yes: true }), /not waiting/);
  void l.turns[2].onAsk({ kind: 'approval', id: 'c2', text: 'x' }); await settle();
  l.turns[2].onSettled(); assert.equal(l.of('3').status, 'running', 'answered in the chat itself'); assert.equal(l.of('3').ask, null);
});

test('stopping, failing and trying again', async () => {
  const l = list();
  l.todo.add([{ prompt: 'a' }, { prompt: 'b' }, { prompt: 'c' }]); l.todo.start(); await settle();
  assert.throws(() => l.todo.remove('1'), /Stop this job/); assert.throws(() => l.todo.edit('1', { prompt: 'z' }), /Stop this job/);
  l.todo.stop('3'); l.todo.stop('1'); await settle();
  assert.equal(l.of('1').status, 'stopped'); assert.equal(l.of('3').status, 'stopped');
  l.turns[1].fail('the model went away'); await settle();
  assert.equal(l.of('2').status, 'attention'); assert.match(l.of('2').error, /went away/);
  l.todo.retry('2'); l.todo.start(); await settle();
  assert.equal(l.turns[2].message, RESUME); assert.equal(l.turns[2].job.chatId, 'chat-2', 'it goes on in its own chat');
  assert.equal(l.todo.clear().cleared, 2);
});

test('after a restart the open job goes on from its chat, and the list keeps its switch', async () => {
  const a = list(); a.todo.add([{ prompt: 'long' }, { prompt: 'next' }]); a.todo.start(); await settle();
  a.todo.close(); await settle();
  assert.equal(a.state.jobs[0].status, 'running', 'closing is not a stop');
  const b = list({ saved: a.state }); b.todo.tick(); await settle();
  assert.equal(b.turns[0].message, RESUME); assert.equal(b.turns[0].job.chatId, 'chat-1');
});

test('nothing starts without a model, or while the person is chatting; waiting jobs do not count', async () => {
  let why = 'no-model'; const seen = [];
  const l = list({ blocked: waiting => { seen.push(waiting); return why; } });
  l.todo.add([{ prompt: 'a' }, { prompt: 'b' }]); l.todo.start(); await settle();
  assert.equal(l.turns.length, 0); assert.equal(l.todo.view().blocked, 'no-model');
  why = null; l.todo.tick(); await settle(); assert.equal(l.turns.length, 1);
  void l.turns[0].onAsk({ kind: 'approval', id: 'c', text: 'x' }); await settle();
  assert.deepEqual(seen.at(-1), ['chat-1']); assert.equal(l.turns.length, 2);
});

test('a start time that comes later, and a limit on how long one job may take', async () => {
  let clock = 1_000_000; const l = list({ now: () => clock, jobTimeoutMs: 40 });
  l.todo.add({ prompt: 'a' }); assert.throws(() => l.todo.start({ at: new Date(5).toISOString() }), /still to come/);
  l.todo.start({ at: new Date(2_000_000).toISOString() }); l.todo.tick(); await settle(); assert.equal(l.turns.length, 0);
  clock = 2_000_001; l.todo.tick(); await settle(); assert.equal(l.turns.length, 1); assert.equal(l.todo.view().startAt, null);
  await new Promise(r => setTimeout(r, 60)); assert.equal(l.of('1').status, 'attention'); assert.match(l.of('1').error, /Stopped after/);
});

test('what a job may say, all or none of a list', () => {
  assert.throws(() => validateJob({ prompt: ' ' }), /Say what/); assert.throws(() => validateJob({ prompt: 'a', mode: 'yolo' }), /may do/);
  assert.equal(validateJob({ prompt: 'Fix the\nheader' }).title, 'Fix the header');
  const l = list(); assert.throws(() => l.todo.add([{ prompt: 'ok' }, { prompt: '' }])); assert.equal(l.todo.view().jobs.length, 0);
});

test('the file: a crash leaves the old list, a damaged one is kept aside', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kairos-todo-'));
  try {
    const file = join(dir, 'todo.json'), f = todoFile(file);
    assert.equal(f.read(), undefined); f.write({ jobs: [1] }); assert.deepEqual(f.read(), { jobs: [1] });
    writeFileSync(file, '{"jobs":['); assert.equal(f.read(), undefined); assert.equal(readFileSync(`${file}.damaged`, 'utf8'), '{"jobs":['); assert.ok(!existsSync(file));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a list out of a model\'s words, and the person\'s words as an answer', () => {
  assert.deepEqual(readJobs('Sure:\n```json\n[{"title":"A","prompt":"do a","doneWhen":"a is there"},{"prompt":""}]\n```'), [{ title: 'A', prompt: 'do a', doneWhen: 'a is there' }]);
  assert.deepEqual(readJobs('1. Buy the domain\n2. **Set** up mail\nBye'), [{ prompt: 'Buy the domain' }, { prompt: 'Set up mail' }]);
  const q = [{ id: 'q1', options: ['Red', 'Blue'] }, { id: 'q2', options: [] }];
  assert.deepEqual(answersOf(q, '2\nall of them'), [{ id: 'q1', selected: ['Blue'] }, { id: 'q2', selected: [], custom: 'all of them' }]);
});

test('a job is a chat: the question is saved first, a yes goes through, and the check leaves no chat behind', async () => {
  const calls = [], chats = new Map(); let approve;
  const approved = new Promise(r => { approve = r; });
  const server = createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c; body = body ? JSON.parse(body) : null; calls.push([req.method, req.url, body]);
    if (req.url === '/api/chat/stream') {
      const send = f => res.write(`${JSON.stringify(f)}\n`); res.writeHead(200);
      if (body.mode === 'plan') { send({ type: 'delta', text: body.history.length ? 'PASS: a.txt is there' : 'I looked and a.txt is there.' }); return res.end(); }
      send({ type: 'agent-tool', tool: { id: 't1', name: 'write', verb: 'Write', target: 'a.txt', state: 'proposed', preview: '+hi' } });
      await approved; send({ type: 'agent-tool', tool: { id: 't1', state: 'done' } }); send({ type: 'delta', text: 'Wrote it.' }); return res.end();
    }
    if (req.url === '/api/chat/approval') approve();
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.method === 'PUT') { chats.set(req.url, body); return res.end('{"rev":1}'); }
    if (req.method === 'DELETE') chats.delete(req.url);
    res.end('{}');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const runner = createTodoRunner({ workspace: 'C:\\w', api: createApi({ base: `http://127.0.0.1:${server.address().port}` }) });
    let state; const todo = createTodo({ read: () => state, write: s => { state = s; }, blocked: () => null, turn: runner.turn, check: runner.check });
    todo.add({ prompt: 'write a.txt', folder: 'C:\\p' }); todo.start();
    for (let i = 0; i < 200 && todo.view().jobs[0].status !== 'waiting'; i++) await settle();
    const waiting = todo.view().jobs[0]; assert.equal(waiting.ask.text, 'Write a.txt'); assert.equal(calls.filter(c => c[1] === '/api/chat/stream').length, 1); assert.equal(waiting.ask.preview, '+hi');
    assert.equal([...chats.values()][0].messages[0].content, 'write a.txt');
    todo.answer('1', { yes: true });
    for (let i = 0; i < 200 && todo.view().jobs[0].status !== 'done'; i++) await settle();
    assert.equal(todo.view().jobs[0].status, 'done'); assert.equal(todo.view().jobs[0].checks[0].result, 'pass');
    assert.deepEqual(calls.find(c => c[1] === '/api/chat/approval')[2], { sessionId: todo.view().jobs[0].chatId, toolId: 't1', decision: 'approve' });
    assert.equal(chats.size, 1); assert.equal([...chats.values()][0].messages[1].content, 'Wrote it.');
    assert.deepEqual(calls.filter(c => c[1] === '/api/chat/folder').map(c => c[2].path), ['C:\\p', 'C:\\p']);
    assert.equal(calls.filter(c => c[0] === 'DELETE').length, 1);
  } finally { server.closeAllConnections(); server.close(); }
});
