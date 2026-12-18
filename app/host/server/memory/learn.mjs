/**
 * From a chat to facts (docs/MEMORY.md, step 2). The model only names facts and answers small questions; code decides what is kept:
 *
 * 1. find: the model names what is worth keeping, each with the person's exact words;
 * 2. check by code: those words must be in one of the person's own messages, outside pasted text, and hold no secret;
 * 3. check by the model: does the quote by itself say this? Only a yes is kept;
 * 4. join: new, the same, changed, finished, or in conflict with what is known.
 *
 * Measured with the everyday model before this was written: docs/MEMORY.md.
 */
import { KINDS, TYPES, subjectKey } from './facts-store.mjs';
import { STOP } from './index-store.mjs';

const PART_CHARS = 6000, MINE_CHARS = 3000, KAIROS_CHARS = 300, MAX_OLD = 12;
const norm = s => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const words = s => [...new Set(norm(s).split(' ').filter(w => w.length > 2 && !STOP.has(w)).map(w => w.slice(0, 5)))];

/** A message without what was pasted into it: fenced or quoted blocks, quoted lines, pictures. What is left is what the person wrote. */
export function ownWords(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' [pasted] ').replace(/"""[\s\S]*?("""|$)/g, ' [pasted] ').replace(/<<<[\s\S]*?(>>>|$)/g, ' [pasted] ')
    .replace(/<(pasted|document|file|page|quote)[^>]*>[\s\S]*?(<\/\1>|$)/gi, ' [pasted] ')
    .replace(/^\s*>.*$/gm, ' ').replace(/data:[\w/+.-]+;base64,[\w+/=]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

/** Something that must never be remembered: a password, key or card number. The words alone ("the API key expired") are fine. */
export function looksSecret(text) {
  const t = String(text ?? '');
  return /\b(pass(word|code|phrase)?|pin|secret|token|cvv|api[ _-]?key|access[ _-]?key)\b\s*(is|=|:|are)\s*\S{4,}/i.test(t)
    || /\b(sk|pk|ghp|gho|xox[abp]|AKIA|AIza|hf)[-_]?[A-Za-z0-9_-]{12,}/.test(t) || /\b(?=[A-Za-z0-9_+/=-]*\d)(?=[A-Za-z0-9_+/=-]*[A-Za-z])[A-Za-z0-9_+/=-]{24,}\b/.test(t)
    || /\b(?:\d[ -]?){13,19}\b/.test(t) || /-----BEGIN/.test(t);
}

/** An order for this chat ("Change the headline…", "now delete the second line"), not a standing wish ("from now on…", "always…"). */
export const isJob = quote => { const parts = String(quote).split(/(?<=[.!?])\s+|\n+/).filter(s => /\p{L}/u.test(s)); return parts.length > 0 && parts.every(isOrder); };
const isOrder = quote => /^\W*((ok|okay|and|now|then|please|can you|could you|kairos)\W+)*(add|build|change|check|compare|convert|copy|create|crop|cut|delete|download|draw|edit|explain|find|fix|generate|install|look (up|for|at)|make|move|open|read|remove|rename|replace|resize|run|save|search|show|summari[sz]e|translate|turn|update|use|write)\b/i.test(quote)
  && !/\b(always|never|from now on|every(thing|where| time)?|whenever|in (the )?future|each time|for all|in general|unless|by default)\b/i.test(quote);

/** The day of a moment where the person is, as 2026-11-03. */
export const localDay = at => { const d = new Date(at ?? NaN); return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const weekday = day => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' });

/** The unread messages of a chat, in parts the model can read at once. Each part starts with the two messages before it, for the sense only. */
export function chatParts(session, read = []) {
  const known = new Set(read), msgs = (Array.isArray(session?.messages) ? session.messages : []).filter(m => m && ['user', 'assistant'].includes(m.role) && !m.demo && typeof m.content === 'string' && !/^(SCRIPT:|\/)/.test(m.content.trim()));
  const parts = []; let part = null;
  msgs.forEach((m, i) => {
    if (known.has(String(m.id))) return;
    const own = m.role === 'user' ? ownWords(m.content) : m.content.replace(/\s+/g, ' ').trim();
    const day = localDay(m.at) ?? localDay(session.updatedAt), text = m.role === 'user' ? (own.length > MINE_CHARS ? `${own.slice(0, MINE_CHARS * 2 / 3)} … ${own.slice(-MINE_CHARS / 3)}` : own) : own.slice(0, KAIROS_CHARS);
    if (part && (part.chars + text.length > PART_CHARS || part.day !== day)) part = null;
    if (!part) {
      part = { day, chars: 0, ids: [], lines: [], mine: new Map() }; parts.push(part);
      for (const b of msgs.slice(Math.max(0, i - 2), i)) part.lines.push(`(earlier) ${b.role === 'user' ? 'PERSON' : 'KAIROS'}: ${(b.role === 'user' ? ownWords(b.content) : b.content).replace(/\s+/g, ' ').slice(0, KAIROS_CHARS)}`);
    }
    part.ids.push(String(m.id)); part.chars += text.length;
    const n = part.ids.length;
    if (text) part.lines.push(`[${n}] ${m.role === 'user' ? 'PERSON' : 'KAIROS'}: ${text}`);
    if (m.role === 'user') part.mine.set(n, { id: String(m.id), at: m.at ?? session.updatedAt ?? null, text: own, before: msgs[i - 1]?.role === 'assistant' ? msgs[i - 1].content.replace(/\s+/g, ' ').slice(0, 200) : '' });
  });
  return parts.map(p => ({ ...p, worth: [...p.mine.values()].some(m => words(m.text).length >= 2) }));
}

export const FIND = `You read one chat between a person and their assistant Kairos and write down what is worth remembering for years.
Write one JSON object per line and nothing else. Fields:
kind: "fact" (something true about the person, their work, people or things), "decision", "preference" (how they want things done), "todo" (something the person still has to do), or "done" (something earlier that is now finished)
subject: the person, product, shop or thing it is about, 1 to 3 words; "me" when it is about the PERSON themselves
type: "person", "project", "product", "shop", "supplier", "tool", "place", "self" or "other"
text: the fact in one short sentence that can be understood alone: names instead of "it" or "they", full dates for days that were named; do not add when or that it was said
due: for a todo or something planned, its day as YYYY-MM-DD, else null
quote: the exact words of the PERSON that show it, copied letter for letter
msg: the number of that message
Rules: only what the PERSON states as true or decided in a numbered message. Not: ideas of KAIROS the person did not accept, maybes, questions, jokes, small talk, one-off requests to KAIROS, or anything pasted. One fact per line: a date, a cost, a price and a reason are four lines, not one. If nothing is worth remembering, write NOTHING.`;

export const SPLIT = `Each numbered item is one line of a memory. When a line holds several things that could change separately (a date and a price, a day and a wage, a name and a job), write each as a line of its own; otherwise write it once, unchanged. Lists of the same kind stay together ("sells pots and planters"). Every line names who or what it is about and can be understood alone. Add nothing.
Write one JSON object per line and nothing else: {"item":1,"text":"..."}`;
/** Could this line hold more than one thing? Only such lines are worth the question. */
export const looksDouble = text => /\b(and|but|who|which)\b|[;,]/i.test(text) || (String(text).match(/\d[\d,.]*/g) ?? []).length > 1;

export const CHECK = `For each numbered item, read what a PERSON said on that DAY (KAIROS is what they were answering) and the CLAIM made from it. Is the claim something the person really states or has decided? Write one line per item, only: number, then yes or no.
yes: they say it, also in other words, with the date worked out, or with the name of what they mean filled in.
no: it was a question, a maybe, something they are still thinking about, a joke or sarcasm, only KAIROS said it, or the claim adds something they did not say.`;
export const CHANGED = 'For each numbered item, read what a person said. Do they themselves say that something changed, moved, stopped, was replaced or decided anew, or is different from before? Just stating something is no. Write one line per item, only: number, then yes or no.';
export const JOIN = `You keep a memory of facts. For each NEW fact decide how it relates to the OLD facts. Write one JSON object per line, one per NEW fact, nothing else: {"new":"n1","op":"...","old":"o1" or null}
op is one of:
"same": an old fact already says it
"replace": because of the new fact the old one is no longer true: another date, price, place or person for the same thing, or it stopped
"close": it says an old to-do is done
"conflict": both cannot be true, and the new one does not sound like a change
"add": none of these; the old facts stay true beside it
A fact about another person, product or thing is "add", even when the names are alike. Another detail of the same thing is "add".`;

/** The JSON objects in an answer, whether one per line, in a list, or in a code fence. */
export function readObjects(text) {
  const out = [], t = String(text ?? ''); let depth = 0, start = -1, inString = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue; }
    if (c === '"' && depth) inString = true;
    else if (c === '{') { if (!depth++) start = i; }
    else if (c === '}' && depth && !--depth) { try { out.push(JSON.parse(t.slice(start, i + 1))); } catch { /* not one */ } }
  }
  return out;
}
/** "1. yes", "2 no"…; asked one thing only, the model often says just "yes". Measured: that cost 7 of 39 facts before it was read. */
export const readAnswers = text => {
  const alone = /^\W*(yes|no)\b/i.exec(String(text ?? '')); if (alone) return new Map([[1, alone[1].toLowerCase() === 'yes']]);
  return new Map([...String(text ?? '').matchAll(/(\d+)\W+(yes|no)\b/gi)].map(m => [Number(m[1]), m[2].toLowerCase() === 'yes']));
};

/** Check by code: which facts stand on the person's own words. Returns { kept, refused: [{ text, why }] }. */
export function checkQuotes(found, part) {
  const kept = [], refused = [];
  for (const f of found) {
    const no = why => refused.push({ text: String(f?.text ?? '').slice(0, 200), why });
    if (!f || typeof f.text !== 'string' || typeof f.quote !== 'string' || !f.text.trim() || !KINDS.includes(f.kind)) { no('not a fact'); continue; }
    // A line about how something was said, or about what is not decided, is not something to know.
    if (/\b(thinking (about|of)|considering|wondering|undecided|not sure|may or may not)\b/i.test(f.text)) { no('not decided'); continue; }
    if (/\b(the )?(person|user|they|he|she|i)\b.{0,20}\b(jok(ed|es|ing)|ask(ed|s|ing)( kairos)? (for|about|if|whether|to)|wonder(ed|s|ing)|is (considering|thinking)|might|may want)\b/i.test(f.text)) { no('not a fact'); continue; }
    if (isJob(f.quote)) { no('a job for Kairos'); continue; }
    const q = norm(f.quote); if (q.length < 4) { no('no quote'); continue; }
    // The number may be off by one message; the words may not be off at all.
    const named = part.mine.get(Number(f.msg)), src = named && norm(named.text).includes(q) ? named : [...part.mine.values()].find(m => norm(m.text).includes(q));
    if (!src) { no('you did not say these words'); continue; }
    if (looksSecret(f.text) || looksSecret(f.quote)) { refused.push({ text: '(a secret)', why: 'it looks like a password or key' }); continue; }
    const day = localDay(src.at) ?? part.day, due = /^\d{4}-\d{2}-\d{2}$/.test(f.due ?? '') && Math.abs(Date.parse(f.due) - Date.parse(day)) < 1100 * 86_400_000 ? f.due : null;
    kept.push({ said: src.text.slice(0, 700), before: src.before ?? '', kind: f.kind, type: TYPES.includes(f.type) ? f.type : 'other', subject: f.subject, text: f.text.trim(), quote: f.quote.trim(), due, msg: src.id, at: src.at, day });
  }
  return { kept, refused };
}

/** The known facts a new one could be about: the same subject first, then shared words. */
export function related(f, known, limit = 6) {
  const key = subjectKey(f.subject), about = new Set(words(f.subject)), w = new Set(words(`${f.subject} ${f.text}`));
  return known.map(k => {
    const theirs = words(`${k.subject} ${k.text}`), shared = theirs.filter(x => w.has(x)).length;
    // "Clay comes from Highmoor" and "Barrow and Sons deliver the clay" have different subjects: the subject of one named in the other counts too.
    const named = key !== 'you' && (theirs.some(x => about.has(x)) || (k.skey !== 'you' && words(k.subject).some(x => w.has(x)))) ? 2 : 0;
    return { k, s: (k.skey === key && key !== 'you' ? 10 : 0) + named + shared };
  }).filter(x => x.s >= 2).sort((a, b) => b.s - a.s || String(b.k.at).localeCompare(String(a.k.at))).slice(0, limit).map(x => x.k);
}

/**
 * Reads one part of a chat and puts what it holds into the fact list. `ask(system, user, { max })` is one question to the local model.
 * Returns { found, added, changed, finished, same, unsure, refused }.
 */
export async function learnPart({ part, chat, facts, ask, scrubbed = async t => t }) {
  const out = { found: 0, added: 0, changed: 0, finished: 0, same: 0, unsure: 0, refused: [] };
  if (!part.worth) return out;
  const said = readObjects(await ask(FIND, `Day: ${weekday(part.day)} ${part.day}\n${part.lines.join('\n')}`, { max: 1200 }));
  out.found = said.length; if (!said.length) return out;
  const { kept, refused } = checkQuotes(said, part); out.refused.push(...refused);
  const open = [];
  for (const f of kept) {
    const t = `${f.text}\n${f.quote}`;
    if (await scrubbed(t) !== t) out.refused.push({ text: '(a secret)', why: 'it holds something from the vault' }); else if (!facts.wasForgotten({ ...f, chat })) open.push(f);
  }
  if (!open.length) return out;

  const double = open.filter(f => looksDouble(f.text));
  if (double.length) {
    const pieces = new Map(); for (const r of readObjects(await ask(SPLIT, double.map((f, i) => `${i + 1}. ${f.text}`).join('\n'), { max: 90 * double.length + 60 }))) { const f = double[Number(r.item) - 1]; if (f && typeof r.text === 'string' && r.text.trim()) pieces.set(f, [...(pieces.get(f) ?? []), r.text.trim()]); }
    for (const [f, list] of pieces) if (list.length > 1 && list.length < 6) open.splice(open.indexOf(f), 1, ...list.map(text => ({ ...f, text, due: f.due && text.includes(String(Number(f.due.slice(8)))) ? f.due : null })));
  }

  const yes = readAnswers(await ask(CHECK, open.map((f, i) => `${i + 1}. DAY ${weekday(f.day)} ${f.day}${f.before ? ` KAIROS: "${f.before}"` : ''} PERSON: "${f.said}" CLAIM: ${f.text}`).join('\n'), { max: 12 * open.length + 20 }));
  const sure = open.filter((f, i) => { if (yes.get(i + 1)) return true; out.refused.push({ text: f.text, why: 'you did not really say or decide it' }); return false; });

  // Facts of one chat can follow each other ("Friday" … "no, Saturday"): a later one about the same thing is joined after the earlier one is kept.
  let left = sure;
  while (left.length) {
    const seen = new Set(), round = [], later = [];
    for (const f of left) { const k = subjectKey(f.subject), key = k === 'you' ? `you ${words(f.text).slice(0, 2).join(' ')}` : k; if (seen.has(key) && round.every(r => r.msg !== f.msg || subjectKey(r.subject) !== k)) later.push(f); else { seen.add(key); round.push(f); } }
    left = later;
    const known = facts.current(), mine = round.map(f => related(f, known)), old = [...new Map(mine.flat().map(k => [k.id, k])).values()].slice(0, MAX_OLD);
    const asked = round.filter((_, i) => mine[i].some(k => old.includes(k))), ops = new Map();
    if (asked.length) {
      const reply = readObjects(await ask(JOIN, `OLD\n${old.map(k => `o${k.id} (${localDay(k.at)}, ${k.kind}) ${k.subject}: ${k.text}`).join('\n')}\n\nNEW\n${asked.map((f, i) => `n${i + 1} (${f.day}, ${f.kind}) ${f.subject}: ${f.text}`).join('\n')}`, { max: 40 * asked.length + 40 }));
      for (const r of reply) { const f = asked[Number(String(r.new).replace(/\D/g, '')) - 1], k = old.find(x => x.id === Number(String(r.old ?? '').replace(/\D/g, ''))); if (f) ops.set(f, { op: k ? r.op : 'add', old: k }); }
    }
    // "replace" needs the person to have said that something changed; without that it is kept, marked, and asked once.
    const moved = round.filter(f => ops.get(f)?.op === 'replace'), told = moved.length ? readAnswers(await ask(CHANGED, moved.map((f, i) => `${i + 1}. "${f.said}"`).join('\n'), { max: 12 * moved.length + 20 })) : new Map();
    for (const f of round) {
      const { op, old: k } = ops.get(f) ?? { op: 'add' }, fact = { ...f, said: undefined, before: undefined, chat, by: 'Kairos' };
      // An old fact can be used up by an earlier one of this round.
      const still = k && facts.get(k.id)?.state === 'current';
      if (op === 'same' && still) { out.same++; continue; }
      if (op === 'close' && still && (k.kind === 'todo' || k.due || f.kind === 'done')) {
        facts.close(k.id, f.at); out.finished++;
        // What finished it can hold more than that ("Callum comes on the 8th"): it is kept too.
        facts.add(fact); continue;
      }
      if ((op === 'replace' || op === 'conflict') && still) {
        const unsure = op === 'conflict' || !told.get(moved.indexOf(f) + 1);
        if (facts.replace(k.id, fact, { unsure }).ids.length) { unsure ? out.unsure++ : out.changed++; }
        continue;
      }
      if (facts.add(fact).ids.length) out.added++;
    }
  }
  return out;
}
