/** What Kairos leaves out or does less often so that a small computer answers sooner. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { createDownloads, QUIET_MS } from '../server/downloads.mjs';
import { createAgentTools } from '../server/agent/tools-settings.mjs';
import { buildProfile, kairosAgentsHome } from '../server/agent/profile.mjs';
import { tmpdir } from 'node:os';
import { mkdtempSync } from 'node:fs';

const presetOf = options => JSON.parse(buildProfile({ local: [], connections: [], ...options }).patch.split('\n').slice(1).join('\n')).find(e => e.id === 'preset-standard').config.plugins;

test('a quiet downloads list is asked for once a minute, a moving one every time, and a change at once', async () => {
  let asked = 0, clock = 1000, list = { ok: true, items: [{ id: 'x', state: 'done' }], active: 0, worker: false };
  const control = { downloadsList: async () => { asked++; return list; }, downloadsAction: async () => { list = { ...list, active: 1, items: [{ id: 'x', state: 'running' }] }; } };
  const d = createDownloads({ control, now: () => clock });
  for (let i = 0; i < 5; i++) { await d.list(); clock += 8000; }
  assert.equal(asked, 1);
  clock += QUIET_MS; await d.list(); assert.equal(asked, 2);
  await d.resume('x'); await d.list(); await d.list(); assert.equal(asked, 4, 'a running download is read each time');
});

test('Kairos looks for personal skills in its own folder, not in the one all agents share', () => {
  assert.equal(kairosAgentsHome({ STRATA_HOME: 'K' }), join('K', 'agents'));
  assert.equal(kairosAgentsHome({ STRATA_HOME: 'K', KAIROS_SHARED_SKILLS: '1' }), null);
  const config = presetOf({ skillsDir: 'S', agentsHome: 'A' }).find(p => p.id === 'skill-filesystem').config;
  assert.deepEqual(config, { customSkillDirs: ['S'], agentsHome: 'A' });
});

test('helper assistants start off, can be switched on, and the choice is kept', () => {
  let saved;
  const tools = createAgentTools({ read: () => saved, write: v => { saved = v; }, dataDir: mkdtempSync(join(tmpdir(), 'kairos-light-')), defaultOff: ['helpers'] });
  const on = () => tools.view().groups.find(g => g.id === 'helpers').enabled;
  assert.equal(on(), false);
  assert.ok(!presetOf({ tools: tools.profileView() }).some(p => p.id === 'delegation'), 'and their tools are not sent');
  tools.update({ browser: { enabled: true } }); assert.equal(on(), false, 'saving something else does not switch them on');
  tools.update({ groups: { helpers: true } }); assert.equal(on(), true);
});
