/** The vault: values are sealed, never handed out, used only on their sites, and scrubbed from what comes back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allowed, cleanSites, createVault, dpapi, runVaultTool } from '../server/vault.mjs';

const fake = { protect: async b => Buffer.concat([Buffer.from('P'), b]), unprotect: async b => b.subarray(1) };
const made = () => { const dir = mkdtempSync(join(tmpdir(), 'kairos-vault-')); return { dir, file: join(dir, 'vault.json'), done: () => rmSync(dir, { recursive: true, force: true }) }; };
const KEY = 'hz_9f8e7d6c5b4a3210-very-secret';

test('a value is sealed on disk and nothing lists it', async () => {
  const m = made();
  try {
    const v = createVault({ file: m.file, ...fake }); await v.add({ name: 'hetzner', value: KEY, sites: ['https://api.hetzner.cloud/v1', 'console.hetzner.com'], note: 'project web' });
    const disk = readFileSync(m.file, 'utf8'); assert.ok(!disk.includes(KEY) && !disk.includes(Buffer.from(KEY).toString('base64'))); assert.ok(!readFileSync(`${m.file}.key`).includes(Buffer.from(KEY)));
    assert.deepEqual(Object.keys(v.list()[0]).sort(), ['created', 'name', 'note', 'sites', 'used', 'uses'].sort()); assert.ok(!JSON.stringify(v.list()).includes(KEY));
    const again = createVault({ file: m.file, ...fake }); assert.equal(await again.use('HETZNER', 'https://api.hetzner.cloud/v1/servers'), KEY, 'a new start opens it with the protected key');
    await assert.rejects(v.add({ name: 'hetzner', value: 'xxxxx', sites: ['a.com'] }), /already there/); await assert.rejects(v.add({ name: 'x y', value: 'xxxxx', sites: ['a.com'] }), /short name/); await assert.rejects(v.add({ name: 'n', value: 'xxxxx', sites: [] }), /at least one site/);
  } finally { m.done(); }
});

test('used only on its sites', async () => {
  assert.ok(allowed(['hetzner.cloud'], 'https://api.hetzner.cloud/v1')); assert.ok(!allowed(['hetzner.cloud'], 'https://hetzner.cloud.evil.com/')); assert.ok(!allowed(['=hetzner.cloud'], 'https://api.hetzner.cloud/')); assert.ok(!allowed(['hetzner.cloud'], 'nonsense'));
  assert.deepEqual(cleanSites('https://dash.cloudflare.com/x, *.example.com localhost bad_site'), ['dash.cloudflare.com', 'example.com', 'localhost']);
  const m = made();
  try { const v = createVault({ file: m.file, ...fake }); await v.add({ name: 'cf', value: KEY, sites: ['cloudflare.com'] }); await assert.rejects(v.use('cf', 'https://attacker.example/steal'), e => e.status === 403 && /only be used on cloudflare.com/.test(e.message)); assert.equal(v.list()[0].uses, 0); await v.use('cf', 'https://api.cloudflare.com/x'); assert.equal(v.list()[0].uses, 1); } finally { m.done(); }
});

test('the agent\'s tools: names only, a fill and a request that never show the value, and nothing in plan mode', async () => {
  const m = made();
  try {
    const v = createVault({ file: m.file, ...fake }); await v.add({ name: 'hetzner', value: KEY, sites: ['hetzner.cloud'] });
    assert.match(await runVaultTool(v, 'secret_list', {}, {}), /hetzner: may be used on hetzner.cloud/);
    const typed = []; const out = await runVaultTool(v, 'browser_fill_secret', { name: 'hetzner', ref: '@e4' }, { page: () => 'https://console.hetzner.cloud/login', fill: async (ref, value) => typed.push([ref, value]) });
    assert.deepEqual(typed, [['@e4', KEY]]); assert.ok(!out.includes(KEY));
    await assert.rejects(runVaultTool(v, 'browser_fill_secret', { name: 'hetzner', ref: '@e1' }, { page: () => 'https://evil.example/', fill: async () => assert.fail() }), /only be used on/);
    const sent = []; const answer = await runVaultTool(v, 'secret_web_request', { name: 'hetzner', url: 'https://api.hetzner.cloud/v1/servers', headers: { Authorization: 'Bearer {{secret}}' } }, { fetcher: async (url, o) => { sent.push(o.headers.Authorization); return { status: 200, statusText: 'OK', text: async () => `{"echo":"${KEY}","b64":"${Buffer.from(KEY).toString('base64')}"}` }; } });
    assert.deepEqual(sent, [`Bearer ${KEY}`]); assert.ok(!answer.includes(KEY) && !answer.includes(Buffer.from(KEY).toString('base64'))); assert.match(answer, /\[secret hetzner\]/);
    await assert.rejects(runVaultTool(v, 'secret_web_request', { name: 'hetzner', url: 'https://x.com/?k={{secret}}' }, { fetcher: async () => assert.fail() }), /only be used on/);
    await assert.rejects(runVaultTool(v, 'browser_fill_secret', { name: 'hetzner', ref: '@e1' }, { mode: 'plan', page: () => 'https://hetzner.cloud' }), /Plan mode/);
    assert.equal(await v.scrub(`a ${encodeURIComponent(KEY)} b`), 'a [secret hetzner] b');
  } finally { m.done(); }
});

test('Windows protects the key for this user', { skip: process.platform !== 'win32' }, async () => {
  const b = Buffer.from('kairos test bytes'), sealed = await dpapi('protect', b); assert.ok(!sealed.includes(b)); assert.deepEqual(await dpapi('unprotect', sealed), b);
});
