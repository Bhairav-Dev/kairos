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
${p.bold('kairos memory index')}           read every chat again now

${p.bold('What Kairos knows')} (the numbers are the facts' own; every change can be undone)
kairos memory you                what it knows about you
kairos memory pages [NAME]       people, products, shops…; NAME opens one
kairos memory threads            what is still open, with dates
kairos memory changes            what changed lately; undo one: kairos memory undo N
kairos memory add TEXT [--about NAME] [--due YYYY-MM-DD]
kairos memory fix N TEXT · forget N · pin N · unpin N · done N
kairos memory keep N new|old|both   two facts disagree: say which is right
kairos memory skip CHAT · unskip CHAT   keep a chat out of what Kairos knows
kairos memory learn on|off · read   learn from chats when nothing else runs · read them now`;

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
  const l = s.learner; if (l) print(p.dim(`knows ${s.known ?? 0} things · ${!l.on ? 'learning is off' : l.reading ? 'reading a chat' : l.waiting ? `${l.waiting} chat${l.waiting === 1 ? '' : 's'} to read${l.held ? ` (${l.held})` : ''}` : 'every chat is read'} · kairos memory you`));
}

const line = (f, p) => `${p.gold(String(f.id).padStart(4))} ${f.state === 'past' ? p.dim(clean(f.text)) : clean(f.text)}${f.due && f.state === 'current' ? p.orange(` (due ${f.due})`) : ''}${f.pinned ? p.dim(' · pinned') : ''}${f.unsure && f.was ? p.orange(` · before: ${clean(f.was.text)} (kairos memory keep ${f.id} new|old|both)`) : ''} ${p.dim(String(f.at ?? '').slice(0, 10))}`;
/** What Kairos knows: the side panel's Memory tab, in words. */
async function known(verb, argv, { api, p, print }) {
  const num = () => { const n = Number(argv[1]); if (!Number.isInteger(n)) throw new KairosError(`kairos memory ${verb} N   (the number in front of the line)`); return n; };
  const post = async (path, body, done) => { const v = await api.post(`/api/known/${path}`, body); print(`${p.green('✓')} ${done}${v.change ? p.dim(`   kairos memory undo ${v.change}`) : ''}`); return 0; };
  if (verb === 'fix') { const text = argv.slice(2).join(' ').trim(); if (!text) throw new KairosError('kairos memory fix N TEXT'); return post('fix', { id: num(), text }, 'corrected'); }
  if (verb === 'forget') return post('forget', { id: num() }, 'forgotten');
  if (verb === 'pin' || verb === 'unpin') return post('pin', { id: num(), on: verb === 'pin' }, verb === 'pin' ? 'pinned' : 'unpinned');
  if (verb === 'done') return post('done', { id: num() }, 'done');
  if (verb === 'undo') return post('undo', { change: num() }, 'undone');
  if (verb === 'keep') { if (!['new', 'old', 'both'].includes(argv[2])) throw new KairosError('kairos memory keep N new|old|both'); return post('settle', { id: num(), keep: argv[2] }, 'kept'); }
  if (verb === 'skip' || verb === 'unskip') { if (!argv[1]) throw new KairosError(`kairos memory ${verb} CHAT   (its id: kairos chats)`); return post('skip', { chat: argv[1], on: verb === 'skip' }, verb === 'skip' ? 'this chat is kept out' : 'this chat is read again'); }
  if (verb === 'learn') { if (!['on', 'off'].includes(argv[1])) throw new KairosError('kairos memory learn on|off'); return post('learn', { on: argv[1] === 'on' }, argv[1] === 'on' ? 'learns from chats when nothing else runs' : 'does not learn from chats'); }
  if (verb === 'read') return post('read', {}, 'reading the chats');
  if (verb === 'add') {
    const words = [], o = {}; for (let i = 1; i < argv.length; i++) if (argv[i] === '--about') o.subject = argv[++i]; else if (argv[i] === '--due') o.due = argv[++i]; else words.push(argv[i]);
    if (!words.length) throw new KairosError('kairos memory add TEXT [--about NAME] [--due YYYY-MM-DD]');
    return post('add', { ...o, text: words.join(' ') }, 'remembered');
  }
  const v = await api.get('/api/known'), now = v.facts.filter(f => f.state === 'current');
  if (verb === 'you') { const mine = now.filter(f => f.subject === 'You' || f.kind === 'preference'); for (const f of mine) print(line(f, p)); if (!mine.length) print('Nothing about you yet.'); if (v.notes.length) { print(p.bold('Notes the agent saved')); for (const n of v.notes) print(`  ${clean(n.title)}: ${clean(n.text)}`); } return 0; }
  if (verb === 'threads') { const open = now.filter(f => f.kind === 'todo' || f.due).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999')); for (const f of open) print(line(f, p)); if (!open.length) print('Nothing is open.'); return 0; }
  if (verb === 'changes') { for (const c of v.changes.slice(0, 30)) print(`${p.gold(String(c.id).padStart(4))} ${c.undone ? p.dim('undone · ') : ''}${clean(c.what)}: ${clean(c.text)}${c.was ? p.dim(` (before: ${clean(c.was)})`) : ''} ${p.dim(String(c.at).slice(0, 10))}`); if (!v.changes.length) print('No changes yet.'); return 0; }
  const name = argv.slice(1).join(' ').toLowerCase(), about = new Map(); for (const f of v.facts) { if (f.subject === 'You') continue; about.set(f.subject, [...(about.get(f.subject) ?? []), f]); }
  for (const [s, list] of [...about].sort((a, b) => a[0].localeCompare(b[0]))) { if (name && !s.toLowerCase().includes(name)) continue; const cur = list.filter(f => f.state === 'current'); print(`${p.bold(clean(s))} ${p.dim(`${cur.length}`)}`); if (name) for (const f of [...cur, ...list.filter(f => f.state === 'past')]) print(line(f, p)); }
  if (!about.size) print('No pages yet.'); else print(p.dim(`The pages: ${v.folder ?? ''}`));
  return 0;
}
const KNOWN = ['you', 'pages', 'threads', 'changes', 'add', 'fix', 'forget', 'pin', 'unpin', 'done', 'undo', 'keep', 'skip', 'unskip', 'learn', 'read'];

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
  if (KNOWN.includes(verb)) return known(verb, argv, { api, p, print });
  throw new KairosError(`Unknown: kairos memory ${verb}. kairos memory --help`);
}
