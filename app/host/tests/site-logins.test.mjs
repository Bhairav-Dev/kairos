import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSiteLogins, fillScript, LOOK } from '../server/site-logins.mjs';
import { cleanLogin, createVault, runVaultTool } from '../server/vault.mjs';
import { copyOfProfile } from '../server/visual-browser.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'kairos-logins-'));
const fakeKey = { protect: async b => b, unprotect: async b => b, platform: 'linux' };

async function vaultWithLogin(dir, login = { username: 'shop@example.com' }, sites = ['printify.com']) {
  const vault = createVault({ file: join(dir, 'vault.json'), ...fakeKey });
  await vault.add({ name: 'printify', value: 'pa55-word-x', sites, login });
  return vault;
}

/** A page as the fill script sees it: what LOOK says, and what was filled. */
function fakePage({ password = true, user = true, filled = false } = {}) {
  const ran = [];
  return { ran, evaluate: async expression => { ran.push(expression); if (expression === LOOK) return { password, user, filled }; return ['user', ...(password ? ['password'] : []), 'remember', 'sent']; } };
}

test('a login is a secret with a user name; the password stays sealed and is never listed', async () => {
  const dir = temp();
  try {
    const vault = await vaultWithLogin(dir);
    const [s] = vault.list();
    assert.deepEqual(s.login, { username: 'shop@example.com', auto: true, remember: true });
    assert.equal(JSON.stringify(vault.list()).includes('pa55-word-x'), false);
    assert.equal(readFileSync(join(dir, 'vault.json'), 'utf8').includes('pa55-word-x'), false, 'sealed on disk');
    await vault.change('printify', { login: { auto: false } });
    assert.deepEqual(vault.list()[0].login, { username: 'shop@example.com', auto: false, remember: true });
    assert.throws(() => cleanLogin({ username: '  ' }), /user name or e-mail/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Kairos signs in on the login\'s own site, over https, and the password goes only into the page', async () => {
  const dir = temp();
  try {
    const vault = await vaultWithLogin(dir), told = [];
    const logins = createSiteLogins({ vault, said: r => told.push(r) });
    const page = fakePage();
    const r = await logins.onPage({ sessionId: 'chat-1', url: 'https://printify.com/app/login', evaluate: page.evaluate });
    assert.deepEqual(r, { site: 'printify.com', login: 'printify', steps: ['user', 'password', 'remember', 'sent'] });
    assert.ok(page.ran[1].includes('"pa55-word-x"') && page.ran[1].includes('"shop@example.com"'), 'the fill script carries the values into the page');
    assert.deepEqual(told, [r], 'the window is told: the site and the login name, no password');
    assert.equal(JSON.stringify(told).includes('pa55'), false);
    // A look-alike site, plain http, or no form: nothing.
    assert.equal(await logins.onPage({ sessionId: 'c', url: 'https://printify.com.evil.example/login', evaluate: fakePage().evaluate }), null);
    assert.equal(await logins.onPage({ sessionId: 'c', url: 'http://printify.com/login', evaluate: fakePage().evaluate }), null);
    assert.equal(await logins.onPage({ sessionId: 'c', url: 'https://printify.com/home', evaluate: fakePage({ password: false, user: false }).evaluate }), null);
    assert.equal(await logins.onPage({ sessionId: 'c', url: 'https://printify.com/login', evaluate: fakePage({ filled: true }).evaluate }), null, 'a form the person filled is left alone');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a sign-in in two steps is followed, a wrong password does not loop, and "sign in when asked" waits for the tool', async () => {
  const dir = temp();
  try {
    let t = 0;
    const vault = await vaultWithLogin(dir);
    const logins = createSiteLogins({ vault, now: () => t });
    const first = await logins.onPage({ sessionId: 's', url: 'https://printify.com/login', evaluate: fakePage({ password: false }).evaluate });
    assert.deepEqual(first.steps, ['user', 'remember', 'sent'], 'the e-mail first');
    const second = await logins.onPage({ sessionId: 's', url: 'https://printify.com/login/password', evaluate: fakePage().evaluate });
    assert.ok(second.steps.includes('password'), 'then the password');
    assert.equal(await logins.onPage({ sessionId: 's', url: 'https://printify.com/login', evaluate: fakePage().evaluate }), null, 'twice in ten minutes is enough');
    t += 11 * 60_000;
    assert.ok(await logins.onPage({ sessionId: 's', url: 'https://printify.com/login', evaluate: fakePage().evaluate }), 'later it tries again');
    await vault.change('printify', { login: { auto: false } });
    assert.equal(await logins.onPage({ sessionId: 'x', url: 'https://printify.com/login', evaluate: fakePage().evaluate }), null);
    assert.ok(await logins.onPage({ sessionId: 'x', url: 'https://printify.com/login', evaluate: fakePage().evaluate, force: true }), 'the agent\'s sign-in tool still can');
    assert.ok(createSiteLogins({ vault: await vaultWithLogin(temp(), { username: 'dev' }, ['localhost']) }).loginFor('http://localhost:8765/login.html'), 'localhost for testing');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the fill script: values as JSON, remember-me and the send button looked for by their words', () => {
  const s = fillScript({ username: 'a"b', password: 'p\\w', remember: true });
  assert.ok(s.includes(JSON.stringify({ username: 'a"b', password: 'p\\w', remember: true, submit: true })));
  assert.match(s, /remember\|keep me\|stay signed/);
  assert.match(s, /sign in\|log \?in\|continue/);
});

test('the agent\'s browser_sign_in: names only, and plan mode only looks', async () => {
  const dir = temp();
  try {
    const vault = await vaultWithLogin(dir);
    const signIn = async () => ({ site: 'printify.com', login: 'printify', steps: ['user', 'password', 'sent'] });
    const text = await runVaultTool(vault, 'browser_sign_in', {}, { page: () => 'https://printify.com/login', signIn });
    assert.match(text, /^Signed in on printify\.com with the saved login "printify"/);
    assert.equal(text.includes('pa55'), false);
    assert.match(await runVaultTool(vault, 'browser_sign_in', {}, { page: () => 'https://x.example', signIn: async () => null }), /no saved login/);
    await assert.rejects(runVaultTool(vault, 'browser_sign_in', {}, { mode: 'plan', page: () => 'https://printify.com', signIn }), /Plan mode only looks/);
    assert.match(await runVaultTool(vault, 'secret_list', {}, {}), /printify: a login \(shop@example\.com\) for printify\.com/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a copy of the kept profile has its sign-ins and none of its caches', () => {
  const home = temp();
  try {
    mkdirSync(join(home, 'Default', 'Network'), { recursive: true }); mkdirSync(join(home, 'Default', 'Cache', 'Cache_Data'), { recursive: true });
    writeFileSync(join(home, 'Local State'), '{}'); writeFileSync(join(home, 'Default', 'Network', 'Cookies'), 'cookies'); writeFileSync(join(home, 'Default', 'Cache', 'Cache_Data', 'x'), 'big');
    writeFileSync(join(home, 'SingletonLock'), ''); writeFileSync(join(home, 'DevToolsActivePort'), '1');
    const copy = copyOfProfile(home);
    try {
      assert.equal(readFileSync(join(copy, 'Default', 'Network', 'Cookies'), 'utf8'), 'cookies');
      assert.ok(existsSync(join(copy, 'Local State')));
      assert.equal(existsSync(join(copy, 'Default', 'Cache')), false);
      assert.equal(existsSync(join(copy, 'SingletonLock')), false);
      assert.equal(existsSync(join(copy, 'DevToolsActivePort')), false);
    } finally { rmSync(copy, { recursive: true, force: true }); }
  } finally { rmSync(home, { recursive: true, force: true }); }
});
