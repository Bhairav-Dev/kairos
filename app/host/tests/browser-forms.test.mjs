/** The sidebar browser fills in every kind of field, answers pop-ups, says why a form was refused, and signs in. */
import './helpers/isolate-profile.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldValue, keySpec, pickOption } from '../server/visual-browser-fields.mjs';
import { createVisualBrowserManager } from '../server/visual-browser.mjs';
import { executeVisualBrowserTool } from '../server/visual-browser-tools.mjs';
import { findBrowser } from '../server/agent/browser-probe.mjs';
import { LOGIN, startSite } from '../../../tests/agent_tasks/site.mjs';

test('a date is read only when it can mean one day', () => {
  for (const t of ['2027-01-09', '9 January 2027', 'January 9, 2027', '9th Jan 2027']) assert.equal(fieldValue('date', t), '2027-01-09', t);
  assert.equal(fieldValue('date', '25/12/2026'), '2026-12-25');
  for (const t of ['01/09/2027', '2027-02-30', 'tomorrow', '']) assert.equal(fieldValue('date', t), null, t);
  assert.deepEqual(['9:30', '9:30 pm', '12 am', '25:00', '9'].map(t => fieldValue('time', t)), ['09:30', '21:30', '00:00', null, null]);
  assert.equal(fieldValue('datetime-local', '9 January 2027 at 2 pm'), '2027-01-09T14:00');
});

test('keys: characters and combinations work, a key that does not exist is said', () => {
  assert.deepEqual(keySpec('7'), { key: '7', code: 'Digit7', windowsVirtualKeyCode: 55, text: '7' });
  assert.deepEqual(keySpec('Control+a'), { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
  assert.equal(keySpec('esc').key, 'Escape'); assert.equal(keySpec('Enter').text, '\r'); assert.equal(keySpec('+').text, '+');
  assert.throws(() => keySpec('Submit'), /no key "Submit"/);
});

test('an option is chosen by its name, and a vague name is not guessed', () => {
  const list = ['Debian 13', 'Ubuntu 22.04', 'Ubuntu 24.04'].map((label, index) => ({ index, label, value: `v${index}`, disabled: false }));
  assert.equal(pickOption(list, 'ubuntu 24.04').index, 2); assert.equal(pickOption(list, 'debian').index, 0); assert.equal(pickOption(list, 'v1').index, 1);
  assert.equal(pickOption(list, 'ubuntu'), null); assert.equal(pickOption(list, 'windows'), null);
});

const browser = findBrowser();
test('a real browser: the booking form, sign-in and a firewall with pop-ups', { skip: browser.found ? false : 'no browser here', timeout: 180_000 }, async t => {
  const site = await startSite();
  const vb = createVisualBrowserManager({ hostPort: 1, animationDelayMs: 0 });
  t.after(async () => { await vb.close(); await site.close(); });
  const told = new Map();                                                    // what a reader of the answers knows: the whole page once, then what changed
  const use = async (name, args = {}, mode = 'manual') => {
    const { text } = await executeVisualBrowserTool(vb, { sessionId: 's', name, args, mode });
    if (/^Page: /m.test(text)) told.clear();
    for (const m of text.matchAll(/^@(e\d+) (.*)$/gm)) told.set(m[1], m[2]);
    for (const m of (/^Gone: (.*)$/m.exec(text)?.[1] ?? '').matchAll(/@(e\d+)/g)) told.delete(m[1]);
    return text;
  };
  const ref = label => { const hit = [...told].find(([, words]) => words.includes(label)); assert.ok(hit, `${label} is known:\n${[...told].map(x => x.join(' ')).join('\n')}`); return hit[0]; };
  const fill = async (label, text) => use('browser_type', { ref: ref(label), text });

  let page = await use('browser_open', { url: `${site.origin}/v/b/booking` });
  assert.match(page, /"Workshop".*choices: Choose one \| Beginner spiral \| Ice dye/); assert.match(page, /"Date".*write it as YYYY-MM-DD.*\[required\]/);
  for (const [label, text] of [['"Full name"', 'Mara Quinn'], ['"Email"', 'mara@example.test'], ['"Phone"', '+1 555 010 7788'], ['"Workshop"', 'ice'], ['"People"', '3'], ['"Notes"', 'One of us uses a wheelchair']]) page = await fill(label, text);
  page = await use('browser_click', { ref: ref('"Book now"') });
  assert.match(page, /"Date".*NOT ACCEPTED: /, 'the reason the form was refused is shown');
  await assert.rejects(fill('"Date"', '01/09/2027'), /Write it as YYYY-MM-DD/); await assert.rejects(fill('"Workshop"', 'pottery'), /It has: Choose one, Beginner spiral/);
  page = await fill('"Date"', '9 January 2027');
  page = await use('browser_click', { ref: ref('"Vegan"') }); page = await use('browser_click', { ref: ref('Send me offers') });
  page = await use('browser_click', { ref: ref('"Book now"') });
  assert.match(page, /Booking received/);
  assert.deepEqual(site.state('b').bookings, [{ name: 'Mara Quinn', email: 'mara@example.test', phone: '+1 555 010 7788', workshop: 'Ice dye', date: '2027-01-09', people: '3', lunch: 'Vegan', notes: 'One of us uses a wheelchair' }]);

  page = await use('browser_open', { url: `${site.origin}/v/c/cloud/login` });
  page = await fill('"User name"', LOGIN.user);
  await assert.rejects(use('browser_type', { ref: ref('"Password"'), text: LOGIN.pass }, 'plan'), /Plan/);
  page = await fill('"Password"', LOGIN.pass);
  assert.ok(!page.includes(LOGIN.pass), 'the password is not in what the model reads'); assert.ok(!JSON.stringify(vb.getState('s')).includes(LOGIN.pass), 'nor in the steps');
  await use('browser_press', { key: 'Enter' });
  page = await use('browser_open', { url: `${site.origin}/v/c/cloud/firewall` });
  let asked = await use('browser_click', { ref: ref('Remove temp debug') });
  assert.match(asked, /asks: "Remove the rule temp debug\?"/); assert.match(await use('browser_snapshot'), /Answer with browser_dialog/);
  page = await use('browser_dialog', { accept: false }); assert.match(page, /Nothing on the page changed/); ref('Remove temp debug');
  asked = await use('browser_click', { ref: ref('Remove temp debug') }); page = await use('browser_dialog', { accept: true });
  assert.match(page, /Gone: .*Remove temp debug/);
  page = await use('browser_click', { ref: ref('Edit SSH') }); page = await fill('"Allowed from"', 'Only this IP address'); page = await fill('"IP address"', '203.0.113.7/32');
  page = await use('browser_click', { ref: ref('"Save rule"') }); page = await use('browser_click', { ref: ref('"Apply changes"') });
  assert.match(page, /Changes applied/);
  assert.deepEqual(site.state('c').rules.map(r => `${r.port} ${r.source}`), ['22 203.0.113.7/32', '80 Any', 'ICMP Any']);
});
