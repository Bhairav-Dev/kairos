/**
 * Was that said to Kairos? The way a person in the room would tell.
 *
 * - Its name starts a conversation ("Kairos, ..." or "... Kairos?"). Speech recognisers hear the name a few ways; those count too.
 * - While a conversation is open (it spoke or was spoken to in the last `openSeconds`), what is said is for it, unless the words go to someone
 *   else ("Honey, ...", "Hey Sam, ..."), or it is only a sound of listening ("mm-hm", "yeah") while Kairos is talking.
 * - Its own voice coming back through the microphone is not the person: words that match what it is saying right now are left alone.
 * - "Stop", "wait", "hold on" while it talks: it stops and listens, and sends nothing.
 * - "Thanks, that's all", "bye": answered, then the conversation closes.
 * Anything else is not for it: shown as heard, not answered.
 */

const NAME_FORMS = ['kairos', 'kyros', 'kiros', 'cairos', 'chiros', 'kairo', 'kyro', 'cairo', 'kairus', 'kyrus', 'chyros', 'chiros', 'kairós', 'kaiross'];
const NAME_PAIRS = [['kai', 'ross'], ['kai', 'ros'], ['ky', 'ross'], ['kai', 'roast'], ['ky', 'rose'], ['kai', 'rose']];
const OTHERS = new Set(['honey', 'babe', 'baby', 'mom', 'mum', 'dad', 'son', 'buddy', 'dude', 'bro', 'sweetie', 'darling', 'sir', 'guys', 'mama', 'papa', 'grandma', 'grandpa']);
const LISTENING = /^(?:m+(?:-?h?m+)?|h+m+|uh[- ]?huh|mhm+|yeah|yep|yes|ok(?:ay)?|right|sure|wow|oh|ah|uh|um|ha(?:ha)*|nice|cool|got it|i see)[.!?,]*$/i;
const STOP = /^(?:(?:ok(?:ay)?|hey|no|wait)[,.]?\s+)?(?:stop|wait|hold on|hang on|pause|shush|be quiet|quiet|shut up|enough|never ?mind|cancel(?: that)?|one (?:sec(?:ond)?|moment|minute))(?:[,.]?\s+(?:please|kairos|for a (?:sec(?:ond)?|moment|minute)))*[.!?]*$/i;
const BYE = /\b(?:that'?s (?:all|it)(?: for now)?|bye|goodbye|good night|see you(?: later)?|talk (?:to you )?later|we'?re done|i'?m done|that will be all)\b[.!?]*$/i;

const words = text => String(text ?? '').toLowerCase().replace(/[’']/g, "'").match(/[a-z0-9']+/g) ?? [];
function nearName(w) {
  if (NAME_FORMS.includes(w)) return true;
  if (w.length < 5 || w.length > 8) return false;
  // One letter off "kairos" (kairus, kairas) counts; "carlos" or "cairns" do not.
  let diff = 0; const target = 'kairos';
  if (w.length !== target.length) return false;
  for (let i = 0; i < w.length; i++) if (w[i] !== target[i]) diff++;
  return diff === 1 && w.startsWith('ka');
}

/** Says where the name is: `null`, or the text without it ("Kairos, what time is it" → "what time is it"). */
export function findName(text) {
  const ws = words(text);
  let at = ws.findIndex(nearName), span = 1;
  if (at < 0) {
    at = ws.findIndex((w, i) => NAME_PAIRS.some(([a, b]) => w === a && ws[i + 1] === b));
    span = 2;
  }
  if (at < 0) return null;
  const parts = String(text).split(/\s+/);
  // Drop the name and a greeting right before it ("hey", "ok") only at the start or end; inside a sentence it stays ("ask Kairos").
  if (at <= 1 || at + span >= ws.length) {
    let from = at, to = at + span;
    if (at === 1 && ['hey', 'ok', 'okay', 'hi', 'yo', 'so'].includes(ws[0])) from = 0;
    else if (at === 1) return { rest: String(text).trim() };
    const ending = to >= ws.length ? (/[.!?]+$/.exec(parts.at(-1) ?? '')?.[0] ?? '') : '';   // "…, Kairos?" keeps its question mark
    const cleaned = ([...parts.slice(0, from), ...parts.slice(to)].join(' ').replace(/^[\s,.!?]+/, '').replace(/[\s,]+([.!?]*)$/, '$1').trim() + ending).replace(/([.!?])[.!?]+$/, '$1');
    return { rest: /[a-z0-9]/i.test(cleaned) ? cleaned[0].toUpperCase() + cleaned.slice(1) : '' };
  }
  return { rest: String(text).trim() };
}

/** "Honey, ...", "Hey Sam, ...": the words go to someone in the room. */
export function toSomeoneElse(text) {
  // "Honey did you…": the recogniser often leaves out the comma after a word like this.
  const lead = /^\s*(?:(?:hey|hi|ok|okay|yo)\s+)?([A-Za-z]+)\b/.exec(String(text));
  if (lead && OTHERS.has(lead[1].toLowerCase()) && String(text).trim().split(/\s+/).length > 1) return true;
  const m = /^\s*(?:(?:hey|hi|ok|okay|yo)\s+)?([A-Za-z]+)\s*[,!?]/.exec(String(text));
  if (!m) return false;
  const w = m[1].toLowerCase();
  if (nearName(w)) return false;
  if (OTHERS.has(w)) return true;
  // A capitalised name the recogniser wrote before a comma, at the start: "Sam, did you feed the dog?"
  return /^[A-Z][a-z]{2,}$/.test(m[1]) && !['Yes', 'Yeah', 'Okay', 'Well', 'So', 'Now', 'Then', 'Also', 'Wait', 'Sorry', 'Please', 'Thanks', 'Right', 'Sure', 'Great', 'Cool', 'Nice', 'Actually', 'Hmm', 'Alright', 'Perfect', 'Good', 'Fine', 'Hello', 'Hey', 'Hi'].includes(m[1]);
}

/** How much of `heard` is in what Kairos was saying (0 to 1): its own voice back through the microphone scores high. */
export function overlap(heard, spoken) {
  const h = words(heard), s = new Set(words(spoken));
  if (!h.length || !s.size) return 0;
  return h.filter(w => s.has(w)).length / h.length;
}

/**
 * The listener's memory of one conversation. `judge(text, { speaking })` returns
 * `{ for: 'me' | 'other' | 'echo' | 'listening' | 'empty', act: 'answer' | 'stop' | 'none', text, why, closes }`.
 */
export function createConversation({ openSeconds = 30, now = Date.now, nameRequired = false } = {}) {
  let lastAt = 0;
  const said = [];            // what Kairos said lately: { text, until }

  const open = () => lastAt > 0 && now() - lastAt < openSeconds * 1000;
  const recentSpeech = () => { const t = now(); while (said.length && said[0].until < t - 4000) said.shift(); return said.map(s => s.text).join(' '); };

  return {
    /** Kairos says this, for about `seconds`: keeps the conversation open, and its words are known as its own. */
    saying(text, seconds = 3) { const t = now(); said.push({ text: String(text), until: t + seconds * 1000 }); lastAt = Math.max(lastAt, t + seconds * 1000); },
    /** The person was answered or asked something: the conversation stays open from now. */
    touch() { lastAt = Math.max(lastAt, now()); },
    close() { lastAt = 0; },
    get open() { return open(); },
    judge(text, { speaking = false } = {}) {
      const t = String(text ?? '').trim();
      if (!/[a-z0-9]/i.test(t)) return { for: 'empty', act: 'none', text: '', why: 'no words' };
      const echo = recentSpeech();
      if (echo && overlap(t, echo) >= 0.6 && words(t).length >= 2) return { for: 'echo', act: 'none', text: t, why: 'its own voice' };
      const named = findName(t);
      if (speaking && STOP.test(t.replace(/\bkairos\b[,.]?/i, '').trim() || t)) { lastAt = now(); return { for: 'me', act: 'stop', text: t, why: 'asked to stop' }; }
      if (named) {
        lastAt = now();
        const rest = named.rest;
        if (!rest) return { for: 'me', act: 'none', text: t, why: 'called by name', listening: true };
        return { for: 'me', act: 'answer', text: rest, why: 'called by name', closes: BYE.test(rest) };
      }
      if (toSomeoneElse(t)) return { for: 'other', act: 'none', text: t, why: 'said to someone else' };
      if (!open() || nameRequired && !open()) return { for: 'other', act: 'none', text: t, why: 'not in a conversation' };
      if (speaking && LISTENING.test(t)) return { for: 'listening', act: 'none', text: t, why: 'just listening' };
      // One word over its voice that is not a sound of listening is someone cutting in ("stop" heard as "top"): it stops and listens.
      if (speaking && words(t).length === 1) { lastAt = now(); return { for: 'me', act: 'stop', text: t, why: 'cut in' }; }
      lastAt = now();
      return { for: 'me', act: 'answer', text: t, why: 'in the conversation', closes: BYE.test(t) };
    },
  };
}

/** The note sent with a spoken message, so the reply is something to say rather than to read. */
export const VOICE_NOTE = '\n\n[Said out loud. Answer the way you would talk: a few short, plain sentences, no headings, lists, tables or code unless asked. If something must be written out (code, a long list), write it and say in one sentence that it is in the chat.]';
