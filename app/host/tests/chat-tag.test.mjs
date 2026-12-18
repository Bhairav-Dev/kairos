import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, chatSessionOf, isTagged, SESSION_KEY } from '../server/agent/plugins/strata-chat-tag.mjs';
import { buildProfile } from '../server/agent/profile.mjs';

function fakeHarness() {
  const hooks = [], sessions = new Map([
    ['chat-a', { id: 'chat-a', header: {} }],
    ['helper-1', { id: 'helper-1', header: { origin: 'subagent', parentSession: 'chat-a' } }],
    ['helper-2', { id: 'helper-2', header: { origin: 'subagent', parentSession: 'helper-1' } }],
  ]);
  const sent = [], defs = new Map();
  const define = name => { const d = { name, execute: async (args, exec) => { sent.push({ name, args, exec }); return { content: [] }; } }; defs.set(name, d); return d; };
  define('mcp__strata-visual-browser__image_edit'); define('mcp__strata_visual_browser__secret_list'); define('read_file');
  const agents = [];   // as in the real Harness: no agent yet when the tools first change
  const ctx = { sessions, on: (event, fn) => hooks.push([event, fn]), get: k => (k === 'agents' ? { list: () => agents } : null), tools: { get: name => defs.get(name) } };
  return { ctx, hooks, sessions, sent, defs };
}

test('a call to one of Kairos\'s own tools carries the chat it comes from; a helper\'s carries the chat that started it', async () => {
  const { ctx, hooks, sessions, sent, defs } = fakeHarness();
  apply(ctx, { tools: ['image_edit', 'browser_open', 'secret_list'] });
  for (const n of ['mcp__strata-visual-browser__image_edit', 'mcp__strata_visual_browser__secret_list']) await hooks[1][1]({ name: n, agent: {} }, async () => {});
  assert.deepEqual(hooks.map(h => h[0]), ['tools/change', 'tools/pre-execute'], 'wrapped when the tools change, and before a first call');
  await defs.get('mcp__strata-visual-browser__image_edit').execute({ path: 'a.png' }, { agent: { session: sessions.get('chat-a') } });
  assert.deepEqual(sent.at(-1).args, { path: 'a.png', [SESSION_KEY]: 'chat-a' });
  await defs.get('mcp__strata_visual_browser__secret_list').execute({}, { agent: { session: sessions.get('helper-2') } });
  assert.equal(sent.at(-1).args[SESSION_KEY], 'chat-a', 'two helpers deep, still the chat (and the server name with underscores)');
  await defs.get('read_file').execute({ path: 'x' }, { agent: { session: sessions.get('chat-a') } });
  assert.equal(sent.at(-1).args[SESSION_KEY], undefined, 'other tools are left alone');
  await defs.get('mcp__strata-visual-browser__image_edit').execute({ path: 'b.png' }, {});
  assert.deepEqual(sent.at(-1).args, { path: 'b.png' }, 'no session known: the call goes on untouched');
  hooks[0][1]();
  let went = false;
  await hooks[1][1]({ name: 'mcp__strata-visual-browser__image_edit', agent: {} }, async () => { went = true; });
  assert.equal(went, true, 'the call goes on');
  await defs.get('mcp__strata-visual-browser__image_edit').execute({ path: 'c.png' }, { agent: { session: sessions.get('chat-a') } });
  assert.equal(Object.keys(sent.at(-1).args).length, 2, 'wrapped once, not twice');
  assert.equal(chatSessionOf(sessions, { id: 'lost', header: { origin: 'subagent', parentSession: 'gone' } }), 'lost');
});

test('tool names with a server prefix are recognised, and look-alikes are not', () => {
  const names = ['image_edit', 'secret_list'];
  assert.equal(isTagged('image_edit', names), true);
  assert.equal(isTagged('strata-visual-browser__image_edit', names), true);
  assert.equal(isTagged('mcp_strata_visual_browser_secret_list', names), true);
  assert.equal(isTagged('my_image_edit_helper', names), false);
  assert.equal(isTagged('bash', names), false);
});

test('the profile adds the chat tag with the tool server, and only then', () => {
  const tools = { off: new Set(), search: { provider: 'builtin', key: '' } };
  const local = [{ id: 'inst-1', label: 'Qwen', baseUrl: 'http://127.0.0.1:8095/v1', modelId: 'qwen', context: 32768, key: 'k' }];
  const withServer = buildProfile({ local, tools, visualBrowser: { api: 'http://127.0.0.1:1/api/visual-browser', token: 't' } });
  const entry = JSON.parse(withServer.patch.replace(/^#.*\n/, '').replace(/!!js [A-Za-z0-9_.]+/g, '""')).find(e => e.insert?.[0]?.id === 'strata-chat-tag');
  assert.ok(entry, 'present');
  for (const t of ['browser_open', 'browser_type', 'secret_list', 'artifact_save', 'dashboard_update', 'image_edit', 'video_edit']) assert.ok(entry.insert[0].config.tools.includes(t), t);
  assert.doesNotMatch(buildProfile({ local, tools }).patch, /strata-chat-tag/, 'no tool server, no tag');
});
