// "This computer" shows the host's power warning when the card is held back (server/power-held.mjs), and nothing when it is not.
// The real PcFitCard is rendered with react-dom/server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { powerHeldText } from '../server/power-held.mjs';

const root = resolve(import.meta.dirname, '..');
const entry = [
  "import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server';",
  "import { PcFitCard } from './src/components/PcFitCard.tsx';",
  'export const html = props => renderToStaticMarkup(React.createElement(PcFitCard, props));',
].join('\n');
const bundle = await build({
  stdin: { contents: entry, resolveDir: root, loader: 'ts' },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime'],
});
const dir = mkdtempSync(resolve(root, 'node_modules', '.power-held-card-'));
const file = resolve(dir, 'bundle.mjs');
writeFileSync(file, bundle.outputFiles[0].text);
const { html } = await import(`file://${file.replaceAll('\\', '/')}`);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const base = { gpuName: 'NVIDIA GeForce GTX 1660 Ti', ramGb: 63.4, vramGb: 6, fit: null };
const live = extra => ({ vramTotalGb: 6, freeVramGb: 4.9, freeRamGb: 30.9, diskReadGbs: null, ...extra });

test('the card shows the warning while the card is held back', () => {
  const text = powerHeldText({ limitW: 30, defaultW: 80 });
  const out = html({ ...base, live: live({ powerHeld: text }) });
  assert.match(out, /class="pc-note pc-power-held" role="alert"/);
  assert.ok(out.includes('held at 30 W of its 80 W'));
  assert.ok(out.indexOf('This computer') < out.indexOf('pc-power-held'), 'under the heading');
});

test('no warning when the card is not held back, or when nothing is read', () => {
  assert.doesNotMatch(html({ ...base, live: live({ powerHeld: null }) }), /pc-power-held/);
  assert.doesNotMatch(html({ ...base, live: live({}) }), /pc-power-held/);
  assert.doesNotMatch(html({ ...base, live: null }), /pc-power-held/);
});
