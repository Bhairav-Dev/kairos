/**
 * Saved logins: Kairos signs in to a site by itself, the way a password manager does, and the model never sees the password.
 *
 * A login is a vault secret (vault.mjs) with `login: { username, auto, remember }`: the password sealed like any secret, used only on its sites.
 * When a page of such a site has loaded in Kairos's browser (the side panel's, or the agent's), and it shows a sign-in form:
 * - the user name (or e-mail) and the password are put into the form by the host, through the browser, not through the model;
 * - "remember me" / "keep me signed in" is ticked when the login says so, and the form is sent;
 * - a sign-in in two steps (the e-mail first, then the password on the next page) is followed;
 * - a site is tried at most twice in ten minutes, so a wrong password or a changed page does not loop; a code sent by text or mail, or a
 *   "prove you are human" check, is left to the person.
 * Only https pages (and localhost, for testing) are filled, and only on the sites the login names, so a look-alike site gets nothing.
 * Together with the kept browser profile (visual-browser.mjs `homeProfile`), a site that remembers the sign-in stays signed in across restarts.
 */
import { allowed } from './vault.mjs';

const TRIES = 2, WINDOW_MS = 10 * 60_000;

/** What is on the page: a visible password field, a user-name field, or neither. Runs in the page; returns plain data only. */
export const LOOK = `(() => {
  const shown = el => { if (!el || el.disabled || el.readOnly) return false; const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const pw = [...document.querySelectorAll('input[type=password]')].find(shown);
  const user = [...document.querySelectorAll('input[autocomplete=username],input[autocomplete=email],input[type=email],input[name*=user i],input[name*=email i],input[name*=login i],input[id*=user i],input[id*=email i],input[id*=login i]')].find(el => shown(el) && el.type !== 'password' && el.type !== 'hidden' && el.type !== 'checkbox');
  return { password: !!pw, user: !!user, filled: !!(pw && pw.value) };
})()`;

/** The page script that fills and sends the form. The values arrive as JSON in the expression and are not kept by the page script. */
export function fillScript({ username, password = null, remember = true, submit = true }) {
  return `(() => {
  const V = ${JSON.stringify({ username, password, remember, submit })};
  const shown = el => { if (!el || el.disabled || el.readOnly) return false; const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const put = (el, value) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; el.focus(); set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const pw = [...document.querySelectorAll('input[type=password]')].find(shown);
  const scope = pw?.form ?? document;
  const users = [...scope.querySelectorAll('input[autocomplete=username],input[autocomplete=email],input[type=email],input[name*=user i],input[name*=email i],input[name*=login i],input[id*=user i],input[id*=email i],input[id*=login i],input[type=text]')].filter(el => shown(el) && el.type !== 'password');
  const user = users[0] ?? null;
  let did = [];
  if (user && !user.value) { put(user, V.username); did.push('user'); }
  if (pw && V.password) { put(pw, V.password); did.push('password'); }
  if (V.remember) {
    const boxes = [...document.querySelectorAll('input[type=checkbox]')];
    const words = el => [el.name, el.id, el.getAttribute('aria-label'), el.closest('label')?.innerText, el.id ? document.querySelector('label[for="' + CSS.escape(el.id) + '"]')?.innerText : ''].join(' ');
    const box = boxes.find(el => /remember|keep me|stay signed|stay logged|trust this/i.test(words(el)));
    if (box && !box.checked) { box.click(); did.push('remember'); }
  }
  if (V.submit && did.length) {
    const form = (pw ?? user)?.form;
    const buttons = [...(form ?? document).querySelectorAll('button,input[type=submit]')].filter(shown);
    const go = buttons.find(b => b.type === 'submit') ?? buttons.find(b => /sign in|log ?in|continue|next|submit/i.test(b.innerText || b.value || ''));
    if (go) { go.click(); did.push('sent'); } else if (form?.requestSubmit) { form.requestSubmit(); did.push('sent'); }
  }
  return did;
})()`;
}

export function createSiteLogins({ vault, now = Date.now, said = () => {} }) {
  const tries = new Map();      // `${session}|${host}` → times tried

  /** The saved login that may be used on this address, or null. */
  function loginFor(url, { auto = true } = {}) {
    let u; try { u = new URL(url); } catch { return null; }
    if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return null;
    return vault.list().find(s => s.login && (!auto || s.login.auto) && allowed(s.sites, url)) ?? null;
  }

  /** Fills a sign-in form on the page if a saved login is for it. Returns what was done, or null. */
  async function onPage({ sessionId, url, evaluate, force = false }) {
    const login = loginFor(url, { auto: !force });
    if (!login) return null;
    const key = `${sessionId}|${new URL(url).host}`, recent = (tries.get(key) ?? []).filter(t => now() - t < WINDOW_MS);
    if (!force && recent.length >= TRIES) return null;
    const look = await evaluate(LOOK);
    if (!look?.password && !look?.user) return null;
    if (look.filled && !force) return null;
    tries.set(key, [...recent, now()]);
    const password = look.password ? await vault.use(login.name, url) : null;
    const did = await evaluate(fillScript({ username: login.login.username, password, remember: login.login.remember }));
    const result = { site: new URL(url).host, login: login.name, steps: Array.isArray(did) ? did : [] };
    said(result);
    return result;
  }

  return { loginFor, onPage };
}
