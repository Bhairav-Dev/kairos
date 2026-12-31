/** `kairos helpers`: the Helpers switch, online helpers' model and limits, and what they cost (server/helpers-online.mjs). */
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';

export const HELPERS_HELP = p => `${p.bold('kairos helpers')}                         the switch, the online model, the limits and what was spent
  kairos helpers off | local             no helpers · helpers on this computer's model
  kairos helpers online CONNECTION MODEL helpers on one online model (names as in kairos helpers models)
  kairos helpers models                  the connections and their models
  kairos helpers limit JOB DAY           dollars per job and per day (0: no limit)
  kairos helpers price IN [OUT]          dollars per million tokens, for a provider that does not report the cost
  kairos helpers spent                   the last online helper requests and what each cost
  kairos helpers check                   is the online model reachable now`;

const usd = n => `$${Number(n ?? 0).toFixed(Number(n) > 0 && Number(n) < 0.01 ? 4 : 2)}`;
const pick = (list, word) => list.find(x => x.id === word) ?? list.find(x => x.name?.toLowerCase() === String(word).toLowerCase()) ?? list.find(x => x.id.toLowerCase().includes(String(word).toLowerCase()) || x.name?.toLowerCase().includes(String(word).toLowerCase()));

export async function helpersCommand(argv, { api, p, print = t => console.log(t) }) {
  if (argv.includes('--help') || argv.includes('-h')) { print(HELPERS_HELP(p)); return 0; }
  const [verb = 'status', ...rest] = argv;
  const show = v => {
    const s = v.settings;
    const mode = s.mode === 'off' ? 'off' : s.mode === 'local' ? 'on this computer' : `online on ${clean(s.modelId ?? '?')} (${clean(v.connection?.name ?? '?')})`;
    print(`${p.bold('Helpers:')} ${mode}`);
    if (s.mode === 'online') {
      print(`  limits ${usd(s.perJob)} a job · ${usd(s.perDay)} a day · spent today ${usd(v.spent.today)}${v.spent.running.length ? ` · this job ${usd(v.spent.running[0].spent)}` : ''}`);
      print(`  cost ${v.reportsCost && s.priceIn === null ? `reported by ${clean(v.connection?.name ?? '')}` : s.priceIn === null ? p.orange('unknown: set it with kairos helpers price IN OUT') : `${usd(s.priceIn)} in, ${usd(s.priceOut ?? s.priceIn)} out per million tokens`}`);
      print(`  internet ${v.online?.reachable === false ? p.red('no answer: online helpers are off until it answers') : v.online?.reachable ? p.green('answers') : 'not checked yet'}`);
    }
  };
  if (verb === 'status') { show(await api.get('/api/helpers')); return 0; }
  if (verb === 'off' || verb === 'local') { show(await api.patch('/api/helpers', { mode: verb })); return 0; }
  if (verb === 'models') {
    const v = await api.get('/api/helpers');
    if (!v.connections.length) { print('No connections. Add OpenRouter or Experiential Labs in the window: Settings > Models.'); return 0; }
    for (const c of v.connections) { print(p.bold(clean(c.name))); for (const m of c.models) print(`  ${clean(m.id)}${m.name && m.name !== m.id ? p.dim(`  ${clean(m.name)}`) : ''}`); }
    return 0;
  }
  if (verb === 'online') {
    const v = await api.get('/api/helpers');
    const [cWord, mWord] = rest;
    const c = cWord ? pick(v.connections, cWord) : v.connections.find(x => x.id === v.settings.connectionId) ?? v.connections[0];
    if (!c) throw new KairosError('No such connection. kairos helpers models lists them.');
    const m = mWord ? pick(c.models, mWord) : c.models.find(x => x.id === v.settings.modelId) ?? c.models[0];
    if (!m) throw new KairosError(`${c.name} has no such model. kairos helpers models lists them.`);
    show(await api.patch('/api/helpers', { mode: 'online', connectionId: c.id, modelId: m.id }));
    return 0;
  }
  if (verb === 'limit') {
    const [job, dayLimit] = rest.map(Number);
    if (!Number.isFinite(job) || job < 0 || (dayLimit !== undefined && (!Number.isFinite(dayLimit) || dayLimit < 0))) throw new KairosError('kairos helpers limit JOB DAY (dollars, 0 for none)');
    show(await api.patch('/api/helpers', { perJob: job, ...(dayLimit !== undefined ? { perDay: dayLimit } : {}) }));
    return 0;
  }
  if (verb === 'price') {
    const [inP, outP] = rest;
    if (inP === undefined || (inP !== 'none' && !Number.isFinite(Number(inP)))) throw new KairosError('kairos helpers price IN [OUT] (dollars per million tokens; none to clear)');
    show(await api.patch('/api/helpers', inP === 'none' ? { priceIn: null, priceOut: null } : { priceIn: Number(inP), priceOut: outP === undefined ? Number(inP) : Number(outP) }));
    return 0;
  }
  if (verb === 'spent') {
    const v = await api.get('/api/helpers');
    print(`${p.bold('Spent today:')} ${usd(v.spent.today)} of ${usd(v.settings.perDay)}`);
    for (const e of v.recent) print(`  ${p.dim(e.at.slice(5, 16).replace('T', ' '))}  ${clean(e.model).padEnd(28)} ${String(e.tokensIn).padStart(7)} in ${String(e.tokensOut).padStart(6)} out  ${usd(e.cost)}${e.how === 'reported' ? '' : p.dim(` (${e.how})`)}`);
    if (!v.recent.length) print(p.dim('  nothing yet'));
    return 0;
  }
  if (verb === 'check') { show(await api.post('/api/helpers/check', {})); return 0; }
  throw new KairosError(`There is no kairos helpers ${verb}. kairos helpers --help lists them.`);
}
