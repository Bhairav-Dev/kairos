import test from 'node:test';
import assert from 'node:assert/strict';
import { nameFor, planFetches, setUpFound, setupArgs, whyNot } from '../server/library-setup.mjs';
import { createLibraryRoutes } from '../server/library-routes.mjs';

// Control's answers for a real file set (Qwen3.8-Flash-Next Q2_0 in two parts), as read on 2026-12-17; paths made generic.
const DIR = 'X:\\models\\gguf\\Flash-Next\\Q2_0';
const FIRST = `${DIR}\\Qwen3.8-Flash-Next-GSQ-RCO-Q2_0-00001-of-00002.gguf`;
const PREVIEW = {
  file_set_status: 'plausible', model_dir: DIR, setup_path: null, file_kind: 'gguf', issues: [], plain_issues: [], projectors: [],
  already_set_up: { config: null, data_dir: 'X:\\', pack: null, mtp: null, mmproj: null },
  candidate_selection: { family: 'qwen', model: 'Q2_0', custom: false, base_family: 'qwen', base_model: 'Q2_0', family_title: 'Qwen3.8-Flash-Next', suggested_label: 'Qwen3.8-Flash-Next GSQ-RCO', file_kind: 'gguf' },
};
const PLAN = {
  summary: 'Plan: install Qwen3.8-Flash-Next Q2_0 (66 GB download at most; part of it is already here).',
  plan: { title: 'Qwen3.8-Flash-Next Q2_0', family: 'qwen', model: 'Q2_0', context: 131072, download_gb: 66.4, partly_downloaded: true, files_complete: null, download_left_gb: null, ram: 'fits', data_folder: 'X:\\KairosData', disk_free_gb: 87.5, disk_needed_gb: 8, already_installed: false, takes: 'about 20-90 minutes, mostly the download; the PC stays usable' },
  drafting: { needed: true, drafter: 'dflash2', gb: 1.2 },
};
const FOUND = { id: 'abc', name: 'Qwen3.8-Flash-Next-GSQ-RCO-Q2_0', title: 'Qwen3.8-Flash-Next GSQ-RCO', kind: 'chat', engine: true, usedBy: null, problem: null, own: false, files: [{ path: FIRST }, { path: FIRST.replace('00001', '00002') }] };

test('the settings come from the engine\'s check, the way "Use local model files" makes them', () => {
  const r = setupArgs({ path: FIRST, preview: PREVIEW, recommendation: { context: 131072 }, visionReader: true, installed: [] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.args, { family: 'qwen', model: 'Q2_0', gguf_dir: DIR, context: 131072, vision: 'no', kv: 'int8', loadAfter: false });
  assert.equal(setupArgs({ path: FIRST, preview: PREVIEW, visionReader: true, installed: [{ visionPrepared: true }] }).args.vision, 'yes', 'a picture reader prepared already is used');
  // A custom build: its own file, and a name.
  const custom = setupArgs({ path: FIRST, preview: { ...PREVIEW, candidate_selection: { ...PREVIEW.candidate_selection, custom: true } } });
  assert.deepEqual([custom.custom, custom.label, custom.args.gguf_dir, custom.args.custom_label, custom.args.drafting], [true, 'Qwen3.8-Flash-Next GSQ-RCO', FIRST, 'Qwen3.8-Flash-Next GSQ-RCO', 'auto']);
  assert.equal(setupArgs({ path: FIRST, preview: { ...PREVIEW, candidate_selection: { ...PREVIEW.candidate_selection, custom: true } }, label: 'My Next' }).label, 'My Next');
  assert.equal(nameFor('', 'X:\\m\\Some-Model-Q4-00001-of-00003.gguf'), 'Some-Model-Q4');
  // Files already prepared in a Strata data folder: that folder is used again.
  assert.equal(setupArgs({ path: FIRST, preview: { ...PREVIEW, already_set_up: { data_dir: 'X:\\StrataData', pack: 'p' } } }).args.data_dir, 'X:\\StrataData');
});

test('files the engine cannot use, or that are set up already, are explained instead', () => {
  assert.match(setupArgs({ path: FIRST, preview: { ...PREVIEW, file_set_status: 'incomplete', issues: ['shard_missing'] } }).message, /files are missing/);
  assert.match(setupArgs({ path: FIRST, preview: { ...PREVIEW, file_set_status: 'unsupported', plain_issues: ['This is a Llama model.'] } }).message, /^This is a Llama model\.$/);
  const launch = setupArgs({ path: FIRST, preview: { ...PREVIEW, candidate_selection: { ...PREVIEW.candidate_selection, launch_only: true } } });
  assert.deepEqual([launch.ok, launch.launchOnly], [false, true]);
  assert.match(whyNot({ issues: ['unsupported_family'] }), /does not run this kind of model/);
});

test('what the setup fetches, read from the engine\'s plan', () => {
  assert.deepEqual(planFetches(PLAN), { modelGb: 66.4, atMost: true, drafterGb: 1.2, gb: 67.60000000000001, diskNeededGb: 8, diskFreeGb: 87.5, folder: 'X:\\KairosData', takes: PLAN.plan.takes, ram: 'fits', title: 'Qwen3.8-Flash-Next Q2_0' });
  const nothing = planFetches({ plan: { ...PLAN.plan, files_complete: true, download_left_gb: null }, drafting: { needed: false } });
  assert.deepEqual([nothing.gb, nothing.atMost], [0, false]);
  assert.equal(planFetches({ plan: { ...PLAN.plan, download_left_gb: 3.5 } }).modelGb, 3.5);
});

function fakeNative(plan = PLAN) {
  const calls = [];
  return { calls, localPreview: async p => { calls.push(['preview', p]); return PREVIEW; }, state: () => ({ catalog: { recommendation: { context: 131072 } }, visionReader: false, installed: { models: [] } }),
    plan: async a => { calls.push(['plan', a]); return plan; }, operation: (kind, a) => { calls.push([kind, a]); return { id: 'job-1', kind }; } };
}

test('one click: checked, planned, and started at once when nothing is fetched; asked first when something is', async () => {
  const native = fakeNative();
  const asked = await setUpFound(FOUND, {}, { native });
  assert.equal(asked.started, false);
  assert.equal(asked.confirm.gb > 67, true);
  assert.deepEqual(native.calls.map(c => c[0]), ['preview', 'plan'], 'nothing started before the yes');
  assert.equal(native.calls[0][1], FIRST, 'the first part of a split model is checked');
  const yes = await setUpFound(FOUND, { confirm: true }, { native });
  assert.deepEqual([yes.started, yes.job.id, native.calls.at(-1)[0]], [true, 'job-1', 'install']);
  const quiet = fakeNative({ plan: { ...PLAN.plan, files_complete: true }, drafting: { needed: false } });
  assert.equal((await setUpFound(FOUND, {}, { native: quiet })).started, true, 'nothing to fetch: one click is enough');
  await assert.rejects(setUpFound({ ...FOUND, usedBy: 'Qwen4' }, {}, { native }), /set up already/);
  await assert.rejects(setUpFound({ ...FOUND, engine: false, type: 'llama' }, {}, { native }), /does not run this type of model \(llama\)/);
  await assert.rejects(setUpFound({ ...FOUND, kind: 'reader' }, {}, { native }), /Only a chat model/);
  await assert.rejects(setUpFound(FOUND, {}, { native, busy: () => true }), /folder check/);
});

test('the route: POST /api/library/models/ID/setup finds the model and passes the name and the yes', async () => {
  const seen = [];
  const routes = createLibraryRoutes({ library: { view: async () => ({ items: [FOUND], leftovers: [] }) }, huggingFace: {}, downloads: {}, pick: async () => ({}), setup: async (found, o) => { seen.push([found.id, o]); return { started: true }; } });
  const r = await routes('POST', '/api/library/models/abc/setup', { name: 'Next', confirm: true }, new URLSearchParams());
  assert.deepEqual([r.status, r.body.started, seen[0]], [200, true, ['abc', { label: 'Next', confirm: true }]]);
  await assert.rejects(routes('POST', '/api/library/models/gone/setup', {}, new URLSearchParams()), /not in your folders/);
});
