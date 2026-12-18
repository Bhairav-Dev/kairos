/** `kairos vault`: the secrets the agent uses by name. A value is typed in without showing, and never printed. */
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';

export const VAULT_HELP = p => `${p.bold('kairos vault')}                   the secrets: names, sites, use (never a value)
  kairos vault add NAME SITE [SITE…] [--note TEXT]   asks for the value without showing it
  kairos vault sites NAME SITE [SITE…]               kairos vault rm NAME
  kairos vault login NAME SITE USER [--manual] [--no-remember]   a saved login: Kairos signs in to SITE by itself (asks for the password)
The agent fills a secret into a page (browser_fill_secret) or calls an API with it (secret_web_request), only on its sites.`;

/** A line typed without echo, from a terminal; from a pipe, the first line. */
export async function hidden(prompt, { input = process.stdin, output = process.stderr } = {}) {
  if (!input.isTTY) { let t = ''; for await (const c of input) t += c; return t.split(/\r?\n/)[0]; }
  output.write(prompt); input.setRawMode(true); input.resume(); input.setEncoding('utf8');
  return new Promise((yes, no) => {
    let v = '';
    const on = ch => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') { input.setRawMode(false); input.pause(); input.off('data', on); output.write('\n'); return yes(v); }
        if (c === '\u0003') { input.setRawMode(false); input.off('data', on); output.write('\n'); return no(new KairosError('Nothing was saved.')); }
        if (c === '\u007f' || c === '\b') v = v.slice(0, -1); else v += c;
      }
    };
    input.on('data', on);
  });
}

export async function vaultCommand(argv, { api, p, print = t => console.log(t), read = hidden }) {
  const words = [], note = []; let inNote = false;
  let manual = false, noRemember = false;
  for (const a of argv) { if (a === '--note') { inNote = true; continue; } if (a === '--manual') { manual = true; continue; } if (a === '--no-remember') { noRemember = true; continue; } if (a === '--help' || a === '-h') { print(VAULT_HELP(p)); return 0; } (inNote ? note : words).push(a); }
  const [verb = 'list', name, ...sites] = words;
  if (verb === 'list' || verb === 'ls') {
    const { secrets } = await api.get('/api/vault');
    for (const s of secrets) print(`${p.gold(clean(s.name).padEnd(18))} ${s.login ? `login ${clean(s.login.username)} · ` : ''}${clean(s.sites.join(', '))}${p.dim(`  ${s.uses ? `used ${s.uses}×` : 'not used yet'}${s.note ? ` · ${clean(s.note)}` : ''}`)}`);
    if (!secrets.length) print('The vault is empty. kairos vault add NAME SITE adds one.'); return 0;
  }
  if (!name) throw new KairosError(`kairos vault ${verb} NAME`);
  if (verb === 'add') { if (!sites.length) throw new KairosError('Name the sites it may be used on: kairos vault add hetzner api.hetzner.cloud'); const value = await read(`Value for ${name} (not shown): `); await api.post('/api/vault', { name, value, sites, note: note.join(' ') }); print(`${p.green('✓')} ${name} is in the vault, for ${sites.join(', ')}`); return 0; }
  if (verb === 'login') {
    const [site, user] = sites;
    if (!site || !user) throw new KairosError('kairos vault login NAME SITE USER   (for example: kairos vault login printify printify.com me@example.com)');
    const value = await read(`Password for ${user} on ${site} (not shown): `);
    await api.post('/api/vault', { name, value, sites: [site], note: note.join(' '), login: { username: user, auto: !manual, remember: !noRemember } });
    print(`${p.green('✓')} ${name}: Kairos ${manual ? 'signs in when asked' : 'signs in by itself'} to ${site} as ${user}${noRemember ? '' : ', with "remember me"'}`);
    return 0;
  }
  if (verb === 'sites') { await api.patch(`/api/vault/${encodeURIComponent(name)}`, { sites }); print(`${p.green('✓')} ${name}: ${sites.join(', ')}`); return 0; }
  if (verb === 'rm' || verb === 'remove') { await api.remove(`/api/vault/${encodeURIComponent(name)}`); print(`${p.green('✓')} removed ${name}`); return 0; }
  throw new KairosError(`There is no kairos vault ${verb}. kairos vault --help lists them.`);
}
