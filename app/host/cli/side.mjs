/** `kairos changes`, `kairos activity` and `kairos apps`: the side panel's Changes, Activity and the project's apps, for the folder you are in. */
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';

export const SIDE_HELP = p => `${p.bold('kairos changes')}                 what the agent changed here, turn by turn
  kairos changes N                 the diff of turn N        kairos changes undo N [FILE…]   take it back
${p.bold('kairos activity')}                what the agent did lately  --refused  --asked
  kairos activity runs             its runs                  kairos activity run N            one run, step by step
${p.bold('kairos apps')}                    this project's apps (.claude/launch.json)
  kairos apps start NAME · stop NAME · log NAME
The browser and the terminal of the side panel are in the window (Ctrl+J).`;

const ago = at => { const m = Math.round((Date.now() - Date.parse(at)) / 60_000); return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
const OUT = { done: 'did', failed: 'failed', refused: 'REFUSED', asks: 'asked you', allowed: 'allowed', running: 'doing' };

export async function sideCommand(word, argv, { api, p, folder, ask, interactive, print = t => console.log(t) }) {
  const q = `folder=${encodeURIComponent(folder)}`, flags = new Set(argv.filter(a => a.startsWith('--'))), words = argv.filter(a => !a.startsWith('--'));
  if (flags.has('--help') || words[0] === 'help') { print(SIDE_HELP(p)); return 0; }
  if (word === 'changes') {
    const data = await api.get(`/api/side/changes?${q}&all=1`), pick = n => { const pt = data.points[Number(n) - 1]; if (!pt) throw new KairosError(`There is no turn ${n}. kairos changes lists them.`); return pt; };
    if (!words.length) {
      if (data.why) print(p.orange(clean(data.why)));
      data.points.forEach((pt, i) => print(`${p.gold(String(i + 1).padStart(3))} ${p.dim(ago(pt.at).padStart(4))}  ${clean(pt.title ?? 'a turn')}${pt.undone ? p.dim('  (taken back)') : ''}\n${pt.files.map(f => `       ${f.change === 'added' ? p.green('+') : f.change === 'deleted' ? p.red('-') : p.gold('~')} ${clean(f.path)}${f.binary ? p.dim(' binary') : p.dim(` +${f.added ?? 0} -${f.removed ?? 0}`)}`).join('\n')}`));
      if (!data.points.length && !data.why) print('The agent changed nothing here yet.');
      if (data.git?.length) print(p.dim(`\n${data.git.length} files not committed in git`));
      return 0;
    }
    if (words[0] === 'undo') {
      const pt = pick(words[1]), files = words.slice(2).length ? words.slice(2) : null;
      let r = await api.post(`/api/side/changes/${pt.id}/undo`, { ...{ folder }, files });
      if (r.ask) {
        print(p.orange(`These changed again since: ${r.ask.join(', ')}`));
        if (!interactive || !/^(y|yes)$/i.test((await ask(`Take back anyway? An undo point of now is kept first. ${p.dim('[y/N]')} `)).trim())) return 0;
        r = await api.post(`/api/side/changes/${pt.id}/undo`, { folder, files, anyway: true });
      }
      print(`${p.green('✓')} ${r.files} files are as they were. kairos changes shows the new undo point.`); return 0;
    }
    const pt = pick(words[0]);
    for (const f of pt.files) { const { diff } = await api.get(`/api/side/changes/${pt.id}?${q}&file=${encodeURIComponent(f.path)}`); print(diff.split('\n').map(l => (l.startsWith('+') ? p.green(l) : l.startsWith('-') ? p.red(l) : l.startsWith('@@') ? p.gold(l) : p.dim(l))).join('\n')); }
    return 0;
  }
  if (word === 'activity') {
    if (words[0] === 'runs' || words[0] === 'run') {
      const { runs } = await api.get('/api/side/runs');
      if (words[0] === 'runs' || !words[1]) { runs.forEach((r, i) => print(`${p.gold(String(i + 1).padStart(3))} ${p.dim(ago(r.startedAt).padStart(4))}  ${clean(r.title)}${p.dim(`  ${r.steps} steps${r.refused ? `, ${r.refused} refused` : ''}${r.undo ? `, ${r.undo.files} files` : ''}${r.live ? ', running' : ''}`)}`)); return 0; }
      const r = runs[Number(words[1]) - 1]; if (!r) throw new KairosError(`There is no run ${words[1]}.`);
      const full = await api.get(`/api/side/runs/${r.id}`);
      print(`${p.bold(clean(full.title))}  ${p.dim(`${full.mode} · ${new Date(full.startedAt).toLocaleString()}`)}`);
      for (const s of full.steps) print(`${p.dim(`${String(Math.round(s.at / 1000)).padStart(5)} s`)}  ${s.outcome === 'refused' ? p.red(OUT[s.outcome]) : p.dim(OUT[s.outcome] ?? s.outcome)}  ${clean(s.what)}${s.by ? p.dim(` · by ${s.by === 'you' ? 'you' : 'the rules'}`) : ''}${s.why ? p.dim(` · ${clean(s.why)}`) : ''}`);
      return 0;
    }
    const { feed } = await api.get(`/api/side/feed?days=7${flags.has('--refused') ? '&only=refused' : flags.has('--asked') ? '&only=asked' : ''}`);
    for (const f of feed.slice(0, 60)) print(`${p.dim(ago(f.t).padStart(4))}  ${f.outcome === 'refused' ? p.red(OUT[f.outcome]) : p.dim((OUT[f.outcome] ?? f.outcome).padEnd(9))}  ${clean(f.what)}${f.why ? p.dim(` · ${clean(f.why)}`) : ''}${p.dim(`  (${clean(f.chat).slice(0, 40)})`)}`);
    if (!feed.length) print('Nothing yet.'); return 0;
  }
  if (word === 'apps') {
    const [verb, ...name] = words, n = name.join(' ');
    if (verb === 'log') { print((await api.get(`/api/side/apps/log?${q}&name=${encodeURIComponent(n)}`)).log || 'Nothing yet.'); return 0; }
    const data = verb === 'start' || verb === 'stop' ? await api.post(`/api/side/apps/${verb}`, { folder, name: n }) : await api.get(`/api/side/apps?${q}`);
    if (!data.file) { print('This project has no .claude/launch.json.'); return 0; }
    if (data.problem) print(p.orange(data.problem));
    for (const a of data.apps) print(`${a.state === 'running' || a.state === 'elsewhere' ? p.green('●') : a.state === 'starting' ? p.gold('◐') : a.state === 'failed' ? p.red('●') : p.dim('○')} ${clean(a.name).padEnd(20)} ${p.dim([a.state, a.url, a.command].filter(Boolean).join('  '))}`);
    return 0;
  }
  throw new KairosError(`There is no kairos ${word}.`);
}
