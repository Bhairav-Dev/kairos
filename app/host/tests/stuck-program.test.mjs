/** A failing drive stops PowerShell for good: it neither answers nor ends. Kairos has to open all the same. */
import './helpers/isolate-profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { probe } from '../server/util.mjs';
import { parseShellFolders, windowsFolder } from '../server/windows-folders.mjs';

test('a program that never answers and cannot be ended is given up on, and not started again at once', async () => {
  let started = 0, clock = 1000;
  const never = () => { started++; return { kill() {}, unref() {}, stdio: [] }; }, options = { run: never, now: () => clock }, t0 = Date.now();
  assert.equal(await probe('stuck.exe', [], 50, options), ''); assert.ok(Date.now() - t0 < 3000);
  assert.equal(await probe('stuck.exe', [], 50, options), ''); assert.equal(started, 1, 'not again within the minute');
  clock += 61_000; const answers = (cmd, args, o, cb) => { started++; setImmediate(cb, null, ' 8 cores \n'); return {}; };
  assert.equal(await probe('stuck.exe', [], 50, { run: answers, now: () => clock }), '8 cores', 'asked again later'); assert.equal(started, 2);
  assert.equal(await probe('missing.exe', [], 50, { run: (c, a, o, cb) => { cb(new Error('ENOENT')); return {}; } }), '');
});

test('the account folders come from the registry; a name it cannot spell is left to PowerShell', () => {
  const answer = ['HKEY_CURRENT_USER\\Software\\...\\User Shell Folders', '    AppData    REG_EXPAND_SZ    %USERPROFILE%\\AppData\\Roaming', '    Local AppData    REG_EXPAND_SZ    D:\\My Data\\Local', '    Personal    REG_EXPAND_SZ    C:\\Users\\J\uFFFDrg\\Documents', '    Cache    REG_EXPAND_SZ    %NOT_SET%\\x', ''].join('\r\n');
  const env = { UserProfile: 'C:\\Users\\mara' };
  assert.deepEqual(parseShellFolders(answer, env), { AppData: 'C:\\Users\\mara\\AppData\\Roaming', 'Local AppData': 'D:\\My Data\\Local' });
  assert.equal(windowsFolder('LocalApplicationData', { env, run: () => answer }), 'D:\\My Data\\Local'); assert.equal(windowsFolder('MyDocuments', { env, run: () => answer }), null);
  assert.equal(windowsFolder('MyDocuments', { run: () => { throw new Error('no reg.exe'); } }), null);
});

test('a browser that does not start in time is closed again', async () => {
  const { createVisualBrowserManager } = await import('../server/visual-browser.mjs'), { spawn } = await import('node:child_process');
  let child = null;                                                          // a program that runs and never opens the port
  const vb = createVisualBrowserManager({ hostPort: 1, startMs: 1500, findBrowserImpl: () => ({ found: true, path: 'slow', name: 'Slow' }), spawnImpl: () => child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }) });
  await assert.rejects(vb.open('s', { url: 'https://example.com' }), /Slow did not open its DevTools port in time/);
  await new Promise(r => setTimeout(r, 300)); assert.ok(child.exitCode !== null || child.signalCode, 'it was ended'); await vb.close();
});
