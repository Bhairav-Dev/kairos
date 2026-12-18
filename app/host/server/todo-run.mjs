/**
 * How a job of the to-do list (todo.mjs) is done: as a chat, through the same address and the same steps the terminal uses. So a job has the
 * same tools, memory and approvals as a chat the person types in, and the window and the terminal can open it like any other.
 */
import { createApi, applyFrame, chatSaver, historyOf, newChat, openChat, replyMessage, userMessage } from '../cli/api.mjs';
import { checkPrompt, jobMessage, readVerdict, RESUME } from './todo.mjs';

const CHECKPOINT_MS = 10_000;
const OPEN = ['proposed', 'running', 'approved'];

/** What a job wants a yes for, in the words of its card. */
export function askOf(frame) {
  if (frame.type === 'agent-question') {
    const questions = (Array.isArray(frame.questions) ? frame.questions : []).map(q => ({ id: q.id, question: String(q.question ?? ''), options: (Array.isArray(q.options) ? q.options : []).map(o => String(o.label ?? '')) }));
    return { kind: 'question', id: frame.callId, text: questions.map(q => q.question).join(' '), questions };
  }
  const t = frame.tool;
  return { kind: 'approval', id: t.id, text: t.effect || [t.verb ?? t.name, t.target].filter(Boolean).join(' '), preview: t.preview ? String(t.preview).slice(0, 4000) : null };
}

/** The person's words as the answer to each question: a line per question, a number or a name picks an option. */
export function answersOf(questions, text) {
  const lines = String(text ?? '').split('\n');
  return questions.map((q, i) => {
    const said = (questions.length === 1 ? String(text ?? '') : lines[i] ?? '').trim();
    const picked = q.options[Number(said) - 1] ?? q.options.find(o => o.toLowerCase() === said.toLowerCase());
    return picked ? { id: q.id, selected: [picked] } : { id: q.id, selected: [], custom: said };
  });
}

/** The jobs in a model's answer to "split this up": its JSON list, else its list lines. */
export function readJobs(text) {
  const found = /\[[\s\S]*\]/.exec(String(text ?? ''))?.[0];
  if (found) {
    try {
      const list = JSON.parse(found).map(j => (typeof j === 'string' ? { prompt: j } : { title: String(j.title ?? ''), prompt: String(j.prompt ?? j.task ?? ''), doneWhen: String(j.doneWhen ?? j.done_when ?? '') })).filter(j => j.prompt.trim());
      if (list.length) return list.slice(0, 40);
    } catch { /* read as lines below */ }
  }
  return String(text ?? '').split('\n').map(l => /^\s*(?:[-*]|\d+[.)])\s+(.{4,})$/.exec(l)?.[1].replace(/\*\*/g, '').trim()).filter(Boolean).slice(0, 40).map(prompt => ({ prompt }));
}

const splitPrompt = goal => `Split this goal into jobs for an agent that does them one after another. Each job runs in its own chat and cannot see the others, so each one must say everything it needs: names, files, addresses, numbers. Put them in the order they have to be done. Use as few jobs as make sense, at most 20; a goal that is one job stays one job. Do not add anything that was not asked for.

GOAL
${goal}

Answer with a JSON list only, nothing else:
[{"title": "a few words", "prompt": "the full instructions", "doneWhen": "what can be seen when it is done"}]`;

export function createTodoRunner({ base, workspace, api = createApi({ base }), now = Date.now }) {
  const save = chatSaver(api);
  const folderFor = (chatId, folder) => (folder ? api.post('/api/chat/folder', { sessionId: chatId, path: folder }) : null);

  async function stream(body, onFrame, signal) {
    const stop = () => { void api.post('/api/chat/stop', { sessionId: body.sessionId }).catch(() => {}); };
    if (signal.aborted) throw new Error('stopped');
    signal.addEventListener('abort', stop, { once: true });
    try { await api.stream(body, onFrame); } finally { signal.removeEventListener('abort', stop); }
  }

  /** One answer in the job's chat. Resolves with its text; throws when the turn itself failed. */
  async function turn({ job, message, signal, onAsk, onSettled, onChat, onLine }) {
    let chat = null;
    if (job.chatId) { try { chat = await openChat(api, job.chatId); } catch { /* the person deleted it: a new one below */ } }
    if (!chat) {
      chat = { ...newChat({ folder: job.folder ?? workspace, preferences: { mode: job.mode, thinking: job.effort } }), title: job.title, defaultTitle: false, todo: job.id };
      if (message === RESUME) message = jobMessage(job);
    }
    await folderFor(chat.id, job.folder);
    const history = historyOf(chat), reply = replyMessage();
    chat.messages.push(userMessage(message), reply);
    await save(chat); onChat(chat.id);
    let savedAt = now(), asking = Promise.resolve(), openAsk = null;
    const settle = () => { openAsk = null; onSettled(); };
    const ask = frame => {
      const what = askOf(frame);
      asking = asking.then(async () => {
        if (what.kind === 'approval' && reply.tools?.find(t => t.id === what.id)?.state !== 'proposed') return;   // answered in the chat meanwhile
        openAsk = what;
        await save(chat).catch(() => {});
        const said = await onAsk(what);
        openAsk = null;
        if (what.kind === 'question') await api.post('/api/chat/answer', { sessionId: chat.id, callId: what.id, ...(said?.text ? { answers: answersOf(what.questions, said.text) } : { skip: true }) });
        else await api.post('/api/chat/approval', { sessionId: chat.id, toolId: what.id, decision: said?.yes ? 'approve' : 'deny' });
      }).catch(() => { /* stopped, or it was answered in the chat at the same moment */ });
    };
    const asked = new Set();
    try {
      await stream({ sessionId: chat.id, message, history, mode: job.mode, thinking: job.effort, todo: true }, async frame => {
        applyFrame(reply, chat, frame);
        if (frame.type === 'agent-tool' && frame.tool?.id) {
          const t = reply.tools.find(x => x.id === frame.tool.id);
          if (t.state === 'proposed' && !asked.has(t.id)) { asked.add(t.id); ask({ type: 'agent-tool', tool: t }); }
          else if (openAsk?.id === t.id && t.state !== 'proposed') settle();
          if (t.state === 'running' && t.name !== 'ask_user_question') onLine([t.verb ?? t.name, t.target].filter(Boolean).join(' '));
        } else if (frame.type === 'agent-question' && !asked.has(frame.callId)) { asked.add(frame.callId); ask(frame); }
        else if (frame.type === 'delta' && openAsk?.kind === 'question') settle();
        if (now() - savedAt > CHECKPOINT_MS) { savedAt = now(); await save(chat).catch(() => {}); }   // an open window follows along
      }, signal);
    } finally {
      for (const t of reply.tools ?? []) { t.live = false; if (OPEN.includes(t.state)) t.state = 'error'; }
      await save(chat).catch(() => {});
    }
    if (reply.error && !signal.aborted) throw new Error(reply.error);
    return { text: reply.content };
  }

  /** A question outside the job's chat, in one that is thrown away afterwards. It may look, and nobody says yes to more. */
  async function aside({ message, folder, mode, effort, signal, more = () => null }) {
    const id = newChat({}).id, history = [];
    let text = '', failure = null;
    const ask = async message => {
      text = '';
      await stream({ sessionId: id, message, history: [...history], mode, thinking: effort }, async frame => {
        if (frame.type === 'delta') text += frame.text ?? '';
        else if (frame.type === 'error') failure = frame.message;
        else if (frame.type === 'agent-tool' && frame.tool?.state === 'proposed') void api.post('/api/chat/approval', { sessionId: id, toolId: frame.tool.id, decision: 'deny' }).catch(() => {});
        else if (frame.type === 'agent-question') void api.post('/api/chat/answer', { sessionId: id, callId: frame.callId, skip: true }).catch(() => {});
      }, signal);
      history.push({ role: 'user', content: message }, { role: 'assistant', content: text });
    };
    try {
      await folderFor(id, folder);
      await ask(message);
      const next = failure ? null : more(text);
      if (next) await ask(next);
    } finally { await api.remove(`/api/chats/${id}`).catch(() => {}); }
    if (failure) throw new Error(failure);
    return text;
  }

  return {
    turn,
    check: (job, report, signal) => aside({ message: checkPrompt(job, report), folder: job.folder, mode: 'plan', effort: job.effort === 'off' ? 'low' : job.effort, signal,
      more: said => (readVerdict(said).missing ? 'You have not given your verdict. Answer with one line only: PASS: what proves it, FAIL: what is missing, or UNSURE: what cannot be seen from here.' : null) }),
    async split(goal, { folder = null, signal = AbortSignal.timeout(300_000) } = {}) {
      const jobs = readJobs(await aside({ message: splitPrompt(goal), folder, mode: 'chat', effort: 'low', signal }));
      if (!jobs.length) throw new Error('The model gave no list. Try again, or write the jobs yourself, one on each line.');
      return jobs;
    },
  };
}
