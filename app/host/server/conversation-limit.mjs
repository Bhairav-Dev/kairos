/**
 * How many conversations may work at once (Settings > General > Conversations at once; `kairos limit`).
 *
 * One model on one graphics card answers one request at a time: conversations working together take turns at it, and each gets slower. The
 * person may set a limit. Over it, a new turn waits its turn, first come first served, and says so in its chat; it starts as soon as one of
 * the running ones finishes. A conversation that is stopped while it waits simply leaves the line. No limit (the default) changes nothing.
 * The window and the terminal count alike, and so do to-do jobs (they run as chats).
 */
export const LIMIT_CHOICES = [1, 2, 3, 4, 6, 8];
export const validLimit = v => (v === null || v === undefined || v === 0 || v === 'none' ? null : LIMIT_CHOICES.includes(Number(v)) ? Number(v) : undefined);

export function createConversationLimit({ limit = () => null, pollMs = 500, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const running = new Set(), queue = [];
  const free = () => { const max = limit(); return !max || running.size < max; };

  /**
   * Waits until this conversation may start. `say(text)` is told once why it waits (and again if its place changes much).
   * @returns {Promise<boolean>} true when it may start, false when it was stopped while waiting
   */
  async function enter(id, { signal = null, say = () => {} } = {}) {
    if (running.has(id)) return true;
    if (!queue.length && free()) { running.add(id); return true; }
    queue.push(id);
    let toldPlace = null;
    try {
      for (;;) {
        if (signal?.aborted) return false;
        if (queue[0] === id && free()) { running.add(id); return true; }
        const place = queue.indexOf(id) + 1, max = limit();
        if (place !== toldPlace) {
          toldPlace = place;
          say(place === 1
            ? `Waiting for the model: ${running.size} conversation${running.size === 1 ? ' is' : 's are'} working and your limit is ${max}. This one starts as soon as one of them finishes.`
            : `Waiting for the model: ${running.size} conversations are working (your limit is ${max}) and ${place - 1} more ${place - 1 === 1 ? 'is' : 'are'} waiting before this one.`);
        }
        await sleep(pollMs);
      }
    } finally {
      const at = queue.indexOf(id);
      if (at >= 0) queue.splice(at, 1);
    }
  }

  return {
    enter,
    leave: id => { running.delete(id); },
    state: () => ({ limit: limit() ?? null, running: running.size, waiting: queue.length }),
  };
}
