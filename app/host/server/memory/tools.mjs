/**
 * The agent's memory tools (served by Kairos's own tool server with the browser, vault, artifact and media tools):
 * memory_search finds passages of earlier chats (hybrid search, re-ranked); memory_read opens a chat around one message.
 * Distinct from the older note tools (memory_remember, memory_recall, …, cognitive-memory.mjs).
 */
import { WEAK_MATCH } from './memory.mjs';

export const MEMORY_TOOLS = Object.freeze([
  { name: 'memory_search', description: 'Search everything said in earlier chats with the person (Kairos\'s memory), by words and by meaning, best match first. Use it whenever the person refers to something said or decided before, or when an earlier chat would help. Rephrase and search again if the first search misses. Each result has the date, the chat, who said it, and a ref (chat:… msg:…) for memory_read. Say where a remembered fact came from when you use it.',
    parameters: { type: 'object', properties: {
      query: { type: 'string', description: 'What to look for, in plain words (a question works best).' },
      from: { type: 'string', description: 'Only from this day on, YYYY-MM-DD (optional).' },
      to: { type: 'string', description: 'Only before this day, YYYY-MM-DD (optional).' },
      chat: { type: 'string', description: 'Only this chat (its id from a ref), optional.' },
      limit: { type: 'integer', minimum: 1, maximum: 15, description: 'How many results (default 6).' },
    }, required: ['query'], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: 'memory_read', description: 'Open an earlier chat at a message found with memory_search: that message and the messages around it, with dates.',
    parameters: { type: 'object', properties: {
      chat: { type: 'string', description: 'The chat id (from a ref chat:…).' },
      message: { type: 'string', description: 'The message id (from a ref msg:…); optional, the start of the chat if left out.' },
      around: { type: 'integer', minimum: 0, maximum: 10, description: 'Messages on each side (default 3).' },
    }, required: ['chat'], additionalProperties: false }, annotations: { readOnlyHint: true } },
]);
export const MEMORY_TOOL_NAMES = MEMORY_TOOLS.map(t => t.name);

const dayOk = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
const who = role => (role === 'user' ? 'the person' : 'Kairos');

/** Runs one memory tool; the answer is plain text for the model. */
export async function runMemoryTool(memory, name, args = {}, { chatId = null } = {}) {
  if (name === 'memory_search') {
    const query = String(args.query ?? '').trim();
    if (!query) return 'Say what to look for.';
    const { results, how, waiting } = await memory.search(query, { limit: Math.max(1, Math.min(15, Number(args.limit) || 6)), from: dayOk(args.from), to: dayOk(args.to), chat: typeof args.chat === 'string' && args.chat ? args.chat : undefined });
    if (!results.length) return `Nothing found in earlier chats for "${query}" (searched by ${how}).${waiting ? ` ${waiting} passages are not searchable by meaning yet.` : ''} Try other words.`;
    const weak = results.every(r => r.score !== undefined && r.score < WEAK_MATCH);
    return [weak ? `Nothing in earlier chats matches "${query}" well (searched by ${how}). The closest passages, probably not about it:` : `Found in earlier chats (searched by ${how}; best first):`, ...(weak ? results.slice(0, 2) : results).map((r, i) =>
      `${i + 1}. ${String(r.at ?? '').slice(0, 10)}, chat "${(r.title || 'untitled').slice(0, 80)}"${r.chat === chatId ? ' (this chat)' : ''}, ${who(r.role)} said${r.score !== undefined ? ` [match ${r.score.toFixed(2)}]` : ''} (chat:${r.chat} msg:${r.msg}):\n   ${r.text.replace(/\s+/g, ' ').slice(0, 900)}`),
      ...(waiting ? [`(${waiting} newer passages are not searchable by meaning yet; word search covers them.)`] : [])].join('\n');
  }
  if (name === 'memory_read') {
    const chat = String(args.chat ?? '').replace(/^chat:/, '').trim();
    if (!chat) return 'Say which chat (its id from a ref chat:…).';
    const r = memory.read(chat, args.message ? String(args.message).replace(/^msg:/, '') : null, Math.max(0, Math.min(10, Number(args.around ?? 3))));
    if (!r.messages.length) return `There is no chat ${chat} in memory.`;
    const seen = new Set();
    return [`Chat "${r.title || 'untitled'}" (chat:${r.chat})${r.found ? '' : ' (that message was not found; the start of the chat)'}:`,
      ...r.messages.filter(m => { const k = `${m.msg}:${m.part}`; if (seen.has(k)) return false; seen.add(k); return true; })
        .map(m => `[${String(m.at ?? '').slice(0, 16).replace('T', ' ')}] ${who(m.role)}${m.part ? ' (continued)' : ''} (msg:${m.msg}): ${m.text}`)].join('\n');
  }
  throw new Error(`Unknown memory tool ${name}`);
}
