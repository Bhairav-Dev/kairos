import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ARTIFACT_TOOLS, createArtifactLibrary, kindOf, runArtifactTool } from '../server/artifact-library.mjs';
import { artifactsCommand } from '../cli/artifacts.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'kairos-artifacts-'));
let clock = Date.parse('2026-12-17T10:00:00Z');
const now = () => new Date(clock += 1000);

test('kinds are guessed from the content when not given', () => {
  assert.equal(kindOf('<!doctype html><p>x'), 'html');
  assert.equal(kindOf('<svg viewBox="0 0 1 1"></svg>'), 'svg');
  assert.equal(kindOf('{"a":1}'), 'json');
  assert.equal(kindOf('name,price\nhoodie,45\nshirt,25'), 'csv');
  assert.equal(kindOf('# Notes\n\nplain'), 'markdown');
  assert.equal(kindOf('anything', 'text'), 'text');
});

test('the library: saved across chats, every version kept, an old one made the newest again, renamed and deleted', () => {
  const dir = temp(), events = [];
  try {
    const lib = createArtifactLibrary({ dir, now, changed: e => events.push(e) });
    const a = lib.save({ title: 'Price list', content: 'name,price\nhoodie,45', chatId: 'chat-1' });
    assert.equal(a.kind, 'csv'); assert.equal(a.version, 1); assert.match(a.id, /^price-list-[0-9a-f]{6}$/);
    const b = lib.save({ id: a.id, title: 'Price list', content: 'name,price\nhoodie,48', note: 'hoodie up $3' });
    assert.equal(b.version, 2);
    assert.equal(lib.read(a.id).content, 'name,price\nhoodie,48');
    assert.equal(lib.read(a.id, 1).content, 'name,price\nhoodie,45', 'the first version is still there');
    const back = lib.restore(a.id, 1);
    assert.deepEqual([back.version, back.note, back.by], [3, 'Back to version 1', 'person']);
    assert.equal(lib.read(a.id).content, 'name,price\nhoodie,45');
    assert.deepEqual(lib.read(a.id).history.map(h => h.n), [1, 2, 3]);
    lib.save({ title: 'Launch page', content: '<!doctype html><h1>Hi</h1>' });
    assert.deepEqual(lib.list().map(i => i.title), ['Launch page', 'Price list'], 'newest first');
    assert.deepEqual(lib.list({ query: 'price' }).map(i => i.title), ['Price list']);
    assert.equal(lib.rename(a.id, 'Prices 2027').title, 'Prices 2027');
    assert.throws(() => lib.save({ id: 'no-such-thing', title: 'x', content: 'y' }), /There is no artifact/);
    assert.throws(() => lib.save({ title: 'Empty', content: '  ' }), /nothing to save/);
    assert.throws(() => lib.save({ title: 'Huge', content: 'x'.repeat(2 * 1024 * 1024 + 1) }), /more than 2 MB/);
    assert.throws(() => lib.read('../etc'), /no such artifact/, 'an id cannot walk out of the library');
    lib.remove(a.id);
    assert.equal(existsSync(join(dir, a.id)), false);
    assert.ok(events.length >= 6);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the dashboard: cards set by name, changed in part, removed, and each change a version', () => {
  const dir = temp();
  try {
    const lib = createArtifactLibrary({ dir, now });
    assert.deepEqual(lib.dashboard().cards, []);
    lib.setCard({ card: 'Orders today', value: '12', label: 'since midnight' });
    lib.setCard({ card: 'orders-today', value: '14' });
    lib.setCard({ card: 'top sellers', table: { columns: ['item', 'sold'], rows: [['Hoodie', '7'], ['Tee', '5']] } });
    const d = lib.dashboard();
    assert.deepEqual(d.cards.map(c => [c.id, c.value ?? null, c.label ?? null]), [['orders-today', '14', 'since midnight'], ['top-sellers', null, null]]);
    assert.equal(d.cards[1].table.rows[0][0], 'Hoodie');
    assert.equal(d.version, 3);
    lib.setCard({ card: 'top sellers', remove: true });
    assert.deepEqual(lib.dashboard().cards.map(c => c.id), ['orders-today']);
    assert.throws(() => lib.setCard({ card: 'bad', table: { rows: [] } }), /needs columns/);
    assert.equal(lib.read('dashboard', 1).kind, 'dashboard');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the agent\'s tools: save, list, read and the dashboard; plan mode only reads', () => {
  const dir = temp();
  try {
    const lib = createArtifactLibrary({ dir, now });
    assert.deepEqual(ARTIFACT_TOOLS.map(t => t.name), ['artifact_save', 'artifact_list', 'artifact_read', 'dashboard_update']);
    const said = runArtifactTool(lib, 'artifact_save', { title: 'Brief', content: '# Brief\n\nShip on Friday.' }, { chatId: 'c1' });
    assert.match(said, /^Saved "Brief" as version 1 \(id brief-[0-9a-f]{6}\)/);
    const id = /id ([a-z0-9-]+)/.exec(said)[1];
    assert.match(runArtifactTool(lib, 'artifact_save', { id, title: 'Brief', content: '# Brief\n\nShip on Monday.', note: 'moved the date' }), /version 2/);
    assert.match(runArtifactTool(lib, 'artifact_list', {}), new RegExp(`${id}: Brief \\(markdown, version 2`));
    assert.match(runArtifactTool(lib, 'artifact_read', { id, version: 1 }), /version 1 of 2:\n\n# Brief\n\nShip on Friday\./);
    assert.match(runArtifactTool(lib, 'dashboard_update', { card: 'cash', value: '$340', label: 'in the bank' }), /"cash" card is set \(1 card, version 1\)/);
    assert.match(runArtifactTool(lib, 'artifact_save', { title: 'X', content: 'y' }, { mode: 'plan' }), /read-only \(plan\) mode/);
    assert.match(runArtifactTool(lib, 'artifact_list', {}, { mode: 'plan' }), /Brief/);
    assert.equal(readdirSync(dir).length, 2, 'the brief and the dashboard; nothing saved in plan mode');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('kairos artifacts: list, show a version, save a file, set a card, and delete only after a yes', async () => {
  const dir = temp();
  try {
    const lib = createArtifactLibrary({ dir, now });
    const api = {
      get: async path => { const u = new URL(path, 'http://x'); const rest = u.pathname.replace('/api/artifact-library', ''); if (!rest) return { items: lib.list({ query: u.searchParams.get('q') ?? '' }), dashboard: lib.dashboard() }; if (rest === '/dashboard') return lib.dashboard(); return lib.read(rest.slice(1), u.searchParams.get('v')); },
      post: async (path, b) => path.endsWith('/dashboard/card') ? lib.setCard(b) : path.endsWith('/restore') ? lib.restore(path.split('/')[3], b.version) : lib.save({ ...b, by: 'person' }),
      remove: async path => lib.remove(path.split('/').pop()),
    };
    const lines = [], p = new Proxy({}, { get: () => s => String(s) });
    const run = (argv, extra = {}) => artifactsCommand(argv, { api, p, print: l => lines.push(l), read: () => 'item,price\ncap,20', ...extra });
    await run(['save', 'prices.csv']);
    const id = lib.list()[0].id;
    assert.match(lines.at(-1), new RegExp(`prices · version 1 · ${id}`));
    await run(['save', 'prices.csv', '--id', id]);
    await run(['show', id, '1']);
    assert.match(lines.join('\n'), /prices · csv · version 1 of 2\nitem,price\ncap,20/);
    await run(['card', 'orders', '--value', '9', '--label', 'today']);
    assert.match(lines.join('\n'), /orders[\s\S]*9  today/);
    await run([]);
    assert.match(lines.join('\n'), /dashboard\s+1 cards/);
    await run(['rm', id], { ask: async () => 'no' });
    assert.equal(lib.list().filter(i => i.id === id).length, 1, 'kept without a yes');
    await run(['rm', id], { ask: async () => 'y' });
    assert.equal(lib.list().filter(i => i.id === id).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
