#!/usr/bin/env node
/** `kairos`: the agent in a terminal, and Kairos's engine tools behind the same command. See docs/TERMINAL.md. */
import '../server/kairos-env.mjs';          // first: Kairos's own folders
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import readline from 'node:readline';
import { findControl, controlEnvironment } from '../server/control-runtime.mjs';
import { KairosError, appPort, appProgram, applyFrame, chatSaver, createApi, historyOf, loadedModelAddress, newChat, openChat, replyMessage, startApp, userMessage } from './api.mjs';
import { BANNER, clean, markdownWriter, palette, summary, toolLine } from './render.mjs';
import { todoCommand } from './todo.mjs';
import { libraryCommand } from './library.mjs';
import { sideCommand } from './side.mjs';
import { vaultCommand } from './vault.mjs';
import { talkCommand, voiceCommand, VOICE_HELP } from './talk.mjs';
import { helpersCommand } from './helpers.mjs';
import { artifactsCommand } from './artifacts.mjs';
import { mediaCommand } from './media.mjs';
import { recallCommand, memoryCommand } from './memory.mjs';

const HOST_DIR = resolve(import.meta.dirname, '..');
/** Commands of the engine tools (Strata's Terminal). `code` is left out: it was never finished there, and plain `kairos` is the agent. */
export const ENGINE_COMMANDS = ['serve', 'profile', 'doctor', 'components', 'scan', 'downloads', 'models', 'drafting', 'topo', 'engine', 'runtime', 'ops', 'bench', 'timeskip', 'tune', 'presets', 'launch', 'connect', 'status', 'monitor', 'logs', 'connection', 'config'];
/** Those that look at a running model: they follow the one the app has loaded, unless another server is named. */
const WATCHING = ['status', 'monitor', 'logs'];
export const MODES = { ask: 'manual', read: 'plan', auto: 'bypass', chat: 'chat' };
const MODE_WORDS = { manual: 'ask first', plan: 'read only', bypass: 'auto', chat: 'chat only' };
export const EFFORTS = ['off', 'low', 'medium', 'high', 'max'];

const HELP = p => `${BANNER(p)}  your local agent, in the terminal

${p.bold('Use')}
  kairos                     talk to the agent in this folder
  kairos "fix the failing test"   do one task, print the answer, exit
  git diff | kairos "review this"  a pipe is read as part of the task
  kairos -c                  go on with the last chat     kairos -r ID   a certain chat
  kairos chats               list your chats (the window shows the same ones)
  kairos todo                jobs it works through alone: add, start, answer (kairos todo --help)

${p.bold('Options')}
  --mode ask|read|auto|chat  ask before changes (usual) · only read · never ask · no tools
  --effort ${EFFORTS.join('|')}   how long it thinks
  --auto-think               think less after steps that worked (--no-auto-think: off)
  --dir FOLDER               work in another folder

${p.bold('Engine tools')}
  kairos models list         installed models        kairos monitor    live speed and memory
  kairos library             your model folders, and Hugging Face (kairos library --help)
  kairos vault               secrets the agent uses by name, never sees
  kairos talk                a spoken conversation (kairos voice: set it up, voices)
  kairos helpers             helpers: off, on this computer, or online with limits on money
  kairos artifacts           the library of kept pages and tables, with versions, and the dashboard
  kairos media FILE          image and video tools, no AI model: resize, crop, convert, trim, GIF, stills, sound
  kairos limit [N|none]      how many conversations may work at once (others wait their turn)
  kairos power               the graphics card's power limit, and whether the computer holds it back
  kairos recall WORDS        search everything said in earlier chats (kairos memory: setup, status)
  kairos changes             what the agent changed here; undo a turn   kairos activity · kairos apps
  kairos doctor              check the engine        kairos launch     guided start
  kairos tools               all of them             kairos TOOL --help

${p.bold('While talking')}  /help`;

const CHAT_HELP = p => `${p.bold('In this chat')}
  ${p.gold('/edit')}  or Ctrl+G    write the message in your editor ($EDITOR, else vim, else notepad)
  ${p.gold('/mode')} ask|read|auto|chat     ${p.gold('/effort')} ${EFFORTS.join('|')}     ${p.gold('/auto')} on|off  auto thinking
  ${p.gold('/folder')} PATH   ${p.gold('/new')}   ${p.gold('/chats')}   ${p.gold('/resume')} N   ${p.gold('/copy')} last answer
  ${p.gold('/load')}  load the model        ${p.gold('/status')}       ${p.gold('/quit')}
${p.bold('For the agent')}
  ${p.gold('/plan')} TASK   write a plan first      ${p.gold('/goal')} TASK   keep working until it is done
  ${p.gold('/research')} TOPIC   search the web     ${p.gold('/compact')}      shorten the history
Ctrl+C stops an answer; twice quits. End a line with \\ to write another.`;

export function parseArgs(argv) {
  const out = { mode: null, effort: null, autoThink: null, dir: null, resume: null, last: false, help: false, version: false, task: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new KairosError(`${a} needs a value.`); return v; };
    if (a === '--') { out.task.push(...argv.slice(i + 1)); break; }
    else if (a === '-h' || a === '--help') out.help = true;
    else if (a === '-V' || a === '--version') out.version = true;
    else if (a === '-c' || a === '--continue') out.last = true;
    else if (a === '-r' || a === '--resume') out.resume = value();
    else if (a === '--mode') { const v = value(); out.mode = MODES[v]; if (!out.mode) throw new KairosError(`--mode is one of ${Object.keys(MODES).join(', ')}.`); }
    else if (a === '--effort') { const v = value(); if (!EFFORTS.includes(v)) throw new KairosError(`--effort is one of ${EFFORTS.join(', ')}.`); out.effort = v; }
    else if (a === '--auto-think') out.autoThink = true;   // Kairos: Auto thinking (server/agent/llm-shape.mjs)
    else if (a === '--no-auto-think') out.autoThink = false;
    else if (a === '--dir') out.dir = value();
    else if (a.startsWith('-') && a.length > 1) throw new KairosError(`Unknown option ${a}. kairos --help lists them.`);
    else out.task.push(a);
  }
  return out;
}

async function engineTool(args) {
  const control = findControl({ hostDir: HOST_DIR });
  if (!control) throw new KairosError('The engine tools are not beside this copy of Kairos. Use the installed app (docs/DESKTOP.md).');
  // Typed by a person, a download is meant: only then is the switch off that keeps starting and serving from downloading anything.
  const env = controlEnvironment(control, { acquire: args[0] === 'downloads' });
  if (args[0] === 'downloads') delete env.STRATA_EXIT_WITH_PARENT;   // it goes on when this command is done
  const watching = WATCHING.includes(args[0]) && !args.some(a => /^(--url|--connection|--help|-h)(=|$)/.test(a));
  const loaded = watching ? await loadedModelAddress(createApi({ base: `http://127.0.0.1:${appPort()}` })) : null;
  if (loaded) Object.assign(env, loaded);
  const run = spawnSync(control.python, ['-B', join(import.meta.dirname, 'engine_tools.py'), control.dir, ...args], { stdio: 'inherit', env });
  if (watching && !loaded && run.status === 3 && process.stderr.isTTY) console.error('No model is loaded. Start one with `kairos` and /load, or in the Kairos window.');
  return run.status ?? 1;
}

function editorCommand(env = process.env) {
  if (env.VISUAL || env.EDITOR) return env.VISUAL || env.EDITOR;
  const found = spawnSync('where.exe', ['vim'], { encoding: 'utf8' });
  return found.status === 0 ? 'vim' : 'notepad';
}
function editText(text) {
  const dir = mkdtempSync(join(tmpdir(), 'kairos-message-'));
  const file = join(dir, 'message.md');
  try {
    writeFileSync(file, text);
    const run = spawnSync(`${editorCommand()} "${file}"`, { stdio: 'inherit', shell: true });
    if (run.status !== 0) return null;
    return readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trim();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Everything a chat in the terminal needs; `io` is the screen and the keyboard, so a test can stand in for both. */
export function createSession({ api, io, p, chat, mode = 'manual', effort = 'high', autoThink = false, interactive = true }) {
  const save = chatSaver(api);
  let abort = null;
  const session = {
    chat, mode, effort, autoThink,
    get busy() { return abort !== null; },
    async stop() { if (abort) { try { await api.post('/api/chat/stop', { sessionId: session.chat.id }); } catch { abort?.abort(); } } },
    async turn(text, { voice = false, onText = null } = {}) {
      const current = session.chat;
      const history = historyOf(current);
      if (current.defaultTitle) { current.title = text.replace(/\s+/g, ' ').slice(0, 60); current.defaultTitle = false; }
      const reply = replyMessage();
      current.messages.push(userMessage(text));
      current.preferences = { ...current.preferences, mode: session.mode, thinking: session.effort, autoThink: session.autoThink };
      await save(current);
      const out = markdownWriter(io.write, p);
      const shown = new Map(), asked = new Set();
      let thinking = false, spoke = false;
      const breakThought = () => { if (thinking) { io.status(''); thinking = false; } };
      abort = new AbortController();
      try {
        await api.stream({ sessionId: current.id, message: text, history, mode: session.mode, thinking: session.effort, autoThink: session.autoThink, ...(voice ? { voice: true } : {}) }, async frame => {
          applyFrame(reply, current, frame);
          if (frame.type === 'delta') { breakThought(); io.status(''); if (!spoke) { io.write('\n'); spoke = true; } out.push(frame.text ?? ''); onText?.(reply.content ?? '', false); }
          else if (frame.type === 'reasoning') { thinking = true; io.status(p.dim(`thinking… ${clean(reply.reasoning).replace(/\s+/g, ' ').slice(-70)}`)); }
          else if (frame.type === 'status' && frame.text && !spoke) io.status(p.dim(clean(frame.text)));
          else if (frame.type === 'notice') { io.status(''); io.write(p.dim(`  ${clean(frame.message ?? '')}`) + '\n'); }
          else if (frame.type === 'memory-recall' && Array.isArray(frame.items) && frame.items.length) { io.status(''); io.write(p.dim(`  remembered from ${[...new Set(frame.items.map(i => `"${clean(i.title ?? 'untitled').slice(0, 40)}" (${String(i.at ?? '').slice(0, 10)})`))].join(', ')}`) + '\n'); }
          else if (frame.type === 'agent-tool' && frame.tool?.id) {
            const tool = reply.tools.find(t => t.id === frame.tool.id);
            breakThought();
            if (tool.state === 'proposed' && !asked.has(tool.id)) {
              asked.add(tool.id); out.end(); io.status('');
              io.write(`\n${p.gold('Kairos wants to:')} ${tool.effect ? p.bold(clean(tool.effect)) : `${clean(tool.verb ?? tool.name)}${tool.target ? ` ${p.bold(clean(tool.target))}` : ''}`}\n`);
              if (tool.preview) for (const l of clean(tool.preview).split('\n').slice(0, 24)) io.write(`${p.dim('  │')} ${l.startsWith('+') ? p.green(l) : l.startsWith('-') ? p.red(l) : l}\n`);
              // nobody is there to ask in a one-shot run: a change is never made without a yes
              const yes = interactive && /^(y|yes)$/i.test((await io.ask(`${p.gold('Allow?')} ${p.dim('[y/N]')} `)).trim());
              if (!interactive) io.write(p.dim('  Not allowed: run with --mode auto to let it make changes.') + '\n');
              await api.post('/api/chat/approval', { sessionId: current.id, toolId: tool.id, decision: yes ? 'approve' : 'deny' }).catch(e => io.write(p.red(`  ${e.message}`) + '\n'));
            } else if (['done', 'error', 'denied'].includes(tool.state) && shown.get(tool.id) !== tool.state) {
              shown.set(tool.id, tool.state); out.end(); io.status(''); io.write(toolLine(tool, p) + '\n');
            } else if (tool.state === 'running') io.status(toolLine(tool, p).trim());
          } else if (frame.type === 'agent-question') {
            out.end(); io.status('');
            const answers = [];
            for (const q of Array.isArray(frame.questions) ? frame.questions : []) {
              if (!interactive) break;
              io.write(`\n${p.gold('?')} ${p.bold(clean(q.question))}\n`);
              const options = Array.isArray(q.options) ? q.options : [];
              options.forEach((o, i) => io.write(`  ${p.gold(i + 1)} ${clean(o.label)}${o.description ? p.dim(`  ${clean(o.description)}`) : ''}\n`));
              const said = (await io.ask(p.dim(options.length ? 'number, or your own answer: ' : 'your answer: '))).trim();
              const picked = said.split(/[\s,]+/).map(n => options[Number(n) - 1]?.label);
              answers.push(options.length && said && picked.every(Boolean) ? { id: q.id, selected: picked } : { id: q.id, selected: [], custom: said });
            }
            await api.post('/api/chat/answer', { sessionId: current.id, callId: frame.callId, ...(interactive ? { answers } : { skip: true }) }).catch(e => io.write(p.red(`  ${e.message}`) + '\n'));
          } else if (frame.type === 'error') { out.end(); io.status(''); io.write(`${p.red('✗')} ${clean(frame.message ?? 'The answer stopped.')}\n`); }
        }, abort.signal);
      } finally { abort = null; out.end(); io.status(''); }
      onText?.(reply.content ?? '', true);
      for (const t of reply.tools ?? []) if (['proposed', 'running', 'approved'].includes(t.state)) t.state = 'error';
      current.messages.push(reply);
      await save(current);
      const line = summary(reply, p);
      if (line) io.write(`\n${line}\n`);
      return reply;
    },
  };
  return session;
}

/** `kairos limit [N|none]`: how many conversations may work at once (server/conversation-limit.mjs). */
export async function limitCommand(argv, { api, p, print = t => console.log(t) }) {
  const show = v => print(`${p.bold('Conversations at once:')} ${v.limit ?? 'no limit'} ${p.dim(`· now ${v.running} working, ${v.waiting} waiting`)}`);
  if (!argv.length) { show(await api.get('/api/agent/conversation-limit')); return 0; }
  const word = argv[0].toLowerCase();
  const max = word === 'none' || word === 'off' || word === '0' ? null : Number(word);
  if (max !== null && !Number.isInteger(max)) throw new KairosError('kairos limit N  (1, 2, 3, 4, 6 or 8)  ·  kairos limit none');
  show(await api.post('/api/agent/conversation-limit', { max }));
  return 0;
}

/** `kairos power`: the graphics card's power limit now against its own, and the warning the window shows when the computer holds
 *  it far below (server/power-held.mjs). The first ask starts the host's readings, so it asks again a moment later. */
export async function powerCommand(argv, { api, p, print = t => console.log(t), wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  if (argv.length) throw new KairosError('kairos power  (no options)');
  let hw = (await api.get('/api/monitor')).hardware ?? {};
  if (!(hw.gpus ?? []).some(g => typeof g.powerLimitW === 'number')) { await wait(2500); hw = (await api.get('/api/monitor')).hardware ?? {}; }
  const cards = (hw.gpus ?? []).filter(g => typeof g.powerLimitW === 'number' || typeof g.powerDefaultW === 'number');
  if (!cards.length) { print('No graphics card reports its power limit here (NVIDIA cards do, through nvidia-smi).'); return 0; }
  for (const g of cards) {
    const now = typeof g.powerLimitW === 'number' ? `${Math.round(g.powerLimitW)} W` : 'unknown', own = typeof g.powerDefaultW === 'number' ? `${Math.round(g.powerDefaultW)} W` : 'unknown';
    print(`${p.bold('Graphics card power:')} ${now} allowed now, ${own} its own limit${typeof g.powerW === 'number' ? p.dim(` · drawing ${Math.round(g.powerW)} W`) : ''}`);
  }
  print(hw.powerHeld ? p.orange(hw.powerHeld.text) : p.dim('Not held back.'));
  return hw.powerHeld ? 1 : 0;
}

/* ---- the program ---- */
async function ensureModel(api, io, p, interactive) {
  const state = await api.get('/api/native');
  if (state.instances?.length) return true;
  const ready = (state.installed?.models ?? []).filter(m => m.ready);
  if (!ready.length) { io.write(`${p.orange('No model is installed.')} Open Kairos > Models, or see docs/DESKTOP.md.\n`); return false; }
  const model = ready[0];
  if (interactive && !/^(|y|yes)$/i.test((await io.ask(`No model is loaded. Load ${p.bold(model.model)} now? ${p.dim('It needs about 10 GB of memory and the graphics card. [Y/n]')} `)).trim())) return false;
  const job = await api.post('/api/native/operations', { kind: 'load', args: { model: model.model, multiple: false, ...(model.visionEnabled ? { vision: model.visionDevice ?? 'yes' } : {}) } });
  for (;;) {
    await new Promise(r => setTimeout(r, 700));
    const now = await api.get('/api/native');
    if (now.instances?.length && now.instances.some(i => i.ready !== false && i.state !== 'starting')) { io.status(''); io.write(`${p.green('✓')} ${model.model} is loaded\n`); return true; }
    const mine = (now.jobs ?? []).find(j => j.id === job.id);
    if (mine?.state === 'error' || mine?.state === 'cancelled') { io.status(''); io.write(`${p.red('✗')} ${clean(mine.error ?? 'The model did not load.')}\n`); return false; }
    io.status(p.dim(`loading ${model.model}… ${clean(mine?.summary ?? '').slice(0, 80)}`));
  }
}

const ago = at => { const m = Math.max(0, (Date.now() - Date.parse(at)) / 60_000); return m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
async function listChats(api) {
  const listed = await api.get('/api/chats');
  return (listed.chats ?? []).sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')));
}

async function main(argv) {
  const color = !process.env.NO_COLOR && process.stdout.isTTY === true;
  const p = palette(color);
  if (argv[0] === 'tools') return engineTool(['--help']);
  if (argv[0] === 'code') throw new KairosError('Just run `kairos`: that is the agent.');
  if (ENGINE_COMMANDS.includes(argv[0])) return engineTool(argv);
  const listing = argv[0] === 'chats' && argv.length === 1, todo = argv[0] === 'todo', library = argv[0] === 'library', side = ['changes', 'activity', 'apps'].includes(argv[0]), vaultWord = argv[0] === 'vault', voiceWord = argv[0] === 'voice', talkWord = argv[0] === 'talk', helpersWord = argv[0] === 'helpers', artifactsWord = argv[0] === 'artifacts', mediaWord = argv[0] === 'media', limitWord = argv[0] === 'limit', powerWord = argv[0] === 'power', recallWord = argv[0] === 'recall', memoryWord = argv[0] === 'memory';
  let options = parseArgs(listing || todo || library || side || vaultWord || voiceWord || talkWord || helpersWord || artifactsWord || mediaWord || limitWord || powerWord || recallWord || memoryWord ? [] : argv);
  if (options.help) { console.log(HELP(p)); return 0; }
  if (options.version) { console.log(`Kairos ${JSON.parse(readFileSync(join(HOST_DIR, 'package.json'), 'utf8')).version}`); return 0; }

  const terminal = process.stdin.isTTY === true && process.stdout.isTTY === true, interactive = terminal && !options.task.length && !listing;
  const folder = resolve(options.dir ?? process.cwd());
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new KairosError(`There is no folder ${folder}.`);
  // A one-shot answer goes to stdout alone, so it can be piped; what happens on the way goes to stderr.
  const aside = interactive ? process.stdout : process.stderr;
  let statusShown = false;
  const io = {
    write: t => process.stdout.write(t),
    status: t => { if (!aside.isTTY) return; if (statusShown) aside.write('\r\x1b[2K'); statusShown = Boolean(t); if (t) aside.write(t.slice(0, (aside.columns ?? 100) + 24)); },
    ask: async () => '',
  };

  const api = createApi({ base: `http://127.0.0.1:${appPort()}` });
  if (!await api.up()) {
    const exe = appProgram(HOST_DIR);
    if (!exe) throw new KairosError('Kairos is not running. Open the app, then run this again.');
    io.status(p.dim('opening Kairos…'));
    if (!await startApp(exe, api)) throw new KairosError('Kairos did not start in time. Open it from the Start menu and try again.');
    io.status('');
  }
  if (listing) {
    const rows = await listChats(api);
    for (const c of rows.slice(0, 40)) console.log(`${p.gold(c.id.padEnd(16))} ${p.dim(ago(c.updatedAt).padStart(4))}  ${clean(c.title ?? '')}`);
    if (!rows.length) console.log('No chats yet.');
    return 0;
  }

  if (vaultWord) return vaultCommand(argv.slice(1), { api, p });
  if (mediaWord) return mediaCommand(argv.slice(1), { api, p, folder });
  if (limitWord) return limitCommand(argv.slice(1), { api, p });
  if (powerWord) return powerCommand(argv.slice(1), { api, p });
  if (recallWord) return recallCommand(argv.slice(1), { api, p });
  if (memoryWord) {
    const typed = text => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(text, a => { rl.close(); r(a); }); });
    return memoryCommand(argv.slice(1), { api, p, io: { status: io.status, ask: terminal ? typed : null } });
  }
  if (helpersWord) return helpersCommand(argv.slice(1), { api, p });
  if (artifactsWord) {
    const typed = text => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(text, a => { rl.close(); r(a); }); });
    return artifactsCommand(argv.slice(1), { api, p, ask: typed });
  }
  if (voiceWord) {
    const typed = text => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(text, a => { rl.close(); r(a); }); });
    return voiceCommand(argv.slice(1), { api, p, base: `http://127.0.0.1:${appPort()}`, ask: typed, status: io.status });
  }
  if (side) {
    const typed = text => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(text, a => { rl.close(); r(a); }); });
    return sideCommand(argv[0], argv.slice(1), { api, p, folder, ask: typed, interactive: terminal });
  }
  if (library) {
    const typed = text => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(text, a => { rl.close(); r(a); }); });
    return libraryCommand(argv.slice(1), { api, p, folder, ask: typed, interactive: terminal, width: process.stdout.columns ?? 110 });
  }
  if (todo) {
    const once = text => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(text, a => { rl.close(); r(a); }); });
    const code = await todoCommand(argv.slice(1), {
      api, p, folder, edit: editText, ask: once, interactive: terminal, width: process.stdout.columns ?? 100,
      ensureModel: () => ensureModel(api, { ...io, ask: once }, p, terminal),
      piped: async () => { if (process.stdin.isTTY) return ''; let t = ''; for await (const chunk of process.stdin) t += chunk; return t; },
      openChat: async id => { options = { ...options, resume: id }; return null; },
    });
    if (code !== null) return code;
  }

  let chat = null;
  if (options.resume || options.last) {
    const id = options.resume ?? (await listChats(api))[0]?.id;
    if (!id) throw new KairosError('There is no chat to go on with.');
    chat = await openChat(api, id);
  }
  const mode = options.mode ?? (chat?.preferences?.mode && MODE_WORDS[chat.preferences.mode] ? chat.preferences.mode : 'manual');
  const effort = options.effort ?? chat?.preferences?.thinking ?? 'high';
  const autoThink = options.autoThink ?? chat?.preferences?.autoThink ?? false;
  const fresh = async where => { const c = newChat({ folder: where, preferences: { mode, thinking: effort, autoThink } }); await api.post('/api/chat/folder', { sessionId: c.id, path: where }); return c; };
  chat ??= await fresh(folder);

  if (talkWord) {
    if (argv.includes('--help') || argv.includes('-h')) { console.log(VOICE_HELP(p)); return 0; }
    const typed = text => new Promise(r => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(text, a => { rl.close(); r(a); }); });
    if (!await ensureModel(api, { ...io, ask: typed }, p, terminal)) return 1;
    const session = createSession({ api, p, chat, mode, effort, autoThink, interactive: terminal, io: { ...io, ask: typed } });
    return talkCommand(argv.slice(1), { api, p, base: `http://127.0.0.1:${appPort()}`, session, io: { ...io, ask: typed } });
  }

  if (!interactive) {
    let task = options.task.join(' ').trim();
    if (!process.stdin.isTTY) { let piped = ''; for await (const chunk of process.stdin) piped += chunk; if (piped.trim()) task = task ? `${task}\n\n\`\`\`\n${piped.trim()}\n\`\`\`` : piped.trim(); }
    if (!task) { console.log(HELP(p)); return 0; }
    if (!await ensureModel(api, { ...io, write: t => process.stderr.write(t) }, p, false)) return 1;
    const session = createSession({ api, p, chat, mode, effort, autoThink, interactive: false, io });
    process.on('SIGINT', () => { void session.stop(); });
    const reply = await session.turn(task);
    return reply.error ? 1 : 0;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, historySize: 500, removeHistoryDuplicates: true, completer: line => {
    const words = ['/help', '/edit', '/mode ', '/effort ', '/auto', '/folder ', '/new', '/chats', '/resume ', '/copy', '/load', '/status', '/quit', '/plan ', '/goal ', '/research ', '/compact'];
    const hits = words.filter(w => w.startsWith(line)); return [line.startsWith('/') ? hits : [], line];
  } });
  let closed = false;
  rl.on('close', () => { closed = true; });
  const question = text => new Promise(r => { if (closed) return r(null); rl.question(text, r); rl.once('close', () => r(null)); });
  io.ask = async text => (await question(text)) ?? '';
  const session = createSession({ api, io, p, chat, mode, effort, autoThink });
  let armed = 0;
  rl.on('SIGINT', () => {
    if (session.busy) { io.status(p.dim('stopping…')); void session.stop(); return; }
    if (Date.now() - armed < 1500) { rl.close(); return; }
    armed = Date.now(); process.stdout.write(`\n${p.dim('Ctrl+C again to quit')}\n`); rl.prompt(true);
  });
  // Ctrl+G: the line so far opens in the editor and comes back as the message, ready to send
  const edit = text => { rl.pause(); if (process.stdin.isTTY) process.stdin.setRawMode(false); const written = editText(text); if (process.stdin.isTTY) process.stdin.setRawMode(true); rl.resume(); return written; };
  let written = null;
  process.stdin.on('keypress', (_, key) => {
    if (!key?.ctrl || key.name !== 'g' || session.busy) return;
    const text = edit(rl.line);
    if (text) { written = text; rl.write(null, { ctrl: true, name: 'u' }); rl.write('\n'); }
  });

  console.log(`\n${BANNER(p)}  ${p.dim(folder)}\n${p.dim(`${MODE_WORDS[session.mode]} · thinking ${session.effort} · /help`)}\n`);
  if (chat.messages.length) { const last = chat.messages.at(-1); console.log(`${p.dim(`Going on with “${clean(chat.title)}”`)}\n`); if (last.role === 'assistant') { const w = markdownWriter(io.write, p); w.push(last.content.slice(-1200)); w.end(); console.log(''); } }
  let rows = [];
  while (!closed) {
    let text = await question(`${p.gold('❯')} `);
    if (text === null) break;
    while (text.endsWith('\\') && !closed) text = `${text.slice(0, -1)}\n${(await question(p.dim('… '))) ?? ''}`;
    if (written !== null) { text = written; written = null; console.log(p.dim(text.split('\n').map(l => `  ${l}`).join('\n'))); }
    text = text.trim();
    if (!text) continue;
    const [word, ...more] = text.split(/\s+/); const rest = more.join(' ');
    try {
      if (word === '/quit' || word === '/exit' || text === ':q') break;
      else if (word === '/help') console.log(CHAT_HELP(p));
      else if (word === '/edit') { const t = edit(rest); if (t) { console.log(p.dim(t)); if (await ensureModel(api, io, p, true)) await session.turn(t); } }
      else if (word === '/mode') { if (!MODES[rest]) console.log(p.dim(`now ${MODE_WORDS[session.mode]} · choose ${Object.keys(MODES).join(', ')}`)); else { session.mode = MODES[rest]; console.log(p.dim(MODE_WORDS[session.mode])); } }
      else if (word === '/auto') { session.autoThink = rest === 'on' ? true : rest === 'off' ? false : !session.autoThink; console.log(p.dim(`auto thinking ${session.autoThink ? 'on: less thinking after steps that worked' : 'off'}`)); }
      else if (word === '/effort') { if (!EFFORTS.includes(rest)) console.log(p.dim(`now ${session.effort} · choose ${EFFORTS.join(', ')}`)); else { session.effort = rest; console.log(p.dim(`thinking ${rest}`)); } }
      else if (word === '/folder') { if (!rest) console.log(p.dim(session.chat.workspace)); else { const to = resolve(session.chat.workspace, rest); await api.post('/api/chat/folder', { sessionId: session.chat.id, path: to }); session.chat.workspace = to; console.log(p.dim(to)); } }
      else if (word === '/new') { session.chat = await fresh(session.chat.workspace ?? folder); console.log(p.dim('new chat')); }
      else if (word === '/chats') { rows = (await listChats(api)).slice(0, 15); rows.forEach((c, i) => console.log(`${p.gold(String(i + 1).padStart(3))} ${p.dim(ago(c.updatedAt).padStart(4))}  ${clean(c.title ?? '')}`)); console.log(p.dim('/resume N opens one')); }
      else if (word === '/resume') { const id = rows[Number(rest) - 1]?.id ?? rest; if (!id) console.log(p.dim('/chats first, then /resume N')); else { session.chat = await openChat(api, id); console.log(p.dim(`“${clean(session.chat.title)}”, ${session.chat.messages.length} messages`)); } }
      else if (word === '/copy') { const last = session.chat.messages.findLast(m => m.role === 'assistant'); if (last) { spawnSync('clip.exe', { input: Buffer.from(`﻿${last.content}`, 'utf16le') }); console.log(p.dim('copied')); } }
      else if (word === '/load') await ensureModel(api, io, p, true);
      else if (word === '/status') { const s = await api.get('/api/native'); const i = s.instances?.[0]; console.log(p.dim(`${i ? `model ${i.label ?? i.model}` : 'no model loaded'} · ${MODE_WORDS[session.mode]} · thinking ${session.effort} · ${session.chat.workspace}`)); }
      else if (word.startsWith('/') && !['/plan', '/goal', '/research', '/compact'].includes(word)) console.log(`${p.orange(`There is no ${word}.`)} /help lists the commands.`);
      else if (await ensureModel(api, io, p, true)) { await session.turn(text); console.log(''); }
    } catch (e) { io.status(''); console.log(`${p.red('✗')} ${e.message}`); }
  }
  rl.close();
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; if (process.stdin.isTTY) process.stdin.unref?.(); },
    e => { console.error(e instanceof KairosError ? `kairos: ${e.message}` : e); process.exitCode = 1; });
}
