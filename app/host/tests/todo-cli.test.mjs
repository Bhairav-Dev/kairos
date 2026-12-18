/** `kairos todo`: what is typed, the list as text for the editor, and what it asks of the app. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { atTime, drawList, listAsText, parseTodo, readListText, todoCommand } from '../cli/todo.mjs';
import { createTodo } from '../server/todo.mjs';
import { palette } from '../cli/render.mjs';

const p = palette(false);
/** The app's routes over a real list whose turns wait for the test. */
function app(more = {}) {
  const turns = []; let state;
  const todo = createTodo({ read: () => state, write: s => { state = s; }, blocked: () => null, check: async () => 'PASS: seen', turn: t => new Promise(end => { t.onChat(`chat-${t.job.id}`); turns.push({ ...t, end }); }) });
  const api = {
    get: async () => todo.view(),
    patch: async (path, b) => ({ job: todo.edit(path.split('/')[3], b) }),
    remove: async path => todo.remove(path.split('/')[3]),
    async post(path, b = {}) {
      const [, , , id, action] = path.split('/');
      if (!id) return { added: todo.add(b.jobs) };
      if (id === 'split') return { jobs: [{ title: 'One', prompt: 'do one', doneWhen: 'one is there' }, { prompt: 'do two' }] };
      if (id === 'order') todo.order(b.ids); else if (id === 'start') todo.start({ at: b.at }); else if (['pause', 'clear'].includes(id)) todo[id]();
      else if (action === 'answer') todo.answer(id, b); else todo[action](id);
      return todo.view();
    },
  };
  const printed = [], opened = [];
  const run = (line, over = {}) => todoCommand(line, { api, p, folder: 'C:\\here', edit: () => null, ensureModel: async () => true, ask: async () => 'y', piped: async () => '', openChat: async id => { opened.push(id); return 0; }, print: t => printed.push(t), interactive: true, ...more, ...over });
  return { todo, turns, printed, opened, run, jobs: () => todo.view().jobs };
}
const settle = () => new Promise(r => setTimeout(r, 15));

test('what is typed', () => {
  const t = parseTodo(['add', 'fix', 'it', '--mode', 'auto', '--done-when', 'tests pass', '--no-check', '--dir', 'D:\\x']);
  assert.deepEqual([t.verb, t.words, t.job, t.dir], ['add', ['fix', 'it'], { mode: 'bypass', doneWhen: 'tests pass', check: false }, 'D:\\x']);
  assert.equal(parseTodo([]).verb, 'list'); assert.throws(() => parseTodo(['add', '--mode', 'yolo']), /one of/); assert.throws(() => parseTodo(['add', '--nope']), /Unknown/);
  const now = new Date(2026, 11, 17, 22, 0);
  assert.equal(new Date(atTime('23:00', now)).getDate(), 17); assert.equal(new Date(atTime('07:30', now)).getDate(), 18); assert.throws(() => atTime('25:00', now));
});

test('add from words and from a pipe, in the folder of the terminal', async () => {
  const a = app(); await a.run(['add', 'fix the header']); await a.run(['add', '--mode', 'auto'], { piped: async () => '- one\n2. two\n\n' });
  assert.deepEqual(a.jobs().map(j => [j.prompt, j.mode, j.folder]), [['fix the header', 'manual', 'C:\\here'], ['one', 'bypass', 'C:\\here'], ['two', 'bypass', 'C:\\here']]);
});

test('the editor: moving, deleting and adding lines changes the list', async () => {
  const a = app(); for (const t of ['a job', 'b job', 'c job']) await a.run(['add', t]);
  assert.match(listAsText(a.jobs()), /^\[1\] a job\n\[2\] b job\n\[3\] c job\n/);
  await a.run(['edit'], { edit: () => '[3] c job\nbrand new\n[1] a job\n# a note' });
  assert.deepEqual(a.jobs().map(j => j.prompt), ['c job', 'brand new', 'a job']);
  await a.run(['edit'], { edit: () => null }); assert.equal(a.jobs().length, 3, 'leaving the editor without saving changes nothing');
  await a.run(['edit', '1'], { edit: t => { assert.match(t, /^a job\n\n# done when/); return 'a longer\njob\n\n# done when (x):\nit works'; } });
  assert.deepEqual([a.jobs()[2].prompt, a.jobs()[2].doneWhen], ['a longer\njob', 'it works']);
  assert.deepEqual(readListText('[9] not one of these', [{ id: '1' }]), { rows: [{ prompt: '[9] not one of these' }], removed: ['1'] });
});

test('split shows the jobs and adds them only after a yes', async () => {
  const a = app(); await a.run(['split', 'launch', 'it'], { ask: async () => 'n' }); assert.equal(a.jobs().length, 0);
  await a.run(['split', 'launch it']); assert.deepEqual(a.jobs().map(j => [j.title, j.doneWhen]), [['One', 'one is there'], ['do two', '']]);
});

test('start, a job that waits, the answer, and opening its chat', async () => {
  const a = app(); await a.run(['add', 'first']); await a.run(['start']); await settle();
  void a.turns[0].onAsk({ kind: 'approval', id: 'c', text: 'Write \x1b[2Ja.txt' }); await settle();
  await a.run([]); assert.match(a.printed.at(-1), /1 waiting for you/); assert.match(a.printed.at(-1), /wants to: Write a\.txt\n.*kairos todo yes 1/); assert.doesNotMatch(a.printed.at(-1), /\x1b/);
  await a.run(['yes', '#1']); await settle(); assert.equal(a.jobs()[0].status, 'running');
  await a.run(['open', '1']); assert.deepEqual(a.opened, ['chat-1']);
  a.turns[0].end({ text: 'ok' }); await settle(); await a.run([]); assert.match(a.printed.at(-1), /1 of 1 done · finished\n +1 ✓ first.*\n +checked: seen/);
  await assert.rejects(a.run(['yes']), /Which job/); await assert.rejects(a.run(['dance']), /There is no/);
  assert.match(drawList({ jobs: [], counts: {} }, p), /empty/);
  assert.equal(await a.run(['start'], { ensureModel: async () => false }), 1);
});
