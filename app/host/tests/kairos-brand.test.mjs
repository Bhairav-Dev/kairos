/** The Kairos name on screen: only Strata's own interface strings change, in every language, and the credit stays. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { brandStrings } from '../scripts/make-brand-strings.mjs';

const root = resolve(import.meta.dirname, '..');
const read = path => readFileSync(resolve(root, path), 'utf8');

const bundled = await build({ entryPoints: [resolve(root, 'src/lib/i18n.ts')], bundle: true, write: false, format: 'esm', loader: { '.json': 'json' }, logLevel: 'silent' });
const { tr, setTranslationLanguage } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const plain = brandStrings().filter(s => !/\{\d+\}/.test(s) && !/Strata(?: (?:engine|Control)|[’']s (?:version|own conversion))\b/.test(s));

test('the generated list of interface strings is up to date', () => {
  execFileSync(process.execPath, ['scripts/make-brand-strings.mjs', '--check'], { cwd: root });
});

test('interface strings say Kairos', () => {
  assert.ok(plain.length > 100);
  for (const s of plain) assert.doesNotMatch(tr(s), /\bStrata\b/, s);
});

test('the Strata engine keeps its name', () => {
  assert.match(tr('This Strata engine has no code for the graphics card it tried to use.'), /Strata engine/);
});

test('a model file that Strata made keeps Strata\'s name', () => {
  assert.equal(tr('NVFP4 (Strata’s version)'), 'NVFP4 (Strata’s version)');
});

test('text a person or a model wrote is left alone', () => {
  for (const own of ['Strata bug notes', 'Compare Strata with Kairos', 'strata.md']) assert.equal(tr(own), own);
});

test('the name changes in the other languages too', async () => {
  for (const language of ['de', 'ja', 'he']) {
    await setTranslationLanguage(language);
    for (const s of plain.slice(0, 40)) assert.doesNotMatch(tr(s), /\bStrata\b(?! (?:engine|Control)\b)/, `${language}: ${s}`);
  }
  await setTranslationLanguage('en');
});

test('logos, page title and credit', () => {
  for (const name of ['mark', 'lockup']) for (const theme of ['light', 'dark']) assert.ok(existsSync(resolve(root, `public/brand/kairos-${name}-${theme}.svg`)));
  assert.match(read('index.html'), /<title>Kairos<\/title>/);
  assert.doesNotMatch(read('src/components/Brand.tsx'), /strata-\$\{variant\}/);
  assert.match(read('src/screens/Settings.tsx'), /Kairos is built on <a href="https:\/\/github\.com\/Niko1221\/Strata"/);
});
