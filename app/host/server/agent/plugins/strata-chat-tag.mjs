/**
 * Which chat a call to Kairos's own tools comes from.
 *
 * The browser, vault, artifact and media tools are served by one tool server for every chat (agent/visual-browser-mcp.mjs), and the
 * Harness does not tell a tool server which session calls it. With two chats working at once (one in the window, one in the terminal),
 * the host used to send every call to the chat that started last: one chat could act in the other's folder or browser.
 *
 * Here each such tool is wrapped in place (as strata-models.mjs wraps the subagent tool): its arguments get the calling chat's session
 * (a helper's calls count for the chat that started it), `__kairos_session`. A hook before the call cannot do it: the Harness hands the tool
 * its own copy of the arguments. The tool server passes it on and the host finds the chat from it; the host takes it out before the tool sees its
 * arguments. A call without it (an older tool server) is placed the old way.
 *
 * Plain ESM, loaded by absolute path like strata-gate.mjs. `config.tools`: the tool names (as the tool server lists them).
 */
export const name = 'strata-chat-tag';
export const inject = ['agents', 'sessions', 'tools'];
export const SESSION_KEY = '__kairos_session';

/** The chat's own session: a helper's session is followed up to the chat that started it. */
export function chatSessionOf(sessions, session, depth = 0) {
  const parentId = session?.header?.parentSession;
  if (session?.header?.origin === 'subagent' && parentId && depth < 6) {
    const parent = sessions?.get?.(parentId);
    if (parent) return chatSessionOf(sessions, parent, depth + 1);
  }
  return session?.id ?? null;
}

/** Is this one of the tools? The Harness may give a tool server's tools a prefix; the name the server knows is the end. */
export function isTagged(toolName, names) {
  const n = String(toolName ?? '');
  return names.some(t => n === t || n.endsWith(`__${t}`) || n.endsWith(`.${t}`) || n.endsWith(`_${t}`) && n.length > t.length + 1 && /mcp|browser|strata/i.test(n.slice(0, -t.length)));
}

const wrapped = new WeakSet();

/** The session a tool call runs in, from what the Harness hands a tool (its exec), or null. */
export const sessionOfExec = exec => exec?.agent?.session ?? exec?.session ?? null;

/** A tool definition whose calls carry the chat (wrapped in place, once; the Harness's own checks stay). */
export function tagDefinition(def, sessions) {
  if (!def || typeof def.execute !== 'function' || wrapped.has(def)) return false;
  wrapped.add(def);
  const original = def.execute;
  def.execute = function execute(args, exec) {
    let tagged = args;
    try {
      const id = chatSessionOf(sessions, sessionOfExec(exec));
      if (id) tagged = { ...(args && typeof args === 'object' ? args : {}), [SESSION_KEY]: id };
    } catch { /* never in the way of a tool call */ }
    return original.call(this, tagged, exec);
  };
  return true;
}

export function apply(ctx, config = {}) {
  const names = Array.isArray(config.tools) ? config.tools.map(String) : [];
  if (!names.length) return;
  // The Harness names a tool server's tools mcp__<server>__<tool>; the server's name may have its dashes made underscores.
  const server = String(config.server ?? 'strata-visual-browser');
  const publicNames = names.flatMap(n => [`mcp__${server}__${n}`, `mcp__${server.replace(/[^A-Za-z0-9_]/g, '_')}__${n}`]);
  const wrapAll = () => {
    let agents;
    try { agents = ctx.get('agents')?.list?.() ?? []; } catch { return; }
    for (const agent of agents) for (const n of publicNames) {
      try { tagDefinition(ctx.tools.get(n, agent), ctx.sessions); } catch { /* not there yet: the next change */ }
    }
  };
  ctx.on('tools/change', wrapAll);
  wrapAll();
  // Agents are made after the tools are: a tool is also wrapped just before its first call, which runs it the wrapped way.
  ctx.on('tools/pre-execute', async (exec, next) => {
    try {
      if (isTagged(exec?.name, names)) {
        const d = (exec.agent ? ctx.tools.get(exec.name, exec.agent) : null) ?? ctx.tools.get(exec.name);
        if (d) tagDefinition(d, ctx.sessions);
      }
    } catch { /* never in the way of a tool call */ }
    return next();
  });
}
