/** A job of hundreds of browser steps: small answers, pages longer than one answer, controls in odd places, new tabs, and cards that say what is clicked. */
import './helpers/isolate-profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createVisualBrowserManager } from '../server/visual-browser.mjs';
import { executeVisualBrowserTool } from '../server/visual-browser-tools.mjs';
import { findBrowser } from '../server/agent/browser-probe.mjs';
import { ProgressGuard } from '../server/agent/progress-guard.mjs';
import { pageStep, presentTool } from '../server/agent/events.mjs';
import { manualDecision, planDecision } from '../server/agent/plugins/strata-gate.mjs';

const B = 'mcp__strata-visual-browser__';

test('the card says which button, and never shows a password', () => {
  const page = { element: ref => ({ e1: { name: 'Delete web-1', role: 'button' }, e2: { name: 'Password', role: 'password' }, e3: { name: 'Email', role: 'textbox' } })[ref] ?? null, question: () => 'Remove the rule temp debug?' };
  assert.equal(pageStep('browser_click', { ref: '@e1' }, { ...page, element: () => page.element('e1') }), 'click “Delete web-1”');
  assert.equal(pageStep('browser_type', { ref: 'e3', text: 'mara@example.test' }, page), 'write “mara@example.test” into “Email”');
  const card = presentTool({ callId: 'c', name: `${B}browser_type`, args: { ref: 'e2', text: 'lantern-42' }, page });
  assert.equal(card.target, 'type a password into “Password”'); assert.deepEqual(card.ask, { id: 'browser-step', params: ['type a password into “Password”'] });
  assert.equal(pageStep('browser_dialog', { accept: true }, page), 'OK: “Remove the rule temp debug?”');
  assert.equal(pageStep('browser_click', { ref: 'e9' }, page), 'click @e9', 'an unknown one keeps its number');
});

test('looking at a page does not ask; acting on it does, and Plan may look', () => {
  for (const look of ['snapshot', 'scroll', 'inspect_design', 'handover']) assert.equal(manualDecision({ name: `${B}browser_${look}`, arguments: {} }), null, look);
  for (const act of ['click', 'type', 'press', 'dialog', 'open', 'search', 'update_html']) assert.equal(manualDecision({ name: `${B}browser_${act}`, arguments: {} }).kind, 'ask', act);
  assert.equal(planDecision({ name: `${B}browser_snapshot` }), null); assert.equal(planDecision({ name: `${B}browser_click` }).kind, 'deny');
});

test('a job that presses the same button for every item is not a loop; pressing it and nothing else is', () => {
  const step = (guard, name, args, text, n) => {
    guard.observe({ type: 'tool/call', data: { callId: `c${n}`, name, arguments: args } });
    guard.observe({ type: 'tool/result', data: { message: { toolCallId: `c${n}`, content: [{ type: 'text', text }] } } });
    return guard.observe({ type: 'step/end', data: {} });
  };
  let n = 0; const job = new ProgressGuard();
  for (let i = 0; i < 60; i++) {
    assert.equal(step(job, `${B}browser_click`, { ref: 'e5' }, 'Same page: Firewall\nNew:\n@e9 textbox "Port"', n++), null, `item ${i}`);
    assert.equal(step(job, `${B}browser_type`, { ref: 'e9', text: String(i) }, `Same page: Firewall\nChanged:\n@e9 textbox "Port" value="${i}"`, n++), null);
    assert.equal(step(job, `${B}browser_click`, { ref: 'e11' }, 'Same page: Firewall\nSaved.', n++), null);
  }
  const stuck = new ProgressGuard(); let stopped = null;
  for (let i = 0; i < 6 && !stopped; i++) stopped = step(stuck, `${B}browser_click`, { ref: 'e5' }, 'Same page: Firewall\nNothing on the page changed.', n++);
  assert.equal(stopped, 'repeated-work');
});

const html = body => `<!doctype html><meta charset="utf-8"><title>T</title><style>p{margin:12px 0}</style>${body}`;
const PAGES = {
  '/long': html(`<h1>Long</h1>${Array.from({ length: 120 }, (_, i) => `<p>Paragraph ${i + 1}: some words that fill the line a little.</p><p><b>$20</b></p><a href="/item/${i + 1}">Item ${i + 1}</a>`).join('')}<p>The very last line.</p>`),
  '/odd': html(`<h1>Odd</h1><x-box></x-box><label for="t" style="padding:8px;border:1px solid">Remember me</label><input id="t" type="checkbox" style="opacity:0;position:absolute">
    <div style="cursor:pointer;width:120px" onmousedown="document.getElementById('o').textContent='Card chosen'"><span>Choose the card</span></div><p id="o">nothing</p>
    <p><a href="/target" target="_blank">Invoice</a></p>
    <script>customElements.define('x-box',class extends HTMLElement{constructor(){super();const r=this.attachShadow({mode:'open'});r.innerHTML='<label>Token name <input id=n></label> <button>Create token</button> <i></i>';r.querySelector('button').onclick=()=>{r.querySelector('i').textContent='Made '+r.querySelector('input').value}}})</script>`),
  '/target': html('<h1>Invoice 77</h1><a href="/odd">Back</a>'),
  '/covered': html(`<h1>Shop</h1><button onclick="document.title='bought'">Buy</button><div id="c" style="position:fixed;inset:0;background:#fffd">We use cookies <button onclick="document.getElementById('c').remove()">Decline</button></div>`),
  '/rows': html(`<h1>Rows</h1><table id="t"></table><button onclick="L.push('d');draw()">Add</button><script>let L=['a','b','c'];function draw(){document.getElementById('t').innerHTML=L.map(x=>'<tr><td>'+x+'</td><td><button onclick="L=L.filter(y=>y!==\\''+x+'\\');draw()">Delete</button> <button>Edit '+x+'</button></td></tr>').join('')}draw()</script>`),
  '/robot': html('<h1>Sign in</h1><p>Please confirm.</p><iframe src="/fake/hcaptcha.com/check" width="300" height="80"></iframe>'),
};

test('a real browser: long pages, hidden corners, new tabs and 200 steps that stay small', { skip: findBrowser().found ? false : 'no browser here', timeout: 240_000 }, async t => {
  const server = createServer((req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(PAGES[req.url] ?? html(`<h1>${req.url}</h1>`)); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}`, vb = createVisualBrowserManager({ hostPort: 1, animationDelayMs: 0 });
  t.after(async () => { await vb.close(); server.closeAllConnections(); server.close(); });
  let known = '';
  const use = async (name, args = {}) => { const { text } = await executeVisualBrowserTool(vb, { sessionId: 's', name: `browser_${name}`, args }); known += `\n${text}`; return text; };
  const ref = words => { const m = [...known.matchAll(/^@(e\d+) (.*)$/gm)].filter(x => x[2].includes(words)).pop(); assert.ok(m, `${words}:\n${known.slice(-1500)}`); return m[1]; };

  await t.test('a long page is read to its end by scrolling, without saying anything twice', async () => {
    let page = await use('open', { url: `${at}/long` });
    assert.match(page, /more further away: scroll/); assert.match(page, /more characters below/); assert.match(page, /-> \/item\/1\b/, 'a link of this site without its address');
    let all = page, steps = 0;
    while (!/The very last line/.test(page) && steps++ < 40) { page = await use('scroll'); all += `\n${page}`; assert.ok(page.length < 6000, `${page.length} characters`); }
    for (let i = 1; i <= 120; i++) assert.equal(all.split(`Paragraph ${i}:`).length - 1, 1, `paragraph ${i} once`);
    assert.equal(all.split('$20').length - 1, 120, 'every price, though they are the same');
    all += await use('scroll', { direction: 'bottom' });
    assert.match(all, /link "Item 120"/); assert.doesNotMatch(all, /^Gone:/m, 'what is merely far away is not gone');
    await use('open', { url: '/item/5' }); assert.match(known, /URL: http:\/\/127\.0\.0\.1:\d+\/item\/5/, 'a link as it was listed can be opened');
  });
  await t.test('controls in a web component, a styled tick box, a clickable card and a new tab', async () => {
    known = ''; await use('open', { url: `${at}/odd` });
    await use('type', { ref: ref('Token name'), text: 'kairos' }); assert.match(await use('click', { ref: ref('Create token') }), /Made kairos/);
    assert.match(await use('click', { ref: ref('checkbox "Remember me"') }), /checkbox "Remember me" \[checked\]/);
    assert.match(await use('click', { ref: ref('clickable "Choose the card"') }), /Card chosen/);
    const page = await use('click', { ref: ref('Invoice') }); assert.match(page, /opened in a new tab; it is shown here/); assert.match(page, /Invoice 77/);
  });
  await t.test('a list that is drawn again: a button of its own name keeps its ref, one of three of the same name never turns into another row', async () => {
    known = ''; const page = await use('open', { url: `${at}/rows` }), del = [...page.matchAll(/^@(e\d+) button "Delete"/gm)].map(m => m[1]), edit = ref('"Edit c"');
    assert.equal(del.length, 3); const after = await use('click', { ref: del[0] });
    assert.doesNotMatch(after, /Edit c/, 'nothing to say about a button that is the same'); assert.match(after, /Gone: .*Edit a/);
    assert.ok(!(await executeVisualBrowserTool(vb, { sessionId: 's', name: 'browser_snapshot' })).text.includes(`@${del[1]} `), 'the old Delete numbers are not used for other rows');
    await assert.rejects(use('click', { ref: del[1] }), /no longer on the page/); assert.match(await use('click', { ref: edit }), /Nothing on the page changed/);
  });
  await t.test('something lying over a button is named, and a robot check is for the person', async () => {
    known = ''; await use('open', { url: `${at}/covered` });
    assert.match(await use('click', { ref: ref('"Buy"') }), /We use cookies.*lies over @e\d+/); await use('click', { ref: ref('"Decline"') });
    assert.match(await use('click', { ref: ref('"Buy"') }), /bought/);
    assert.match(await use('open', { url: `${at}/robot` }), /use browser_handover/);
  });
  await t.test('200 steps', async () => {
    const { startSite } = await import('../../../tests/agent_tasks/site.mjs'), site = await startSite();
    try {
      let sum = 0, n = 0; const go = async (name, args) => { const text = await use(name, args); sum += text.length; n++; return text; };
      await go('open', { url: `${site.origin}/v/a/cloud/login` }); await go('type', { ref: ref('"User name"'), text: 'demo' }); await go('type', { ref: ref('"Password"'), text: 'lantern-42' }); await go('click', { ref: ref('"Sign in"') });
      await go('click', { ref: ref('"Firewall"') });
      for (let i = 1; n < 200; i++) {
        await go('click', { ref: ref('"Add rule"') }); await go('type', { ref: ref('"Rule name"'), text: `rule ${i}` }); await go('type', { ref: ref('"Port"'), text: String(9000 + i) });
        await go('click', { ref: ref('"Save rule"') }); if (i % 10 === 0) await go('click', { ref: ref('"Apply changes"') });
      }
      await go('click', { ref: ref('"Apply changes"') });
      const made = site.state('a').rules.filter(r => r.name.startsWith('rule '));
      assert.ok(made.length >= 45, `${made.length} rules`); assert.deepEqual(made.map(r => r.port), made.map((_, i) => String(9001 + i)), 'every one right');
      assert.ok(sum / n < 450, `${Math.round(sum / n)} characters a step`); t.diagnostic(`${n} steps, ${Math.round(sum / n)} characters a step`);
    } finally { await site.close(); }
  });
});
