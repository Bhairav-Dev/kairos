/**
 * Filling in the fields a person does not type letters into: dropdowns, dates, times, colours and sliders. The text is turned into the field's own value, set
 * the way a page's scripts expect (the prototype's setter, then `input` and `change`), and a text that does not fit is answered with what would.
 */

/** Input types whose value is set as a whole. */
export const SET_TYPES = Object.freeze(['date', 'time', 'datetime-local', 'month', 'week', 'range', 'color']);
const FORMAT = { date: 'YYYY-MM-DD', time: 'HH:MM (24 hours)', 'datetime-local': 'YYYY-MM-DDTHH:MM', month: 'YYYY-MM', week: 'YYYY-Www', range: 'a number', color: '#rrggbb' };
/** What to write into a field of this type, for the page text the model reads. */
export const fieldFormat = type => FORMAT[type] ?? null;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const two = n => String(n).padStart(2, '0');
function day(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${two(m)}-${two(d)}` : null;
}

/** The text as the field's own value, or null when it cannot be read without guessing ("01/09/2027" is two different days). */
export function fieldValue(type, text) {
  const t = String(text ?? '').trim();
  if (type === 'date') {
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
    if (m) return day(+m[1], +m[2], +m[3]);
    const month = w => { const i = MONTHS.findIndex(n => n.startsWith(w.toLowerCase())); return w.length >= 3 ? i + 1 : 0; };
    m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/i.exec(t);
    if (m && month(m[2])) return day(+m[3], month(m[2]), +m[1]);
    m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(t);
    if (m && month(m[1])) return day(+m[3], month(m[1]), +m[2]);
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
    if (m && (+m[1] > 12) !== (+m[2] > 12)) return +m[1] > 12 ? day(+m[3], +m[2], +m[1]) : day(+m[3], +m[1], +m[2]);   // only one of the two can be the month
    if (m && m[1] === m[2]) return day(+m[3], +m[1], +m[2]);
    return null;
  }
  if (type === 'time') {
    const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?m?\.?$/i.exec(t);
    if (!m || (!m[2] && !m[3])) return null;
    let h = +m[1];
    if (m[3]) { if (h < 1 || h > 12) return null; h = h % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0); }
    return h < 24 && +(m[2] ?? 0) < 60 ? `${two(h)}:${m[2] ?? '00'}` : null;
  }
  if (type === 'datetime-local') {
    const m = /^(.+?)(?:T|,?\s+(?:at\s+)?)(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?)$/i.exec(t);
    const d = m && fieldValue('date', m[1]), h = m && fieldValue('time', m[2]);
    return d && h ? `${d}T${h}` : null;
  }
  return t || null;
}

/** The option a person means: the exact label or value first, then the only one that begins with the words, then the only one that holds them. */
export function pickOption(options, text) {
  const want = String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase(), label = o => o.label.toLowerCase();
  if (!want) return null;
  const exact = options.filter(o => !o.disabled && (label(o) === want || String(o.value).toLowerCase() === want));
  if (exact.length) return exact[0];
  for (const fits of [o => label(o).startsWith(want), o => label(o).includes(want)]) {
    const hits = options.filter(o => !o.disabled && fits(o));
    if (hits.length) return hits.length === 1 ? hits[0] : null;
  }
  return null;
}

const refOf = ref => String(ref ?? '').replace(/^@/, '').replace(/[^\w-]/g, '');
/** Run in the page: the element of a ref, also inside a web component. */
export const elementOf = ref => `((el => el?.isConnected ? el : document.querySelector('[data-strata-ref="${refOf(ref)}"]'))(window.__strataRefs?.els?.['${refOf(ref)}']?.deref()))`;
/** Read in the page: the options of a dropdown. */
export const optionsExpression = ref => `(() => { const el = ${elementOf(ref)}; return el?.options ? Array.from(el.options, (o, index) => ({ index, value: o.value, label: (o.label || o.text || '').replace(/\\s+/g, ' ').trim(), disabled: o.disabled || !!o.closest('optgroup')?.disabled })) : null; })()`;
/** Run in the page: set the value and tell the page's scripts. Returns the value the field kept. */
export const setExpression = (ref, value, index = null) => `(() => {
  const el = ${elementOf(ref)}; if (!el) return null;
  if (el.disabled || el.readOnly) return { locked: true };
  el.focus();
  ${index === null ? `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(String(value))});`
    : `Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex').set.call(el, ${Number(index)});`}
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  return { value: el.value };
})()`;

/* ---- keys ---- */
const NAMED = {
  Enter: [13, 'Enter', '\r'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'], Insert: [45, 'Insert'], Home: [36, 'Home'], End: [35, 'End'],
  ArrowDown: [40, 'ArrowDown'], ArrowUp: [38, 'ArrowUp'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'], PageDown: [34, 'PageDown'], PageUp: [33, 'PageUp'], Space: [32, 'Space', ' '],
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, [112 + i, `F${i + 1}`]])),
};
const ALIAS = { esc: 'Escape', return: 'Enter', del: 'Delete', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ' ': 'Space', pgdn: 'PageDown', pgup: 'PageUp' };
const MODIFIER = { alt: 1, option: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, win: 4, shift: 8 };

/** "Enter", "7", "Control+A" as the browser's key event. A key that does not exist is an error: it used to be sent as nothing at all. */
export function keySpec(input) {
  const raw = String(input ?? ''), parts = raw.length > 1 ? raw.split('+').map(p => p.trim()) : [raw];
  if (raw.length > 1 && raw.endsWith('+')) parts.splice(-2, 2, '+');
  const last = parts.pop();
  let modifiers = 0;
  for (const p of parts) { const bit = MODIFIER[p.toLowerCase()]; if (!bit) throw new Error(`There is no key "${raw}".`); modifiers |= bit; }
  const name = Object.keys(NAMED).find(k => k.toLowerCase() === last.toLowerCase()) ?? ALIAS[last.toLowerCase()];
  const typed = !(modifiers & ~8);                                             // with Control or Alt a letter is a command, not text
  if (name) { const [vk, code, text] = NAMED[name]; return { key: name === 'Space' ? ' ' : name, code, windowsVirtualKeyCode: vk, ...(text && typed ? { text } : {}), ...(modifiers ? { modifiers } : {}) }; }
  if ([...last].length !== 1) throw new Error(`There is no key "${raw}". Use one character, Enter, Tab, Escape, Backspace, Delete, Space, Home, End, an arrow (ArrowDown), PageDown or PageUp, with Control+, Shift+ or Alt+ in front if needed. To write text, use browser_type.`);
  const char = modifiers & 8 ? last.toUpperCase() : last, upper = last.toUpperCase();
  return { key: char, code: /[A-Z]/.test(upper) ? `Key${upper}` : /\d/.test(last) ? `Digit${last}` : '', windowsVirtualKeyCode: /[A-Z0-9]/.test(upper) ? upper.charCodeAt(0) : 0, ...(typed ? { text: char } : {}), ...(modifiers ? { modifiers } : {}) };
}
