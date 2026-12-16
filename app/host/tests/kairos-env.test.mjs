/** Kairos keeps its own folders and never finds an installed Strata's Control or Harness. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { applyKairosDefaults, kairosDefaults, relocatedStart } from '../server/kairos-env.mjs';
import { applySandboxLayout, realProfile, sandboxLayout } from '../server/sandbox-layout.mjs';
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

test('a start with only its AppData moved (a sandbox, a test) keeps every folder out of the real profile', () => {
  const real = realProfile({ platform: 'win32', home: 'C:\\Users\\owner', documents: 'C:\\Users\\owner\\Documents' });
  const env = { USERPROFILE: real.home, LOCALAPPDATA: 'T:\\box\\Local', APPDATA: 'T:\\box\\Roaming' };
  const known = { appData: 'C:\\Users\\owner\\AppData\\Roaming', localAppData: 'C:\\Users\\owner\\AppData\\Local' };
  const relocated = relocatedStart(env, { real, knownFolders: () => known });
  assert.deepEqual(relocated, { home: false, local: true, roaming: true });
  for (const [name, value] of Object.entries(kairosDefaults(env, real.home, 'win32', relocated))) {
    if (name !== 'STRATA_PORT') assert.match(value, /^T:\\box\\/, `${name} is outside the sandbox: ${value}`);
  }
});

test('a start with only its user folder moved keeps every folder out of the real profile too', () => {
  const real = realProfile({ platform: 'win32', home: 'C:\\Users\\owner', documents: 'C:\\Users\\owner\\Documents' });
  const env = { USERPROFILE: 'T:\\box\\user', LOCALAPPDATA: 'C:\\Users\\owner\\AppData\\Local', APPDATA: 'C:\\Users\\owner\\AppData\\Roaming' };
  const defaults = kairosDefaults(env, 'T:\\box\\user', 'win32', relocatedStart(env, { real, knownFolders: () => null }));
  for (const [name, value] of Object.entries(defaults)) if (name !== 'STRATA_PORT') assert.match(value, /^T:\\box\\user\\/, `${name} is outside the sandbox: ${value}`);
  assert.equal(defaults.STRATA_WORKSPACE, 'T:\\box\\user\\Documents\\KairosData\\Workspace');
});

test('a normal start, and AppData that Windows itself redirects, are not a sandbox', () => {
  const real = realProfile({ platform: 'win32', home: 'C:\\Users\\owner', documents: 'C:\\Users\\owner\\Documents' });
  const normal = { USERPROFILE: real.home, LOCALAPPDATA: 'C:\\Users\\owner\\AppData\\Local', APPDATA: 'C:\\Users\\owner\\AppData\\Roaming' };
  assert.equal(relocatedStart(normal, { real, knownFolders: () => { throw new Error('Windows is only asked when something differs'); } }), false);
  const moved = { ...normal, LOCALAPPDATA: 'E:\\Local' };
  assert.equal(relocatedStart(moved, { real, knownFolders: () => ({ appData: normal.APPDATA, localAppData: 'E:\\Local' }) }), false);
});

test('the Documents folder of the sandbox itself is never taken for the real one', { skip: process.platform !== 'win32' }, () => {
  // Windows answers "Documents" from the moved USERPROFILE as soon as that folder exists: the second start in the same sandbox was refused
  const { home, env } = profile();
  applyKairosDefaults(env, home, 'win32', { home: true, local: true, roaming: true });
  const layout = applySandboxLayout(env, null, { realDocuments: () => join(home, 'Documents'), documents: () => join(home, 'Documents'), knownFolders: () => null });
  assert.equal(layout.relocated, true);
});

test('a sandbox that still points at the real Kairos folders is refused', () => {
  const real = realProfile({ platform: 'win32', home: 'C:\\Users\\owner', documents: 'C:\\Users\\owner\\Documents' });
  const env = { USERPROFILE: real.home, LOCALAPPDATA: 'T:\\box\\Local', APPDATA: 'T:\\box\\Roaming', STRATA_HOME: 'C:\\Users\\owner\\.kairos', STRATA_MODELS_DIR: 'C:\\Users\\owner\\Documents\\KairosData\\Models' };
  const { problems } = sandboxLayout(env, real, { documents: () => real.documents });
  assert.equal(problems.length, 2, problems.join('; '));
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

test('the engine tools get KairosData as their data folder, so a model goes to KairosData\\Models and not one folder deeper', () => {
  const { home, env } = profile();
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('STRATA_')));   // this file's own import set them
  const run = extra => {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e',
      "await import('./server/kairos-env.mjs'); const s = await import('./server/store.mjs'); console.log(JSON.stringify([s.MODELS_DIR, s.nativeDataDirectory(s.MODELS_DIR)]));"],
    { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8', windowsHide: true, env: { ...inherited, ...env, HOME: home, ...extra } });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout.trim().split('\n').at(-1)).map(p => p.toLowerCase());
  };
  const data = realpathSync(home).toLowerCase() + '\\documents\\kairosdata';
  const [models, root] = run({});
  assert.equal(realpathSync(models).toLowerCase(), data + '\\models');
  assert.equal(root, data);
  const own = join(home, 'my-models'); mkdirSync(own);
  assert.equal(run({ STRATA_MODELS_DIR: own })[1], own.toLowerCase(), 'a folder the person chose is used as it is');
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
