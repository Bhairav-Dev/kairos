#!/usr/bin/env node
/**
 * Writes src/lib/brand-strings.ts: the interface's own English strings that say "Strata".
 *
 * Kairos is a fork of Strata, and its translation system uses the English text as the key in ten languages, so the
 * strings themselves stay as they are. src/lib/brand.ts puts the Kairos name on screen instead, and only for text in
 * this list: a chat title, a file name or a tool name that happens to say "Strata" is never changed.
 *
 *   node scripts/make-brand-strings.mjs            write the file
 *   node scripts/make-brand-strings.mjs --check    exit 1 when it is out of date (tests/kairos-brand.test.mjs)
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const locales = join(root, 'src', 'locales');
const output = join(root, 'src', 'lib', 'brand-strings.ts');

// The same entity decoding as src/lib/i18n.ts, so a string matches however it was written.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
export const decode = text => text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, key) =>
  key[0] === '#' ? String.fromCodePoint(key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1))) : NAMED[key.toLowerCase()] ?? whole);

export function brandStrings() {
  const found = new Set();
  for (const name of readdirSync(locales).filter(n => n === 'en.json' || n.endsWith('-en.json')).sort()) {
    for (const value of Object.values(JSON.parse(readFileSync(join(locales, name), 'utf8')))) {
      if (typeof value === 'string' && /\bStrata\b/.test(value)) found.add(decode(value.trim()));
    }
  }
  return [...found].sort();
}

export function render(strings = brandStrings()) {
  return `/** Made by scripts/make-brand-strings.mjs: every interface string that says "Strata". Do not edit by hand. */
export const BRAND_STRINGS: ReadonlySet<string> = new Set([
${strings.map(s => `  ${JSON.stringify(s)},`).join('\n')}
]);
`;
}

if (process.argv[1] === import.meta.filename) {
  const text = render();
  let current = '';
  try { current = readFileSync(output, 'utf8').replace(/\r\n/g, '\n'); } catch { /* first run */ }
  if (process.argv.includes('--check')) {
    if (current !== text) { console.error('src/lib/brand-strings.ts is out of date: run node scripts/make-brand-strings.mjs'); process.exit(1); }
  } else if (current !== text) {
    writeFileSync(output, text);
    console.log(`wrote ${brandStrings().length} strings to src/lib/brand-strings.ts`);
  }
}
