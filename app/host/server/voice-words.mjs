/**
 * Words for the voice: what Kairos says out loud, and how.
 *
 * - `spokenText(markdown)`: a reply as a person would say it. Code, tables and addresses stay in the chat; the voice says they are there.
 * - `sentences(text)`: pieces that can be spoken one after another while the reply is still being written.
 * - `numberWords(text)`: numbers, money, percents, times and ordinals as words.
 * - `createPronouncer(lexicon)`: text to the sounds Kokoro reads. Kokoro's own dictionary has no plurals of many words and no brand names, and a
 *   word it does not know is left out of the speech. Here a word is looked up, then built from a known word and an ending (labels, wanted,
 *   shipping), from two known words (screenprint), from letters (API), or from known pieces, so nothing is dropped.
 */

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];
const ORDINAL = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

function underThousand(n) {
  const words = [];
  if (n >= 100) { words.push(ONES[Math.floor(n / 100)], 'hundred'); n %= 100; }
  if (n >= 20) { words.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '')); }
  else if (n > 0 || !words.length) words.push(ONES[n]);
  return words.join(' ');
}

/** A whole number in words: 4812 → "four thousand eight hundred twelve". */
export function wholeWords(n) {
  n = Math.floor(Math.abs(Number(n)));
  if (!Number.isFinite(n)) return '';
  if (n === 0) return 'zero';
  const parts = [];
  for (let i = 0; n > 0 && i < SCALES.length; i++, n = Math.floor(n / 1000)) {
    const chunk = n % 1000;
    if (chunk) parts.unshift(underThousand(chunk) + (SCALES[i] ? ` ${SCALES[i]}` : ''));
  }
  return parts.join(' ');
}

function ordinalWords(n) {
  const w = wholeWords(n), last = w.split(/[\s-]/).pop();
  const ord = ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return w.slice(0, w.length - last.length) + ord;
}

/** Years read the way people say them: 2026 → "twenty twenty-six", 1999 → "nineteen ninety-nine", 2005 → "two thousand five". */
function yearWords(y) {
  if (y >= 2000 && y < 2010) return wholeWords(y);
  const hi = Math.floor(y / 100), lo = y % 100;
  return `${wholeWords(hi)} ${lo === 0 ? 'hundred' : lo < 10 ? `oh ${ONES[lo]}` : wholeWords(lo)}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const digitsOf = s => [...s].map(d => ONES[Number(d)]).join(' ');

/** Numbers in a sentence as words. */
export function numberWords(text) {
  return String(text)
    .replace(/#(\d)/g, 'number $1')
    .replace(/\bv?(\d+)\.(\d+)\.(\d+)\b/g, (_, a, b, c) => `version ${[a, b, c].map(x => wholeWords(x)).join(' point ')}`)
    .replace(/\b(1[0-2]|0?[1-9])\/([12]\d|3[01]|0?[1-9])\b(?!\/)/g, (_, m, d) => `${MONTHS[Number(m) - 1]} ${ordinalWords(d)}`)
    .replace(/\$(\d[\d,]*)(?:\.(\d{1,2}))?\b/g, (_, whole, cents) => {
      const d = Number(whole.replace(/,/g, '')), c = cents ? Number(cents.padEnd(2, '0')) : 0;
      return `${wholeWords(d)} ${d === 1 ? 'dollar' : 'dollars'}${c ? ` and ${wholeWords(c)} ${c === 1 ? 'cent' : 'cents'}` : ''}`;
    })
    .replace(/\b(\d{1,2}):(\d{2})\s*([ap])\.?m\.?\b/gi, (_, h, m, ap) => `${wholeWords(h)}${m === '00' ? '' : ` ${Number(m) < 10 ? `oh ${ONES[Number(m)]}` : wholeWords(m)}`} ${ap.toLowerCase() === 'a' ? 'A M' : 'P M'}`)
    .replace(/\b(\d{1,2}):(\d{2})\b/g, (_, h, m) => `${wholeWords(h)}${m === '00' ? " o'clock" : ` ${Number(m) < 10 ? `oh ${ONES[Number(m)]}` : wholeWords(m)}`}`)
    .replace(/\b(\d+(?:\.\d+)?)\s?%/g, (_, n) => `${numberWords(n)} percent`)
    .replace(/\b(\d+)(st|nd|rd|th)\b/gi, (_, n) => ordinalWords(n))
    .replace(/\b(1[89]\d\d|20\d\d)\b(?![.,]\d)/g, (_, y) => yearWords(Number(y)))
    .replace(/\b\d{7,}\b/g, d => digitsOf(d))
    .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b|\b\d+\.\d+\b|\b\d+\b/g, n => {
      const [whole, frac] = n.replace(/,/g, '').split('.');
      return wholeWords(whole) + (frac ? ` point ${digitsOf(frac)}` : '');
    });
}

/** A reply as it would be said. Code, tables and links stay in the chat. */
export function spokenText(markdown) {
  let t = String(markdown ?? '');
  let code = false, table = false;
  t = t.replace(/```[\s\S]*?(```|$)/g, () => { const first = !code; code = true; return first ? '\n(The code is in the chat.)\n' : '\n'; });
  t = t.split('\n').map(line => {
    if (/^\s*\|.*\|\s*$/.test(line)) { const first = !table; table = true; return first ? '(There is a table in the chat.)' : ''; }
    return line;
  }).join('\n');
  t = t
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*(\d+)\.\s+/gm, '')
    .replace(/^\s*[-*_]{3,}\s*$/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|\W)[*_](\S[^*_]*?)[*_](?=\W|$)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\s*->\s*/g, ' to ')
    .replace(/&/g, ' and ');
  // A line without its own stop ends a sentence, so list items are not run together.
  return t.split('\n').map(l => l.trim()).filter(Boolean).map(l => /[.!?:;,]\)?$/.test(l) ? l : `${l}.`).join(' ').replace(/\s{2,}/g, ' ').trim();
}

/**
 * Speakable pieces of a text: whole sentences, a long one cut at a comma. `{ done, rest }`: `done` can be spoken now,
 * `rest` waits for more text (pass `final` when the text is complete).
 */
export function sentences(text, final = false, max = 140, firstMax = 80) {
  const done = [];
  let rest = String(text ?? '');
  const re = /[.!?…]+["')\]]*(\s+|$)/g;
  let m, from = 0;
  while ((m = re.exec(rest))) {
    if (!final && m.index + m[0].length >= rest.length) break;   // the text may go on ("3." of "3.5")
    const piece = rest.slice(from, m.index + m[0].length).trim();
    if (/\b(?:Mr|Mrs|Ms|Dr|St|vs|etc|e\.g|i\.e)\.$/i.test(piece) || /\d\.$/.test(piece) && /^\d/.test(rest.slice(m.index + m[0].length))) continue;
    if (piece) done.push(piece);
    from = m.index + m[0].length;
  }
  rest = rest.slice(from);
  if (final && rest.trim()) { done.push(rest.trim()); rest = ''; }
  // Long pieces are cut at a comma or semicolon so speech starts sooner.
  // The first piece is kept short, so the voice starts soon.
  const out = [];
  for (const p of done) {
    let s = p;
    for (let limit = out.length ? max : firstMax; s.length > limit; limit = max) {
      const cut = Math.max(s.lastIndexOf(', ', limit), s.lastIndexOf('; ', limit), s.lastIndexOf(': ', limit));
      if (cut < 25) break;
      out.push(s.slice(0, cut + 1)); s = s.slice(cut + 2);
    }
    out.push(s);
  }
  return { done: out, rest };
}

/* ------------------------------------------------------------------ sounds */

// Words Kokoro's dictionary has no entry for, said the way people say them.
export const OWN_WORDS = {
  printify: 'pɹˈɪntəfˌI', shopify: 'ʃˈɑpəfˌI', etsy: 'ˈɛtsi', qwen: 'kwˈɛn', deepseek: 'dˈipsˌik', ollama: 'ˈOlˌɑmə',
  tiktok: 'tˈɪktˌɑk', github: 'ɡˈɪthˌʌb', paypal: 'pˈApˌæl', kairos: 'kˈIɹɑs', strata: 'stɹˈætə', json: 'ʤˈAsᵊn',
  wifi: 'wˈIfˌI', ok: 'ˌOkˈA', vs: 'vˈɜɹsəs', etc: 'ɛtsˈɛtəɹə', llm: 'ˌɛlˌɛlˈɛm', gpu: 'ʤˌipˌijˈu', cpu: 'sˌipˌijˈu',
  usb: 'jˌuˌɛsbˈi', pdf: 'pˌidˌiˈɛf', png: 'pˌiˌɛnʤˈi', jpg: 'ʤˈApɛɡ', jpeg: 'ʤˈApɛɡ', svg: 'ˌɛsvˌiʤˈi', ai: 'ˌAˈI',
  printful: 'pɹˈɪntfᵊl', woocommerce: 'wˈukˌɑməɹs', canva: 'kˈænvə', hugging: 'hˈʌɡɪŋ', gguf: 'ʤˌiʤˌijˌuˈɛf',
};
// How a few small words sound inside a sentence (the dictionary has them as said alone).
const IN_SENTENCE = { a: 'ə', an: 'ən', the: 'ðə', of: 'əv', to: 'tə', and: 'ənd', for: 'fəɹ', or: 'ɔɹ', at: 'ət', from: 'fɹəm' };
const VOWEL_SOUND = /^[ˈˌ]?[AIOWYaeiouæɑɐɒɔəɛɜɪʊʌᵊᵻ]/;
const LAST = s => s.replace(/[ˈˌ]/g, '').slice(-1);
const VOICELESS = new Set(['p', 't', 'k', 'f', 'θ']);
const HISSING = new Set(['s', 'z', 'ʃ', 'ʒ', 'ʧ', 'ʤ']);
const plural = s => s + (HISSING.has(LAST(s)) ? 'ᵻz' : VOICELESS.has(LAST(s)) ? 's' : 'z');
const past = s => s + (['t', 'd'].includes(LAST(s)) ? 'ᵻd' : VOICELESS.has(LAST(s)) || HISSING.has(LAST(s)) && !['z', 'ʒ', 'ʤ'].includes(LAST(s)) ? 't' : 'd');
const unstressed = s => s.replace(/ˈ/g, 'ˌ');

/** Reads a Kokoro lexicon file ("word p h o n e s" per line) into a map of word → sounds. */
export function readLexicon(text) {
  const map = new Map();
  for (const line of String(text).split('\n')) {
    const i = line.indexOf(' ');
    if (i > 0) { const w = line.slice(0, i); if (!map.has(w)) map.set(w, line.slice(i + 1).replace(/\s+/g, '')); }
  }
  return map;
}

export function createPronouncer(lexicon, own = OWN_WORDS) {
  const known = w => own[w] ?? lexicon.get(w);
  const letters = w => [...w.toLowerCase()].map(c => known(c) ?? '').join('');

  /** A word built from one that is known: endings, a known prefix, or two known words. */
  function built(w, depth = 0) {
    const k = known(w);
    if (k) return k;
    if (depth > 2 || w.length < 3) return null;
    const tries = [
      [/'s$/, s => plural(s)], [/s'$/, s => s],
      [/ies$/, null, w => w.slice(0, -3) + 'y', plural], [/es$/, null, w => w.slice(0, -2), plural], [/s$/, null, w => w.slice(0, -1), plural],
      [/ied$/, null, w => w.slice(0, -3) + 'y', past], [/ed$/, null, w => w.slice(0, -1), past], [/ed$/, null, w => w.slice(0, -2), past], [/(.)\1ed$/, null, w => w.slice(0, -3), past],
      [/ing$/, null, w => w.slice(0, -3), s => s + 'ɪŋ'], [/ing$/, null, w => w.slice(0, -3) + 'e', s => s + 'ɪŋ'], [/(.)\1ing$/, null, w => w.slice(0, -4), s => s + 'ɪŋ'],
      [/ers?$/, null, w => w.replace(/ers?$/, ''), (s, w) => s + 'əɹ' + (w.endsWith('s') ? 'z' : '')], [/ly$/, null, w => w.slice(0, -2), s => s + 'li'],
      [/ness$/, null, w => w.slice(0, -4), s => s + 'nəs'], [/ment$/, null, w => w.slice(0, -4), s => s + 'mənt'], [/ful$/, null, w => w.slice(0, -3), s => s + 'fəl'],
      [/less$/, null, w => w.slice(0, -4), s => s + 'ləs'], [/able$/, null, w => w.slice(0, -4), s => s + 'əbᵊl'],
    ];
    for (const [re, direct, base, make] of tries) {
      if (!re.test(w)) continue;
      if (direct) { const b = built(w.replace(re, ''), depth + 1); if (b) return direct(b); continue; }
      const b = built(base(w), depth + 1);
      if (b) return make(b, w);
    }
    for (const [pre, sound] of [['un', 'ˌʌn'], ['re', 'ɹˌi'], ['pre', 'pɹˌi'], ['non', 'nˌɑn'], ['over', 'ˌOvəɹ'], ['out', 'ˌWt']]) {
      if (w.startsWith(pre) && w.length > pre.length + 2) { const b = built(w.slice(pre.length), depth + 1); if (b) return sound + b; }
    }
    // Two known words: screenprint, restock.
    for (let i = w.length - 3; i >= 3; i--) {
      const a = known(w.slice(0, i)), b = known(w.slice(i)) ?? (depth < 2 ? built(w.slice(i), depth + 1) : null);
      if (a && b) return a + unstressed(b);
    }
    return null;
  }

  /** The last way: the longest known pieces from left to right, letters where nothing fits. */
  function pieces(w) {
    let out = '', i = 0;
    while (i < w.length) {
      let j = Math.min(w.length, i + 12), got = null;
      for (; j > i + 1; j--) { got = lexicon.get(w.slice(i, j)); if (got && (j - i >= 3 || j === w.length)) break; got = null; }
      if (got) { out += (out ? unstressed(got) : got); i = j; } else { out += letters(w[i]); i++; }
    }
    return out;
  }

  function word(raw, next) {
    const lower = raw.toLowerCase().replace(/[’‘]/g, "'");
    if (IN_SENTENCE[lower] !== undefined) {
      if (lower === 'the' && next && VOWEL_SOUND.test(next)) return 'ði';
      return IN_SENTENCE[lower];
    }
    if (/^[A-Z]{2,6}s?$/.test(raw) && !own[lower]) {        // API, PDFs: said as letters
      const plain = raw.replace(/s$/, '');
      return letters(plain) + (raw.endsWith('s') && raw !== plain ? 'z' : '');
    }
    if (raw.includes('-')) return raw.split('-').filter(Boolean).map(p => word(p)).join(' ');
    return built(lower) ?? (lower.length > 1 ? pieces(lower.replace(/'/g, '')) : letters(lower));
  }

  /** One sentence to Kokoro's sounds: words separated by spaces, its stops kept. */
  function sentence(text) {
    const tokens = numberWords(text).match(/[A-Za-z][A-Za-z'’]*(?:-[A-Za-z]+)*|[.,!?;:—…"()]/g) ?? [];
    const out = [];
    for (let i = tokens.length - 1, next = null; i >= 0; i--) {
      const t = tokens[i];
      if (/^[A-Za-z]/.test(t)) { const s = word(t, next); out.unshift(s); next = s; }
      else out.unshift(t === '—' ? ',' : t === '…' ? '.' : t);
    }
    return out.join(' ').replace(/ ([.,!?;:)])/g, '$1').replace(/\( /g, '(').replace(/\s+/g, ' ').trim();
  }

  return { sentence, word, known: w => !!built(w.toLowerCase()) };
}
