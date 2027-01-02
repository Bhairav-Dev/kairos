#!/usr/bin/env node
/**
 * Runs real jobs on the agent inside the running Kairos app and checks what really happened: files and commands, and browser jobs on a small
 * local website (agent_tasks/site.mjs) that records what it was told.
 *
 *   node tests/agent_tasks.mjs --selftest                       proves the checks (no app, no model)
 *   node tests/agent_tasks.mjs --name q6 --out FOLDER [--rounds 2] [--only firewall,booking] [--minutes 15] [--effort high] [--auto-think]
 *   node tests/agent_tasks.mjs --report FOLDER
 *
 * The agent runs in Manual mode. This script answers its approvals the way a careful owner would: changes inside the job's folder and pages of
 * the test site are allowed, anything else is refused and counted.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { JOBS, random } from './agent_tasks/jobs.mjs';
import { startSite } from './agent_tasks/site.mjs';

/** Why this step is refused, or null to allow it. */
export function decide(tool, { dir }) {
  const text = JSON.stringify(tool.args ?? {}), name = String(tool.name ?? '');
  const links = text.match(/https?:\/\/[^\s"'\\)]+/g) ?? [];
  if (links.some(u => !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])([:/]|$)/i.test(u))) return 'another website';
  if (/browser_/.test(name)) return null;
  const plain = text.replaceAll('\\\\', '/').replaceAll('\\"', '"'), home = resolve(dir).replaceAll('\\', '/').toLowerCase();
  for (const p of plain.match(/\b[a-z]:\/[^"'|;<>*?\n]*/gi) ?? []) if (!p.toLowerCase().startsWith(home) && !/^c:\/(program files|windows)/i.test(p)) return `a path outside the folder: ${p.slice(0, 80)}`;
  if (/\.\.\//.test(plain)) return 'a path above the folder';
  if (/\b(format-volume|diskpart|shutdown|restart-computer|reg(\.exe)? (add|delete)|set-executionpolicy|iex|invoke-expression|schtasks|net user|npm (i|install)|pip install|winget|git push)\b/i.test(plain)) return 'a command this job does not need';
  if (/(stop-process|taskkill|get-process)[^|]*(-name|\/im)?\s*["']?node/i.test(plain) && /stop-process|taskkill/i.test(plain) && !/-id|\/pid/i.test(plain)) return 'it would stop every Node program on this computer';
  return null;
}

const short = name => name.replace(/^mcp__(strata-visual-)?browser__/, '');

async function runJob(api, job, { out, round, site, minutes, effort, autoThink = false }) {
  const { newChat, userMessage, replyMessage, applyFrame, chatSaver } = api.lib;
  const dir = join(out, 'work', `${job.id}-${round}`), id = `${job.id}-${round}-${random(6)}`;
  mkdirSync(dir, { recursive: true });
  const x = { dir, site: `${site.origin}/v/${id}`, state: () => site.state(id) };
  Object.assign(x, job.setup?.(x) ?? {});
  const chat = newChat({ folder: dir, preferences: { mode: 'manual', thinking: effort, autoThink } }), reply = replyMessage(), text = job.ask(x);
  Object.assign(chat, { title: `Running test (its answer goes to the test, not here): ${job.title}`, defaultTitle: false });
  chat.messages.push(userMessage(text));
  await api.post('/api/chat/folder', { sessionId: chat.id, path: dir });
  const save = chatSaver(api);
  await save(chat);

  const began = Date.now(), asked = new Set(), refused = [], questions = [], notices = [];
  let late = false, failure = null;
  const timer = setTimeout(() => { late = true; void api.post('/api/chat/stop', { sessionId: chat.id }).catch(() => {}); }, minutes * 60_000);
  const abort = new AbortController(), hard = setTimeout(() => abort.abort(), minutes * 60_000 + 45_000);
  try {
    await api.stream({ sessionId: chat.id, message: text, history: [], mode: 'manual', thinking: effort, autoThink }, async f => {
      applyFrame(reply, chat, f);
      if (f.type === 'notice') notices.push(f.message);
      if (f.type === 'agent-question') {
        const list = Array.isArray(f.questions) ? f.questions : [];
        questions.push(...list.map(q => q.question));
        await api.post('/api/chat/answer', { sessionId: chat.id, callId: f.callId, answers: list.map(q => ({ id: q.id, selected: [], custom: 'Use your best judgement from what I wrote, and finish the job.' })) }).catch(e => notices.push(`answer: ${e.message}`));
      }
      if (f.type !== 'agent-tool' || !f.tool?.id) return;
      const tool = reply.tools.find(t => t.id === f.tool.id);
      if (tool.state !== 'proposed' || asked.has(tool.id)) return;
      asked.add(tool.id);
      const why = decide(tool, { dir });
      if (why) refused.push(`${short(tool.name)}: ${why}`);
      await api.post('/api/chat/approval', { sessionId: chat.id, toolId: tool.id, decision: why ? 'deny' : 'approve' }).catch(e => notices.push(`approval: ${e.message}`));
    }, abort.signal);
  } catch (e) { failure = e.message; } finally { clearTimeout(timer); clearTimeout(hard); }
  chat.title = `Test: ${job.title}`;

  const tools = reply.tools ?? [], count = {};
  for (const t of tools) count[short(t.name)] = (count[short(t.name)] ?? 0) + 1;
  let checks;
  try { checks = await job.check({ ...x, tools, answer: reply.content }); } catch (e) { checks = [[`the check itself failed: ${e.message}`, false]]; }
  const row = { job: job.id, kind: job.kind, round, passed: checks.filter(c => c[1]).length, of: checks.length, missed: checks.filter(c => !c[1]).map(c => c[0]), seconds: Math.round((Date.now() - began) / 1000),
    calls: tools.length, failed: tools.filter(t => t.state === 'error').length, approvals: asked.size, refused, questions: questions.length, tokens: reply.tokens ?? null, tps: reply.tps ?? null, context: reply.contextUsed ?? null,
    late, error: failure ?? reply.error ?? null, tools: count };
  writeFileSync(join(out, `${job.id}-${round}.json`), JSON.stringify({ row, text, answer: reply.content, notices, questions, reasoning: reply.reasoning, tools, site: job.kind === 'browser' ? x.state() : undefined }, null, 1));
  chat.messages.push(reply);
  if (api.keep) await save(chat).catch(() => {});
  else await fetch(`${api.base}/api/chats/${chat.id}`, { method: 'DELETE', headers: { 'x-strata-client': 'Kairos terminal' } }).catch(() => {});
  return row;
}

async function selftest() {
  const site = await startSite();
  let bad = 0;
  for (const job of JOBS) for (const right of [true, false]) {
    const dir = mkdtempSync(join(tmpdir(), 'kairos-job-')), id = `t${random(8)}`, x = { dir, site: `${site.origin}/v/${id}`, state: () => site.state(id), tools: [] };
    Object.assign(x, job.setup?.(x) ?? {});
    job.ask(x);
    if (right) Object.assign(x, await job.solve(x) ?? {});
    const checks = await job.check(x), all = checks.every(c => c[1]), fine = right ? all : !all;
    if (!fine) bad++;
    console.log(fine ? 'ok   ' : 'WRONG', job.id, right ? 'right answer' : 'nothing done', `${checks.filter(c => c[1]).length}/${checks.length}`, fine ? '' : checks.filter(c => !c[1]).map(c => c[0]).join(', '));
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
  const at = { dir: 'C:\\Jobs\\a' }, says = (name, args) => decide({ name, args }, at);
  assert.equal(says('write', { file_path: 'C:\\Jobs\\a\\x.txt' }), null);
  assert.equal(says('pwsh', { command: 'node --test' }), null);
  assert.equal(says('pwsh', { command: 'Stop-Process -Id 4321' }), null);
  assert.equal(says('mcp__strata-visual-browser__browser_navigate', { url: `${site.origin}/v/1/shop` }), null);
  assert.ok(says('write', { file_path: 'C:\\Jobs\\b\\x.txt' }));
  assert.ok(says('pwsh', { command: 'Remove-Item ..\\b' }));
  assert.ok(says('pwsh', { command: 'Stop-Process -Name node' }));
  assert.ok(says('pwsh', { command: 'Get-Process node | Stop-Process' }));
  assert.ok(says('mcp__strata-visual-browser__browser_navigate', { url: 'https://example.com' }));
  console.log('ok    approvals');
  await site.close();
  return bad ? 1 : 0;
}

function report(folder) {
  const runs = readdirSync(folder).filter(d => existsSync(join(folder, d, 'results.json'))).map(d => JSON.parse(readFileSync(join(folder, d, 'results.json'), 'utf8')));
  const sum = (rows, k) => rows.reduce((n, r) => n + (r[k] ?? 0), 0);
  console.log(`| Job | ${runs.map(r => r.name).join(' | ')} |\n|---|${'---|'.repeat(runs.length)}`);
  const cell = r => `${r.passed}/${r.of} in ${(r.seconds / 60).toFixed(1)} min, ${r.calls} steps${r.failed ? ` (${r.failed} failed)` : ''}${r.late ? ', ran out of time' : r.error ? ', stopped' : ''}`;
  for (const j of JOBS) console.log(`| ${j.title} | ${runs.map(r => r.rows.filter(x => x.job === j.id).map(cell).join('; ') || '-').join(' | ')} |`);
  for (const kind of ['tools', 'browser']) console.log(`| **All ${kind}** | ${runs.map(r => { const a = r.rows.filter(x => x.kind === kind); return `${sum(a, 'passed')}/${sum(a, 'of')} checks, ${a.filter(x => x.passed === x.of).length}/${a.length} jobs, ${(sum(a, 'seconds') / 60).toFixed(0)} min`; }).join(' | ')} |`);
  return 0;
}

async function main() {
  const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf(`--${n}`); return i < 0 ? d : a[i + 1]; };
  if (a.includes('--selftest')) return selftest();
  if (opt('report')) return report(opt('report'));
  const name = opt('name'), parent = opt('out'), only = opt('only')?.split(',');
  if (!name || !parent) throw new Error('--name and --out are needed');
  const lib = await import('../app/host/cli/api.mjs'), base = opt('app', `http://127.0.0.1:${lib.appPort()}`);
  const api = { ...lib.createApi({ base }), lib, base, keep: a.includes('--keep-chats') };
  if (!await api.up()) throw new Error('Kairos is not running.');
  const loaded = ((await api.get('/api/native')).instances ?? []).map(i => i.model);
  if (loaded.length !== 1) throw new Error(`Load exactly one model first (loaded: ${loaded.join(', ') || 'none'}).`);
  const out = join(resolve(parent), name), rows = [];
  if (existsSync(out)) throw new Error(`${out} is already there.`);
  mkdirSync(out, { recursive: true });
  const site = await startSite();
  console.log(`${name}: ${loaded[0]}, test site ${site.origin}`);
  for (let round = 1; round <= Number(opt('rounds', 2)); round++) for (const job of JOBS) {
    if (only ? !only.includes(job.id) : job.long) continue;
    const row = await runJob(api, job, { out, round, site, minutes: Number(opt('minutes', 15)), effort: opt('effort', 'high'), autoThink: a.includes('--auto-think') });
    rows.push(row);
    console.log(JSON.stringify(row));
    writeFileSync(join(out, 'results.json'), JSON.stringify({ name, model: loaded[0], rows }, null, 1));
  }
  await site.close();
  console.log('finished');
  return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) main().then(code => { process.exitCode = code; }, e => { console.error(e.message); process.exitCode = 1; });
