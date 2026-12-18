/**
 * `kairos recall WORDS` and `kairos memory`: search everything said in earlier chats, and memory's setup and status
 * (server/memory/, docs/MEMORY.md). The same as the window's memory search and Settings > Memory.
 */
import { KairosError } from './api.mjs';

const HELP = p => `${p.bold('kairos recall')} WORDS [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--chat ID] [-n N]
  Search everything said in earlier chats, by words and by meaning, best match first.

${p.bold('kairos memory')}                 what is indexed, what waits, whether the parts are set up
${p.bold('kairos memory setup')} [--from FOLDER]…   set up memory's parts (shows the sizes first; copies files already on this
                              computer with the same checksum instead of downloading them)
${p.bold('kairos memory recall on|off')}   add matching earlier chats to each message (on by default)
${p.bold('kairos memory index')}           read every chat again now`;

const mb = n => `${Math.round(n / 1e6)} MB`;
const clean = s => String(s ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ');

function showStatus(s, { p, print }) {
  print(`${p.bold('Memory:')} ${s.chats} chats, ${s.passages} passages${s.waiting ? p.orange(` · ${s.waiting} not searchable by meaning yet`) : ''} ${p.dim(`· recall in answers ${s.recall ? 'on' : 'off'}`)}`);
  const parts = s.parts?.parts ?? [];
  if (s.parts?.ready) print(`${p.green('✓')} set up: words, meaning and re-ranking ${p.dim(`(${parts.map(x => x.label).join(', ')})`)}`);
  else {
    print(`${p.orange('!')} not set up: searching by words only. ${p.dim('kairos memory setup')}`);
    for (const x of parts) print(`  ${x.state === 'ready' ? p.green('✓') : p.dim('·')} ${x.label} ${p.dim(`${mb(x.size)}, ${x.license}${x.state === 'ready' ? '' : `, ${x.state}`}`)}`);
  }
  if (s.parts?.setup) print(p.dim(`  setting up ${s.parts.setup.part}: ${s.parts.setup.file} · ${mb(s.parts.setup.done)} of ${mb(s.parts.setup.total)}`));
  if (s.parts?.error) print(`${p.red('✗')} ${clean(s.parts.error)}`);
  if (s.error) print(`${p.red('✗')} ${clean(s.error)}`);
}

export async function recallCommand(argv, { api, p, print = t => console.log(t) }) {
  if (!argv.length || argv[0] === '--help' || argv[0] === '-h') { print(HELP(p)); return argv.length ? 0 : 1; }
  const words = [], q = new URLSearchParams();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['--from', '--to', '--chat'].includes(a)) { const v = argv[++i]; if (!v) throw new KairosError(`${a} needs a value`); q.set(a.slice(2), v); }
    else if (a === '-n') q.set('limit', argv[++i] ?? '10');
    else words.push(a);
  }
  q.set('q', words.join(' '));
  const r = await api.get(`/api/recall?${q}`);
  if (!r.results.length) { print(`Nothing found in earlier chats ${p.dim(`(searched by ${r.how})`)}`); return 0; }
  const weak = r.results.every(x => x.score !== undefined && x.score < 0.05);
  print(p.dim(`${weak ? 'Nothing matches well; the closest:' : 'Best first'} · searched by ${r.how}${r.waiting ? ` · ${r.waiting} passages not searchable by meaning yet` : ''}`));
  for (const x of r.results) {
    print(`${p.gold(String(x.at ?? '').slice(0, 10))} ${p.bold(clean(x.title || 'untitled').slice(0, 60))} ${p.dim(`${x.role === 'user' ? 'you' : 'Kairos'}${x.score !== undefined ? ` · match ${x.score.toFixed(2)}` : ''} · chat:${x.chat} msg:${x.msg}`)}`);
    print(`  ${clean(x.window ?? x.text).replace(/\s+/g, ' ').slice(0, 300)}`);
  }
  return 0;
}

export async function memoryCommand(argv, { api, p, print = t => console.log(t), io = null }) {
  const verb = argv[0];
  if (verb === '--help' || verb === '-h') { print(HELP(p)); return 0; }
  if (!verb) { showStatus(await api.get('/api/recall/status'), { p, print }); return 0; }
  if (verb === 'setup') {
    const from = []; for (let i = 1; i < argv.length; i++) if (argv[i] === '--from' && argv[i + 1]) from.push(argv[++i]);
    const s = await api.get('/api/recall/status');
    if (s.parts?.ready) { print(`${p.green('✓')} memory is set up`); return 0; }
    print(`Memory needs up to ${p.bold(mb(s.parts.missingBytes))}: ${s.parts.parts.filter(x => x.state !== 'ready').map(x => `${x.label} (${mb(x.size)}, ${x.license})`).join('; ')}. Files already on this computer with the same checksum are copied instead.`);
    if (io?.ask && !/^(|y|yes)$/i.test((await io.ask('Set it up now? [Y/n] ')).trim())) return 1;
    let st = await api.post('/api/recall/setup', { from });
    while (st.parts?.setup || (!st.parts?.ready && !st.parts?.error)) {
      if (st.parts?.setup) io?.status?.(p.dim(`${st.parts.setup.part}: ${st.parts.setup.file} · ${mb(st.parts.setup.done)} of ${mb(st.parts.setup.total)}`));
      await new Promise(r => setTimeout(r, 800)); st = await api.get('/api/recall/status');
    }
    io?.status?.('');
    if (st.parts?.copied?.length) print(p.dim(`copied instead of downloading: ${st.parts.copied.map(c => c.file).join(', ')}`));
    showStatus(st, { p, print });
    return st.parts?.ready ? 0 : 1;
  }
  if (verb === 'recall') {
    const v = String(argv[1] ?? '').toLowerCase();
    if (!['on', 'off'].includes(v)) throw new KairosError('kairos memory recall on|off');
    showStatus(await api.post('/api/recall/settings', { recall: v === 'on' }), { p, print }); return 0;
  }
  if (verb === 'index') { showStatus(await api.post('/api/recall/index', {}), { p, print }); return 0; }
  throw new KairosError(`Unknown: kairos memory ${verb}. kairos memory --help`);
}
