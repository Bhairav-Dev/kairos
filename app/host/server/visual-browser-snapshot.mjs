/**
 * Accessibility + layout snapshotter and visual design auditor for Strata's Live Sidebar Browser.
 *
 * Inspired by `vercel-labs/agent-desktop` / `agent-browser`: assigns compact deterministic `@e1..@eN`
 * element refs with exact viewport bounding boxes `(x, y, width, height)` for both LLM tool calls and
 * smooth virtual cursor / highlight overlays in the sidebar, plus real DOM computed-style diagnostics
 * (WCAG contrast, horizontal overflow, text clipping, tap targets, typography hierarchy, and console errors).
 */

import { SET_TYPES, elementOf, fieldFormat } from './visual-browser-fields.mjs';

/** Browser-evaluated script that tags interactive & landmark elements with `data-strata-ref="e1"..` and returns snapshot data. */
const JSON_FORMATS = JSON.stringify(Object.fromEntries(SET_TYPES.filter(t => t !== 'range' && t !== 'color').map(t => [t, fieldFormat(t)])));
export const SNAPSHOT_EXPRESSION = `(() => {
  const clean = (s, max = 140) => String(s ?? '').replace(/\\s+/g, ' ').trim().slice(0, max);
  const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
  const vh = window.innerHeight || document.documentElement.clientHeight || 800;

  // A ref stays with its element for as long as the page is open: a later report names only what changed, and @e7 is still the same button.
  const memory = window.__strataRefs ??= { next: 0, page: Math.random().toString(36).slice(2), of: new WeakMap(), els: {}, signs: {}, blocks: new WeakMap(), nextBlock: 0 };
  // Many consoles draw their controls inside web components: those have a document of their own each.
  const roots = [document];
  for (let i = 0; i < roots.length && i < 400; i++) for (const el of roots[i].querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  const all = selector => roots.flatMap(r => Array.from(r.querySelectorAll(selector)));

  const interactiveSelector = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'textarea',
    'select',
    'summary',
    '[role="button"]',
    '[role="link"]',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="combobox"]',
    '[role="searchbox"]',
    '[contenteditable="true"]',
    '[onclick]',
  ].join(',');

  const landmarkSelector = 'h1, h2, h3, nav, header, main, section, article, form, footer, canvas, svg, img[alt]';

  const isVisible = (el) => {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') < 0.03) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 4 && r.height >= 4;
  };

  const roleOf = (el) => {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button') return 'button';
    if (tag === 'input') return el.getAttribute('type') || 'textbox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return 'combobox';
    if (/^h[1-6]$/.test(tag)) return 'heading';
    return tag;
  };

  const labelOf = (el) => {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const refText = labelledBy.split(/\\s+/).map(id => document.getElementById(id)?.innerText || '').join(' ');
      if (clean(refText)) return clean(refText);
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
      if (el.labels?.length) {
        const l = clean(Array.from(el.labels).map(x => x.innerText).join(' '));
        if (l) return l;
      }
      if (el.placeholder) return clean(el.placeholder);
      if (el.value && el.type !== 'password') return clean(el.value);
    }
    if (el instanceof HTMLImageElement && el.alt) return clean(el.alt);
    const title = el.getAttribute('title');
    const txt = clean(el.innerText || el.textContent || '');
    return txt || clean(title) || el.tagName.toLowerCase();
  };

  const seen = new Set();
  const elements = [];
  const redrawn = new Map();
  const signOf = el => [el.tagName, el.type ?? '', roleOf(el), labelOf(el), el.name ?? '', el.getAttribute('href') ?? ''].join('|');
  const refOf = el => {
    let ref = memory.of.get(el);
    if (!ref) { ref = redrawn.get(el) ?? 'e' + (++memory.next); memory.of.set(el, ref); memory.els[ref] = new WeakRef(el); }
    memory.signs[ref] = signOf(el);
    if (el.getAttribute('data-strata-ref') !== ref) el.setAttribute('data-strata-ref', ref);
    return ref;
  };

  const pushCandidate = (box, interactive) => {
    if (seen.has(box) || elements.length >= LIMIT || !isVisible(box)) return;
    seen.add(box);
    const r = box.getBoundingClientRect(), ref = refOf(box);
    const el = box instanceof HTMLLabelElement ? box.control : box;      // a styled tick box: the label is what is seen and clicked, the control says what it is
    const item = {
      ref,
      tag: el.tagName.toLowerCase(),
      role: pointed.has(el) ? 'clickable' : roleOf(el),
      name: labelOf(el),
      interactive,
      inViewport: r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw,
      rect: {
        x: Math.round(r.left),
        y: Math.round(r.top),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
    };
    if (el instanceof HTMLAnchorElement && el.href) item.href = el.href.slice(0, 240);
    if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) && el.type !== 'password') {
      if (el.value && !/^(checkbox|radio|button|submit|reset)$/.test(el.type)) item.value = clean(el.value, 100);
      if ('placeholder' in el && el.placeholder) item.placeholder = clean(el.placeholder, 80);
    }
    if (el instanceof HTMLSelectElement) {
      item.value = clean(Array.from(el.selectedOptions, o => o.label || o.text).join(', '), 100);
      item.options = Array.from(el.options, o => clean(o.label || o.text, 60)).filter(Boolean).slice(0, 25);
      if (el.options.length > 25) item.moreOptions = el.options.length - 25;
    }
    if (el instanceof HTMLInputElement && !el.value && ${JSON_FORMATS}[el.type]) item.format = ${JSON_FORMATS}[el.type];
    if ('validationMessage' in el && el.required) item.required = true;
    try { if (el.matches(':user-invalid') && el.validationMessage) item.problem = clean(el.validationMessage, 160); } catch { /* an older browser */ }
    if ('disabled' in el && el.disabled) item.disabled = true;
    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) item.checked = el.checked;
    elements.push(item);
  };

  const LIMIT = 75;
  const pointed = new Set();
  const controls = new Set(all(interactiveSelector).filter(isVisible));
  for (const label of all('label')) if (label.control && ['checkbox', 'radio', 'file'].includes(label.control.type) && !controls.has(label.control) && isVisible(label)) controls.add(label);
  // Things that are plainly made to be clicked and say so only with the hand pointer.
  let looked = 0;
  for (const el of all('div, span, li, td, tr, p, img, svg')) {
    if (++looked > 4000) break;
    const r = el.getBoundingClientRect();
    if (r.bottom < -vh || r.top > vh * 2 || r.width < 4 || r.height < 4 || getComputedStyle(el).cursor !== 'pointer') continue;
    const up = el.parentElement;
    if ((up && getComputedStyle(up).cursor === 'pointer') || el.closest(interactiveSelector) || el.querySelector(interactiveSelector) || !isVisible(el)) continue;
    pointed.add(el); controls.add(el);
  }
  // A long page has more than fits: the ones in view come first, then the nearest. Scrolling brings the others.
  const away = el => { const r = el.getBoundingClientRect(); return r.bottom < 0 ? -r.bottom : r.top > vh ? r.top - vh : 0; };
  let listed = Array.from(controls);
  const leftOut = Math.max(0, listed.length - LIMIT);
  if (leftOut) { const near = new Set(listed.map((el, i) => [away(el), i, el]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, LIMIT).map(x => x[2])); listed = listed.filter(el => near.has(el)); }
  listed.sort((a, b) => a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1);
  // Many pages draw a whole list again after each change. A button that is plainly the same one (the only one of that name, before and now) keeps its ref; two
  // of the same name do not, because the ref could then mean the button of another row.
  const gone = new Map(), fresh = new Map(), add = (map, key, value) => { if (map.has(key)) map.get(key).push(value); else map.set(key, [value]); };
  for (const [ref, w] of Object.entries(memory.els)) if (!w.deref()?.isConnected && memory.signs[ref]) add(gone, memory.signs[ref], ref);
  if (gone.size) {
    for (const el of controls) add(fresh, signOf(el), el);
    for (const [sign, els] of fresh) { const refs = gone.get(sign); if (els.length === 1 && refs?.length && !memory.of.has(els[0])) { redrawn.set(els[0], refs[refs.length - 1]); } }
    for (const [sign, refs] of gone) if (fresh.has(sign)) for (const ref of refs.slice(0, -1)) { delete memory.els[ref]; delete memory.signs[ref]; }
  }
  for (const el of listed) pushCandidate(el, true);
  for (const el of all(landmarkSelector)) {
    if (elements.length >= LIMIT) break;
    pushCandidate(el, false);
  }

  // The text, in the pieces a person sees (a paragraph, a table row), each with its place: a long page is read on by scrolling, and a later report can say
  // which piece is new even when the same words stand elsewhere.
  const blocks = [], shown = new Map(), blockOf = new Map();
  const isShown = el => { if (!shown.has(el)) shown.set(el, el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : isVisible(el)); return shown.get(el); };
  const holder = el => {
    if (blockOf.has(el)) return blockOf.get(el);
    const row = el.closest('tr'); let b = row;
    if (!b) { b = el; while (b.parentElement && /^(inline|contents|ruby)/.test(getComputedStyle(b).display)) b = b.parentElement; }
    blockOf.set(el, b); return b;
  };
  for (const root of roots) {
    const walk = document.createTreeWalker(root === document ? document.body ?? document : root, NodeFilter.SHOW_TEXT);
    let cell = null;
    for (let node = walk.nextNode(); node && blocks.length < 1500; node = walk.nextNode()) {
      const el = node.parentElement;
      if (!el || !node.nodeValue || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA|OPTION|TITLE)$/.test(el.tagName)) continue;
      const last = blocks[blocks.length - 1];
      if (!node.nodeValue.trim()) { if (last) last.text += ' '; continue; }
      if (!isShown(el)) continue;
      const b = holder(el), c = el.closest('td, th');
      if (last?.el === b) last.text += (c !== cell ? ' | ' : '') + node.nodeValue; else blocks.push({ el: b, first: node, text: node.nodeValue });
      blocks[blocks.length - 1].last = node;
      cell = c;
    }
  }
  const text = [];
  for (const b of blocks) {
    const words = clean(b.text, 1600); if (!words) continue;
    let id = memory.blocks.get(b.first); if (!id) memory.blocks.set(b.first, id = ++memory.nextBlock);
    const span = document.createRange(); span.setStart(b.first, 0); span.setEnd(b.last, b.last.nodeValue.length);
    const r = span.getBoundingClientRect();
    text.push({ id, text: words, top: Math.round(r.top), bottom: Math.round(r.bottom) });
  }

  // A check that only a person may pass. The small badge of an invisible check is not one.
  const robot = all('iframe').some(f => /recaptcha\\/(api2|enterprise)\\/(anchor|bframe)|hcaptcha\\.com|challenges\\.cloudflare\\.com|arkoselabs\\.com|geetest\\.com/i.test(f.src) && !/size=invisible/i.test(f.src) && isVisible(f) && f.getBoundingClientRect().height > 30);

  const rawText = clean(document.body?.innerText || '', 3600);
  return {
    title: clean(document.title, 180) || 'Untitled',
    url: String(location.href),
    viewport: {
      width: vw,
      height: vh,
      scrollX: Math.round(window.scrollX || 0),
      scrollY: Math.round(window.scrollY || 0),
      docWidth: Math.round(document.documentElement?.scrollWidth || vw),
      docHeight: Math.round(document.documentElement?.scrollHeight || vh),
    },
    elements,
    leftOut,
    page: memory.page,
    alive: Object.entries(memory.els).filter(([, w]) => { const el = w.deref(); return el?.isConnected && isShown(el); }).map(([ref]) => ref),
    text,
    robot,
    excerpt: rawText,
  };
})()`;

/** Look up the fresh viewport rect + label for a previously assigned `@eN` element (even after scrolling). */
export function resolveRefExpression(ref) {
  const cleanRef = String(ref ?? '').replace(/^@/, '').replace(/[^a-zA-Z0-9_-]/g, '');
  return `(() => {
    const el = ${elementOf(ref)};
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    // What a click at the middle would really land on: a fixed header or a cookie notice may lie over it.
    const over = () => {
      const q = el.getBoundingClientRect(); let top = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
      while (top?.shadowRoot) { const inner = top.shadowRoot.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); if (!inner || inner === top) break; top = inner; }
      if (!top || top === el || el.contains(top) || top.contains(el) || top.closest('label')?.control === el || (el.labels && Array.from(el.labels).some(l => l.contains(top)))) return null;
      return top;
    };
    let cover = over();
    if (cover) { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); cover = over(); }
    const r = el.getBoundingClientRect();
    const label = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.tagName || '').replace(/\\s+/g, ' ').trim().slice(0, 64);
    return {
      ref: '${cleanRef}',
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute('type') || '',
      label,
      covered: cover ? (cover.getAttribute('aria-label') || cover.innerText || cover.id || cover.tagName).replace(/\\s+/g, ' ').trim().slice(0, 60) : null,
      rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
      center: { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) },
    };
  })()`;
}

/** Browser-evaluated visual design & layout QA audit expression (`browser_inspect_design`). */
export const DESIGN_AUDIT_EXPRESSION = `(() => {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const docW = Math.round(document.documentElement?.scrollWidth || vw);
  const docH = Math.round(document.documentElement?.scrollHeight || vh);
  const clean = (s, max = 90) => String(s ?? '').replace(/\\s+/g, ' ').trim().slice(0, max);

  const parseRgba = (str) => {
    const m = String(str || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
  };
  const blend = (fg, bg) => {
    const a = fg[3];
    if (a >= 0.999) return [fg[0], fg[1], fg[2], 1];
    return [
      Math.round(fg[0] * a + bg[0] * (1 - a)),
      Math.round(fg[1] * a + bg[1] * (1 - a)),
      Math.round(fg[2] * a + bg[2] * (1 - a)),
      1,
    ];
  };
  const lum = ([r, g, b]) => {
    const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (c1, c2) => {
    const l1 = lum(c1), l2 = lum(c2);
    return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
  };
  const effectiveBg = (el) => {
    const layers = [];
    let cur = el;
    while (cur && cur instanceof Element) {
      const c = parseRgba(window.getComputedStyle(cur).backgroundColor);
      if (c && c[3] > 0.01) layers.push(c);
      if (c && c[3] >= 0.99) break;
      cur = cur.parentElement;
    }
    let bg = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) bg = blend(layers[i], bg);
    return bg;
  };

  const issues = [];
  const regions = [];

  if (docW > vw + 2) {
    const culprits = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 4 && r.width > 10) {
        culprits.push({
          tag: el.tagName.toLowerCase(),
          ref: el.getAttribute('data-strata-ref') || null,
          label: clean(el.className || el.id || el.tagName),
          overflowPx: Math.round(r.right - vw),
          rect: { x: Math.max(0, Math.round(r.left)), y: Math.max(0, Math.round(r.top)), width: Math.min(vw, Math.round(r.width)), height: Math.round(r.height) },
        });
        if (culprits.length >= 4) break;
      }
    }
    issues.push({
      kind: 'horizontal-overflow',
      severity: 'high',
      summary: 'Page overflows horizontally (' + docW + 'px wide in ' + vw + 'px viewport).',
      culprits,
      rect: culprits[0]?.rect || { x: 0, y: 0, width: vw, height: Math.min(120, vh) },
    });
  }

  let contrastChecked = 0;
  for (const el of document.querySelectorAll('h1, h2, h3, h4, p, a, button, label, span, li, td, th')) {
    if (contrastChecked >= 120 || issues.filter(i => i.kind === 'low-contrast').length >= 5) break;
    const directText = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
    if (!directText) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 6 || r.height < 6 || r.bottom <= 0 || r.top >= vh * 3) continue;
    const cs = window.getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity || '1') < 0.2) continue;
    const fgRaw = parseRgba(cs.color);
    if (!fgRaw) continue;
    const bg = effectiveBg(el);
    const fg = blend(fgRaw, bg);
    const cr = ratio(fg, bg);
    const fs = parseFloat(cs.fontSize || '16');
    const bold = Number(cs.fontWeight) >= 700 || cs.fontWeight === 'bold';
    const minCr = (fs >= 24 || (fs >= 18.5 && bold)) ? 3.0 : 4.5;
    contrastChecked++;
    if (cr < minCr) {
      issues.push({
        kind: 'low-contrast',
        severity: cr < 2.5 ? 'high' : 'medium',
        ref: el.getAttribute('data-strata-ref') || null,
        summary: 'Low text contrast ' + cr + ':1 (needs ' + minCr + ':1) on "' + clean(directText, 44) + '"',
        rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
      });
    }
  }

  for (const el of document.querySelectorAll('button, a[href], input, select, [role="button"]')) {
    if (issues.filter(i => i.kind === 'tiny-target').length >= 3) break;
    const r = el.getBoundingClientRect();
    if (r.width >= 4 && r.height >= 4 && (r.width < 24 || r.height < 22) && r.bottom > 0 && r.top < vh * 2) {
      issues.push({
        kind: 'tiny-target',
        severity: 'low',
        ref: el.getAttribute('data-strata-ref') || null,
        summary: 'Small interactive target (' + Math.round(r.width) + 'x' + Math.round(r.height) + 'px) on "' + clean(el.innerText || el.getAttribute('aria-label') || el.tagName, 36) + '"',
        rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
      });
    }
  }

  for (const img of document.querySelectorAll('img')) {
    if (img.complete && img.naturalWidth === 0) {
      const r = img.getBoundingClientRect();
      issues.push({
        kind: 'broken-image',
        severity: 'high',
        summary: 'Broken image: ' + clean(img.alt || img.src, 60),
        rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.max(24, Math.round(r.width)), height: Math.max(24, Math.round(r.height)) },
      });
    }
  }

  for (const [label, sel] of [
    ['Navigation', 'header, nav'],
    ['Hero heading', 'h1, main h2'],
    ['Primary action', 'button, a[href], [role="button"]'],
    ['Main layout', 'main, section, article, canvas'],
  ]) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width >= 12 && r.height >= 12 && r.bottom > 0 && r.top < vh) {
      regions.push({
        label,
        ref: el.getAttribute('data-strata-ref') || null,
        rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(Math.min(r.width, vw - Math.max(0, r.left))), height: Math.round(Math.min(r.height, vh - Math.max(0, r.top))) },
      });
    }
  }

  const bodyStyle = document.body ? window.getComputedStyle(document.body) : null;
  const h1 = document.querySelector('h1');
  const h1Style = h1 ? window.getComputedStyle(h1) : null;

  return {
    viewport: { width: vw, height: vh, docWidth: docW, docHeight: docH },
    palette: {
      bodyBg: bodyStyle?.backgroundColor || '',
      bodyColor: bodyStyle?.color || '',
      fontFamily: clean(bodyStyle?.fontFamily || '', 80),
      h1Size: h1Style?.fontSize || null,
    },
    issueCount: issues.length,
    issues,
    regions,
  };
})()`;

const READ_CHARS = 2400;
/** What the model is told about: things to act on, and pictures. Headings and sections are in the text already. */
const worth = el => el.interactive !== false || ['img', 'canvas'].includes(el.tag);
const siteOf = url => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.origin : null; } catch { return null; } };
const ROBOT_NOTE = 'This page has a "not a robot" check. Do not try to pass it: use browser_handover, so the person can.';

/** The text from where the page is scrolled to, as far as one answer holds. `told` remembers the pieces that were given. */
function readFrom(snap, told, limit = READ_CHARS) {
  const list = snap.text ?? [], first = list.findIndex(b => b.bottom > 0), start = first < 0 ? list.length : first, out = [];
  let size = 0, at = start;
  for (; at < list.length; at++) {
    const b = list[at]; if (told.get(b.id) === b.text) continue;
    if (size && size + b.text.length > limit) break;
    out.push(b.text.slice(0, limit)); told.set(b.id, b.text); size += b.text.length + 1;
  }
  const below = list.slice(at).reduce((n, b) => n + (told.get(b.id) === b.text ? 0 : b.text.length), 0);
  return { text: out.join('\n'), above: start > 0, below };
}

/** Format snapshot data into compact `@eN` text lines for LLM consumption. */
export function formatSnapshotForModel(snap, consoleErrors = []) {
  if (!snap) return 'No page is open.';
  const lines = [
    `Page: ${snap.title}`,
    `URL: ${snap.url}`,
    `Viewport: ${snap.viewport.width}x${snap.viewport.height} (scroll ${snap.viewport.scrollY}/${snap.viewport.docHeight}px)`,
  ];
  if (consoleErrors.length) {
    lines.push(`Console errors (${consoleErrors.length}): ${consoleErrors.slice(-4).join(' | ')}`);
  }
  if (snap.robot) lines.push(ROBOT_NOTE);
  const list = (snap.elements ?? []).filter(worth), site = siteOf(snap.url);
  if (list.length) {
    lines.push('', 'Elements (use the ref, like "e1"):');
    for (const el of list) lines.push(`@${el.ref} ${describeElement(el, site)}${el.inViewport === false ? ' [offscreen]' : ''}`);
    if (snap.leftOut) lines.push(`(${snap.leftOut} more further away: scroll to reach them)`);
  }
  snap.told = new Map();
  if (snap.text) {
    const read = readFrom(snap, snap.told);
    if (read.text) lines.push('', read.above ? 'Text from here on:' : 'Text:', read.text);
    if (read.below > 0) lines.push(`(about ${read.below} more characters below: scroll down to read on)`);
  } else if (snap.excerpt) lines.push('', 'Text:', snap.excerpt.slice(0, READ_CHARS));
  return lines.join('\n');
}

/** One element in words. */
function describeElement(el, site = null) {
  const href = el.href && site && el.href.startsWith(`${site}/`) ? el.href.slice(site.length) : el.href;
  return [
        el.role,
        el.name ? `"${el.name}"` : '',
        el.value !== undefined ? `value="${el.value}"` : '',
        el.placeholder && !el.value ? `placeholder="${el.placeholder}"` : '',
        el.options?.length ? `choices: ${el.options.join(' | ')}${el.moreOptions ? ` | and ${el.moreOptions} more` : ''}` : '',
        el.format ? `empty, write it as ${el.format}` : '',
        el.required && !el.value && el.checked !== true ? '[required]' : '',
        el.problem ? `[NOT ACCEPTED: ${el.problem}]` : '',
        href ? `-> ${href.length > 120 ? `${href.slice(0, 117)}...` : href}` : '',
        el.disabled ? '[disabled]' : '',
        el.checked === true ? '[checked]' : el.checked === false ? '[unchecked]' : '',
        el.tag === 'canvas' ? `(at ${el.rect.x},${el.rect.y} size ${el.rect.width}x${el.rect.height})` : '',
  ].filter(Boolean).join(' ');
}

/**
 * What a step changed, for a model that has already read the page. The whole page after every click was about 700 tokens: 46 steps filled 53,000, and a small
 * computer needed 14 seconds to read each one. Another page, or one where most things changed, is given in full.
 */
export function formatChangeForModel(before, snap, consoleErrors = [], { scrolled = false } = {}) {
  if (!snap) return 'No page is open.';
  if (!before || before.page !== snap.page || before.url !== snap.url) return formatSnapshotForModel(snap, consoleErrors);
  const site = siteOf(snap.url), list = snap.elements.filter(worth), was = new Map(before.elements.map(e => [e.ref, e]));
  const here = new Set([...snap.elements.map(e => e.ref), ...(snap.alive ?? [])]), known = new Set([...was.keys(), ...(before.heard ?? [])]);
  const changed = [], added = [], shown = [];
  for (const el of list) {
    const old = was.get(el.ref), words = describeElement(el, site);
    if (!known.has(el.ref)) added.push(`@${el.ref} ${words}`);
    else if (old && describeElement(old, site) !== words) changed.push(`@${el.ref} ${words}`);
    else if (scrolled && el.inViewport && !old?.inViewport) shown.push(`@${el.ref}${el.name ? ` "${el.name.slice(0, 40)}"` : ''}`);   // it was described before: the name is enough to find it again
  }
  const gone = before.elements.filter(e => worth(e) && !here.has(e.ref)).map(e => `@${e.ref} ${e.role}${e.name ? ` "${e.name.slice(0, 40)}"` : ''}`);
  if (!scrolled && changed.length + added.length > Math.max(12, list.length * 0.6)) return formatSnapshotForModel(snap, consoleErrors);
  snap.heard = known; snap.told = before.told ?? new Map();
  // A piece of text is news when the page now has those words more often than before: a list that was drawn again with the same rows says nothing.
  const count = new Map(); for (const b of before.text ?? []) count.set(b.text, (count.get(b.text) ?? 0) + 1);
  const same = new Map((before.text ?? []).map(b => [b.id, b.text])), news = [];
  for (const b of snap.text ?? []) if (same.get(b.id) === b.text) count.set(b.text, count.get(b.text) - 1);
  for (const b of snap.text ?? []) {
    if (same.get(b.id) === b.text) continue;
    if ((count.get(b.text) ?? 0) > 0) { count.set(b.text, count.get(b.text) - 1); if ([...snap.told.values()].includes(b.text)) snap.told.set(b.id, b.text); continue; }
    news.push(b);
  }
  let size = 0; const text = [];
  for (const b of news) { if (size > 1500) break; text.push(b.text.slice(0, 1500)); snap.told.set(b.id, b.text); size += b.text.length; }
  const out = [`Same page: ${snap.title}${scrolled ? ` (scroll ${snap.viewport.scrollY}/${snap.viewport.docHeight}px)` : ''}`];
  if (snap.robot && !before.robot) out.push(ROBOT_NOTE);
  if (changed.length) out.push('Changed:', ...changed);
  if (added.length) out.push('New:', ...added);
  if (shown.length) out.push(`Now in view: ${shown.join(', ')}`);
  if (gone.length) out.push(`Gone: ${gone.slice(0, 20).join(', ')}${gone.length > 20 ? `, and ${gone.length - 20} more` : ''}`);
  if (text.length) out.push('New text:', ...text);
  if (text.length < news.length) out.push('(more new text: browser_snapshot shows the whole page)');
  if (scrolled) {
    const read = readFrom(snap, snap.told);
    if (read.text) out.push('Text from here on:', read.text);
    if (read.below > 0) out.push(`(about ${read.below} more characters below)`);
  }
  if (consoleErrors.length) out.push(`New console errors: ${consoleErrors.slice(-3).join(' | ')}`);
  if (out.length === 1) out.push('Nothing on the page changed.');
  return out.join('\n');
}

/** Format `DESIGN_AUDIT_EXPRESSION` output into actionable design feedback for the model. */
export function formatDesignAuditForModel(audit, consoleErrors = []) {
  if (!audit) return 'Could not audit page design.';
  const lines = [
    `Design & Layout Audit (${audit.viewport.width}x${audit.viewport.height}, document ${audit.viewport.docWidth}x${audit.viewport.docHeight}px)`,
    `Typography & Surface: font=${audit.palette.fontFamily || 'default'}, bg=${audit.palette.bodyBg}, text=${audit.palette.bodyColor}${audit.palette.h1Size ? `, h1=${audit.palette.h1Size}` : ''}`,
  ];
  if (consoleErrors.length) {
    lines.push(`Runtime/Console errors (${consoleErrors.length}):`);
    for (const err of consoleErrors.slice(-5)) lines.push(`  - ${err}`);
  }
  if (!audit.issues.length && !consoleErrors.length) {
    lines.push('Automated checks: 0 contrast, overflow, clipping, or broken-image issues detected.');
  } else if (audit.issues.length) {
    lines.push(`Detected ${audit.issues.length} layout/design issue(s):`);
    for (const issue of audit.issues) {
      lines.push(`  - [${issue.severity.toUpperCase()}] ${issue.ref ? `@${issue.ref} ` : ''}${issue.summary}`);
    }
  }
  return lines.join('\n');
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Render a clean, responsive HTML page for `browser_search` results so the user sees the search & clicks live in the sidebar. */
export function renderSearchResultsHtml(query, sources = []) {
  const cards = sources.length
    ? sources.map((s, idx) => {
        let host = '';
        try { host = new URL(s.url).hostname.replace(/^www\./, ''); } catch { host = s.url; }
        return `<article class="result">
          <div class="meta"><span class="rank">${idx + 1}</span><span class="host">${escHtml(host)}</span></div>
          <h2><a href="${escHtml(s.url)}">${escHtml(s.title || s.url)}</a></h2>
          ${s.snippet ? `<p>${escHtml(s.snippet)}</p>` : ''}
        </article>`;
      }).join('\n')
    : `<div class="empty">No search results matched "${escHtml(query)}". Try refining your search terms.</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(query)} — Web Search</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 28px 36px 56px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif;
    background: #f8fafc; color: #0f172a; line-height: 1.55;
  }
  header {
    max-width: 780px; margin: 0 auto 22px; padding-bottom: 16px;
    border-bottom: 1px solid #e2e8f0;
    display: flex; align-items: center; gap: 12px;
  }
  .pill {
    flex: 1; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 999px;
    padding: 9px 18px; font-size: 14px; font-weight: 500; color: #0f172a;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  }
  .count { font-size: 12px; color: #64748b; font-weight: 500; }
  main { max-width: 780px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
  .result {
    background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px;
    padding: 15px 18px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
  }
  .meta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #475569; margin-bottom: 4px; }
  .rank {
    display: inline-flex; align-items: center; justify-content: center;
    width: 18px; height: 18px; border-radius: 999px; background: #f1f5f9; color: #334155; font-weight: 600; font-size: 11px;
  }
  h2 { margin: 0 0 6px; font-size: 16px; line-height: 1.35; }
  h2 a { color: #0284c7; text-decoration: none; }
  h2 a:hover { text-decoration: underline; }
  p { margin: 0; font-size: 13.5px; color: #334155; }
  .empty { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 24px; color: #475569; }
</style>
</head>
<body>
  <header>
    <div class="pill">${escHtml(query)}</div>
    <span class="count">${sources.length} results</span>
  </header>
  <main>${cards}</main>
</body>
</html>`;
}
