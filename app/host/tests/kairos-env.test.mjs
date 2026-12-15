/** Kairos keeps its own folders and never finds an installed Strata's Control or Harness. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyKairosDefaults, kairosDefaults } from '../server/kairos-env.mjs';
import { findControl } from '../server/control-runtime.mjs';
import { resolveHarness } from '../server/agent/harness-runtime.mjs';

const profile = () => {
  const home = mkdtempSync(join(tmpdir(), 'kairos-env-'));
  return { home, env: { USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local'), APPDATA: join(home, 'AppData', 'Roaming') } };
};

test('every default folder is Kairos\'s own, none is Strata\'s', () => {
  const { home, env } = profile();
  const defaults = kairosDefaults(env, home, 'win32');
  for (const [name, value] of Object.entries(defaults)) {
    assert.doesNotMatch(value, /strata/i, `${name} points into Strata: ${value}`);
  }
  assert.equal(defaults.STRATA_HOME, join(home, '.kairos'));
  assert.equal(defaults.STRATA_COMPONENTS_DIR, join(home, 'AppData', 'Local', 'Kairos', 'components'));
});

test('a value that is already set is kept', () => {
  const { home, env } = profile();
  env.STRATA_HOME = 'X:\\chosen';
  const set = applyKairosDefaults(env, home, 'win32');
  assert.equal(env.STRATA_HOME, 'X:\\chosen');
  assert.ok(!set.includes('STRATA_HOME'));
  assert.ok(set.includes('STRATA_COMPONENTS_DIR'));
});

test('an installed Strata next to Kairos is not found', () => {
  const { home, env } = profile();
  // an installed Strata: its Control (active.json plus a whole bundle) and its Harness
  const control = join(env.LOCALAPPDATA, 'Strata', 'components', 'control');
  const bundle = join(control, '0.1.78');
  for (const part of ['python', 'strata_control']) mkdirSync(join(bundle, part), { recursive: true });
  writeFileSync(join(bundle, 'python', 'python.exe'), '');
  writeFileSync(join(bundle, 'strata.py'), '');
  writeFileSync(join(control, 'active.json'), JSON.stringify({ folder: '0.1.78', version: '0.1.78' }));
  mkdirSync(join(env.LOCALAPPDATA, 'Programs', 'Strata', 'harness'), { recursive: true });

  const before = findControl({ env: { ...env }, platform: 'win32', hostDir: join(home, 'host') });
  assert.ok(before, 'the fixture is a Control the host would find without Kairos\'s defaults');

  applyKairosDefaults(env, home, 'win32');
  assert.equal(findControl({ env, platform: 'win32', hostDir: join(home, 'host') }), null);
  const harness = resolveHarness({ env, componentsDir: env.STRATA_COMPONENTS_DIR });
  assert.equal(harness.ok, false);
});

test('index.mjs applies the defaults before anything else', () => {
  const source = readFileSync(resolve(import.meta.dirname, '../server/index.mjs'), 'utf8');
  const first = source.split(/\r?\n/).find(line => line.startsWith('import'));
  assert.match(first, /kairos-env\.mjs/);
});

test('"Check for updates" never reaches Strata\'s releases', async () => {
  const { checkUpdates, KAIROS_UPDATES_MESSAGE } = await import('../server/updates.mjs');
  const saved = process.env.KAIROS_STRATA_UPDATES;
  delete process.env.KAIROS_STRATA_UPDATES;
  try {
    const result = await checkUpdates({ appVersion: '0.1.0', engineVersion: '0.1.79' }, () => { throw new Error('the check went to the network'); });
    assert.equal(result.strata.message, KAIROS_UPDATES_MESSAGE);
    assert.equal(result.strata.canInstall, false);
  } finally { if (saved !== undefined) process.env.KAIROS_STRATA_UPDATES = saved; }
  const tauri = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../desktop/src-tauri/tauri.conf.json'), 'utf8'));
  assert.deepEqual(tauri.plugins.updater.endpoints, []);
});
