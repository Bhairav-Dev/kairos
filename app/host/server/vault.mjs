/**
 * The secrets vault: keys and passwords the agent can use by name but never read.
 *
 * - Values are encrypted (AES-256-GCM) with a key that Windows itself protects for this user account (DPAPI): a copy of the file on another computer or
 *   account is useless. On other systems the key is a file only this user may read.
 * - Nothing returns a value: not the routes, not the agent's tools, not `kairos vault`. A value comes in once, typed by the person.
 * - A secret is used only where the person allowed it: the sites (an address's host, `*.example.com` for its sub-domains). The host puts the value in at the
 *   last moment, after the model is done, and takes it (and its common encodings) out of everything that comes back.
 * - Every use is counted, with when.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** Windows' own protection of bytes for this user (DPAPI), through PowerShell: once per start of Kairos. */
export function dpapi(mode, data) {
  return new Promise((yes, no) => {
    const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); $o=[Security.Cryptography.ProtectedData]::${mode === 'protect' ? 'Protect' : 'Unprotect'}($b,$null,'CurrentUser'); [Console]::Out.Write([Convert]::ToBase64String($o))`;
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true });
    let out = '', err = ''; p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
    const t = setTimeout(() => p.kill(), 30_000);
    p.on('error', no); p.on('close', code => { clearTimeout(t); if (code || !out) no(new Error(`Windows did not ${mode} the vault key.${err ? ` ${err.replace(/#< CLIXML[\s\S]*/, '').trim().slice(0, 160)}` : ''}`)); else yes(Buffer.from(out, 'base64')); });
    p.stdin.end(data.toString('base64'));
  });
}

/** Does this address's host fit one of the sites? `example.com` is that host and its sub-domains; `=example.com` only that host. */
export function allowed(sites, address) {
  let host; try { host = new URL(address).hostname.toLowerCase().replace(/\.$/, ''); } catch { return false; }
  return sites.some(raw => { const s = String(raw).trim().toLowerCase().replace(/^\*\./, ''); if (!s) return false; if (s.startsWith('=')) return host === s.slice(1); return host === s || host.endsWith(`.${s}`); });
}
export const cleanSites = list => [...new Set((Array.isArray(list) ? list : String(list ?? '').split(/[\s,]+/)).map(s => String(s).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '')).filter(s => /^=?[a-z0-9.-]+$/.test(s) && s.replace(/^=/, '').includes('.') || s === 'localhost'))].slice(0, 20);

/**
 * A saved login (site-logins.mjs): the secret's value is the password; the user name is not secret and is shown. `auto`: Kairos signs in by
 * itself when a sign-in page of the site opens in its browser; `remember`: it ticks "remember me" / "keep me signed in".
 */
export function cleanLogin(login) {
  const username = String(login?.username ?? '').replace(/[\0-\x1f]/g, '').trim().slice(0, 200);
  if (!username) throw fail('A login needs the user name or e-mail address it signs in with.');
  return { username, auto: login?.auto !== false, remember: login?.remember !== false };
}

export function createVault({ file, protect = d => dpapi('protect', d), unprotect = d => dpapi('unprotect', d), platform = process.platform, now = Date.now }) {
  const keyFile = `${file}.key`;
  let data = { v: 1, secrets: [] }, key = null, cache = new Map();
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const save = () => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(`${file}.new`, JSON.stringify(data, null, 1), { mode: 0o600 }); renameSync(`${file}.new`, file); };

  async function unlock() {
    if (key) return key;
    if (existsSync(keyFile)) { const raw = readFileSync(keyFile); key = platform === 'win32' ? await unprotect(raw) : raw; }
    else { key = randomBytes(32); mkdirSync(dirname(keyFile), { recursive: true }); writeFileSync(keyFile, platform === 'win32' ? await protect(key) : key, { mode: 0o600 }); if (platform !== 'win32') chmodSync(keyFile, 0o600); }
    if (key.length !== 32) { key = null; throw fail('The vault key cannot be read.', 500); }
    return key;
  }
  const seal = async value => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', await unlock(), iv), body = Buffer.concat([c.update(value, 'utf8'), c.final()]); return `${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${body.toString('base64')}`; };
  const open = async s => { if (cache.has(s.name)) return cache.get(s.name); const [iv, tag, body] = s.sealed.split('.').map(x => Buffer.from(x, 'base64')); const d = createDecipheriv('aes-256-gcm', await unlock(), iv); d.setAuthTag(tag); const v = Buffer.concat([d.update(body), d.final()]).toString('utf8'); cache.set(s.name, v); return v; };
  const find = name => { const s = data.secrets.find(x => x.name.toLowerCase() === String(name ?? '').toLowerCase()); if (!s) throw fail(`There is no secret named "${name}". secret_list names them.`, 404); return s; };
  const view = ({ sealed, ...s }) => s;

  return {
    list: () => data.secrets.map(view),
    async add({ name, value, sites = [], note = '', commands = false, login = null }) {
      const n = String(name ?? '').trim(); if (!NAME.test(n)) throw fail('Use a short name: letters, numbers, dots, dashes (like hetzner or cloudflare.dns).');
      if (data.secrets.some(s => s.name.toLowerCase() === n.toLowerCase())) throw fail('A secret with this name is already there. Change it, or remove it first.', 409);
      const v = String(value ?? ''); if (v.length < 4 || v.length > 20_000) throw fail('A secret has 4 to 20,000 characters.');
      const where = cleanSites(sites); if (!where.length) throw fail('Name at least one site it may be used on, like api.hetzner.cloud.');
      data.secrets.push({ name: n, sealed: await seal(v), sites: where, note: String(note ?? '').slice(0, 300), created: new Date(now()).toISOString(), used: null, uses: 0, ...(login ? { login: cleanLogin(login) } : {}) }); cache.set(n, v); save();
      return view(data.secrets.at(-1));
    },
    async change(name, { sites, note, value, login }) {
      const s = find(name);
      if (login !== undefined) { if (login === null) delete s.login; else s.login = cleanLogin({ ...(s.login ?? {}), ...login }); }
      if (sites !== undefined) { const where = cleanSites(sites); if (!where.length) throw fail('Name at least one site.'); s.sites = where; }
      if (note !== undefined) s.note = String(note).slice(0, 300);
      if (value !== undefined) { const v = String(value); if (v.length < 4) throw fail('A secret has at least 4 characters.'); s.sealed = await seal(v); cache.set(s.name, v); }
      save(); return view(s);
    },
    remove(name) { const s = find(name); data.secrets = data.secrets.filter(x => x !== s); cache.delete(s.name); save(); return { removed: s.name }; },
    /** The value, for the host itself and only for an address the secret is allowed on. Never handed to the model. */
    async use(name, address) {
      const s = find(name);
      if (!allowed(s.sites, address)) throw fail(`"${s.name}" may only be used on ${s.sites.join(', ')}. This is ${(() => { try { return new URL(address).host; } catch { return 'not an address'; } })()}.`, 403);
      const v = await open(s); s.used = new Date(now()).toISOString(); s.uses = (s.uses ?? 0) + 1; save(); return v;
    },
    /** The text with every secret value (and its base64, URL and JSON forms) replaced by its name. */
    async scrub(text) {
      let out = String(text ?? '');
      if (!data.secrets.length || !out) return out;
      for (const s of data.secrets) {
        let v; try { v = await open(s); } catch { continue; }
        const forms = [...new Set([v, Buffer.from(v).toString('base64'), encodeURIComponent(v), JSON.stringify(v).slice(1, -1)])].filter(f => f.length >= 4).sort((a, b) => b.length - a.length);
        for (const f of forms) out = out.split(f).join(`[secret ${s.name}]`);
      }
      return out;
    },
  };
}

/** The agent's three vault tools (served beside the browser tools). */
export const VAULT_TOOLS = Object.freeze([
  { name: 'browser_sign_in', description: 'Sign in on the open page with the person\'s saved login for its site (a vault login): Kairos fills in the user name and password, ticks "remember me" and sends the form. You never see the password. Use it when a page asks you to sign in to a site the person has a saved login for (secret_list shows them as logins).', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'secret_list', description: 'List the secrets in the person\'s vault: their names, the sites each may be used on, and a note. Values are never shown to you.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'browser_fill_secret', description: 'Type a secret from the vault into a field of the open page (a password or key field), by the field\'s @eN ref. Works only when the page is on one of the secret\'s sites. You never see the value.', parameters: { type: 'object', properties: { name: { type: 'string', description: 'The secret\'s name, from secret_list.' }, ref: { type: 'string', description: 'The field, as @eN from the page snapshot.' } }, required: ['name', 'ref'], additionalProperties: false } },
  { name: 'secret_web_request', description: 'Call a web API with a secret from the vault, for example a Hetzner or Cloudflare token. The secret is put in where {{secret}} stands in the header value, the address or the body; only addresses on the secret\'s sites are allowed. Returns the status and the answer, with the secret taken out.', parameters: { type: 'object', properties: { name: { type: 'string' }, url: { type: 'string', description: 'https address on one of the secret\'s sites.' }, method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }, headers: { type: 'object', additionalProperties: { type: 'string' }, description: 'For example {"Authorization": "Bearer {{secret}}"}.' }, body: { type: 'string', description: 'The request body, usually JSON text.' } }, required: ['name', 'url'], additionalProperties: false } },
]);

/** Runs one vault tool for the agent. `fill(ref, value)` types into the agent's open page; `page()` is its address. */
export async function runVaultTool(vault, name, args, { mode = 'manual', page = () => null, fill, signIn = null, fetcher = fetch }) {
  if (name === 'secret_list') { const list = vault.list(); return list.length ? list.map(s => `- ${s.name}: ${s.login ? `a login (${s.login.username}) for` : 'may be used on'} ${s.sites.join(', ')}${s.note ? ` (${s.note})` : ''}`).join('\n') : 'The vault is empty. The person adds secrets in Kairos (the side panel\'s Vault, or `kairos vault add`).'; }
  if (mode === 'plan') throw fail('Plan mode only looks: a secret is used in Ask or Auto mode.', 403);
  if (name === 'browser_sign_in') {
    if (!page()) throw fail('Open the sign-in page first (browser_open).');
    if (!signIn) throw fail('Signing in is not available here.');
    const r = await signIn();
    if (!r) return 'There is no saved login for this page\'s site, or the page has no sign-in form. The person adds logins in the side panel\'s Vault tab.';
    return `Signed in on ${r.site} with the saved login "${r.login}" (${r.steps.join(', ') || 'nothing to fill'}). The password is not shown to you. If the site asks for a code or a check, the person does that.`;
  }
  if (name === 'browser_fill_secret') {
    const at = page(); if (!at) throw fail('Open the page first (browser_open).');
    const value = await vault.use(args.name, at); await fill(String(args.ref ?? ''), value);
    return `Typed the secret "${args.name}" into ${args.ref}. Its value is not shown to you.`;
  }
  if (name === 'secret_web_request') {
    const url = String(args.url ?? ''); if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/i.test(url)) throw fail('Use an https address.');
    const value = await vault.use(args.name, url.replace(/\{\{secret\}\}/g, 'x')), put = t => String(t ?? '').split('{{secret}}').join(value);
    const res = await fetcher(put(url), { method: String(args.method ?? 'GET').toUpperCase(), headers: Object.fromEntries(Object.entries(args.headers ?? {}).map(([k, v]) => [String(k), put(v)])), body: ['GET', 'DELETE'].includes(String(args.method ?? 'GET').toUpperCase()) || args.body === undefined ? undefined : put(args.body), redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    const text = (await res.text()).slice(0, 30_000);
    return `HTTP ${res.status} ${res.statusText}\n${await vault.scrub(text)}`;
  }
  throw fail(`Unknown vault tool ${name}.`);
}
