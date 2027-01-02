import { say } from './say';

/**
 * Kairos: the speed line under an answer - how fast the model read the prompt and wrote the answer - and the longer text on hover.
 * The numbers are the engine's own (server/agent/engine-speed.mjs, the same the Monitor shows); a model online has no reading speed.
 */
export interface SpeedFacts {
  tokens?: number;
  tps?: number;
  promptTps?: number;
  /** Prompt tokens the engine read new for this answer, and in how many ms. */
  promptRead?: number;
  promptMs?: number;
  /** Prompt tokens the conversation cache already had (not read again). */
  reused?: number;
  ttftMs?: number;
  durationMs?: number;
  demo?: boolean;
}

const count = (n: number) => Math.round(n).toLocaleString('en-US');
const speed = (n: number) => (n >= 100 ? Math.round(n).toString() : n.toFixed(1));
const secs = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
const has = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** The parts of the line, in order; empty when there is nothing to say. */
export function speedParts(m: SpeedFacts): string[] {
  const parts: string[] = [];
  if (has(m.promptTps)) parts.push(say('Read {0} tok/s', [speed(m.promptTps)]));
  else if (has(m.reused) && m.promptRead === 0) parts.push(say('Read from cache'));
  if (has(m.tps)) parts.push(say('Write {0} tok/s', [speed(m.tps)]));
  if (has(m.tokens)) parts.push(say('{0} tokens', [count(m.tokens)]));
  if (has(m.durationMs)) parts.push(secs(m.durationMs));
  if (m.demo) parts.push(say('Example'));
  return parts;
}

/** The hover text: what each number means for this answer. */
export function speedTitle(m: SpeedFacts): string {
  const lines: string[] = [];
  if (has(m.promptRead)) {
    const time = has(m.promptMs) ? say(' in {0}', [secs(m.promptMs)]) : '';
    const cache = has(m.reused) ? say(' ({0} more were already in the conversation cache)', [count(m.reused)]) : '';
    lines.push(say('Read: {0} new prompt tokens{1}{2}.', [count(m.promptRead), time, cache]));
  } else if (has(m.reused)) lines.push(say('Read: all {0} prompt tokens came from the conversation cache.', [count(m.reused)]));
  if (has(m.tps)) lines.push(has(m.tokens) ? say('Write: {0} tokens at {1} tok/s.', [count(m.tokens), speed(m.tps)]) : say('Write: {0} tok/s.', [speed(m.tps)]));
  if (has(m.ttftMs)) lines.push(say('First word after {0}.', [secs(m.ttftMs)]));
  if (has(m.durationMs)) lines.push(say('The whole answer took {0}.', [secs(m.durationMs)]));
  return lines.join('\n');
}
