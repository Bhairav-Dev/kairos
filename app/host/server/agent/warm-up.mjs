/**
 * Reads the assistant's standing text (instructions and tool descriptions, thousands of tokens) into the engine as soon as a model is loaded, so that the
 * first message of a chat does not wait for it. On a small card that text takes minutes to read, and every chat starts with the same text: the engine keeps
 * what it has read, and a chat reads only what is new.
 *
 * It is one quiet turn that is stopped at the first word of the answer. It never runs while a chat is working, and it runs once for each load.
 */
export const WARM_UP_CHAT = 'warmup:agent';

/**
 * @param {{agent: object, ready: () => Array<{id: string}>, workspace: () => string, thinking?: () => string, busy?: () => boolean, delayMs?: number, log?: (text: string) => void}} deps
 *   `ready` names the loaded local models, `busy` says whether the engine is answering somebody
 */
export function createWarmUp({ agent, ready, workspace, thinking = () => 'high', busy = () => false, delayMs = 1500, log = () => {} }) {
  const done = new Set();
  let timer = null, running = null;

  async function read(id) {
    const began = Date.now();
    let stopped = false;
    const stop = () => { if (!stopped) { stopped = true; void agent.stop(WARM_UP_CHAT).catch(() => {}); } };
    try {
      await agent.runTurn({
        chatId: WARM_UP_CHAT, message: 'Say: ready', workspacePath: workspace(), choice: { instanceId: id }, mode: 'manual', thinking: thinking(), history: [],
        onFrame: frame => { if (['delta', 'reasoning', 'agent-tool', 'error', 'done'].includes(frame.type)) stop(); },
      });
      log(`assistant's standing text read in ${Math.round((Date.now() - began) / 1000)} s`);
    } catch (e) { log(`the assistant's standing text was not read ahead: ${e.message}`); }
    finally { agent.forget(WARM_UP_CHAT); }
  }

  return {
    /** Called whenever the loaded models may have changed. */
    note() {
      const now = ready();
      for (const id of done) if (!now.some(i => i.id === id)) done.delete(id);      // unloaded: the next load reads it again
      const next = now.find(i => !done.has(i.id));
      if (!next || timer || running) return;
      timer = setTimeout(() => {
        timer = null;
        if (!ready().some(i => i.id === next.id)) return;
        done.add(next.id);                                                          // one try for each load: a failure is not repeated for ever
        if (busy()) return;                                                         // the person was quicker: their own message reads it
        running = read(next.id).finally(() => { running = null; });
      }, delayMs);
      timer.unref?.();
    },
    /** For tests and a clean stop. */
    settled: () => running ?? Promise.resolve(),
    close() { clearTimeout(timer); timer = null; if (running) void agent.stop(WARM_UP_CHAT).catch(() => {}); },
  };
}
