/** How Kairos looks in a terminal: white text, one gold accent, quiet greys. Plain text when colours are off (NO_COLOR, a pipe). */
const ESC = '\x1b[';
export function palette(on) {
  const c = code => text => (on ? `${ESC}${code}m${text}${ESC}0m` : String(text));
  return { on, gold: c('38;2;243;191;65'), bold: c('1'), dim: c('38;2;143;144;154'), green: c('38;2;74;222;128'), red: c('38;2;255;90;110'), orange: c('38;2;255;171;120'), italic: c('3') };
}

/** Text from a model or a file must not move the cursor or recolour the terminal: control characters go, tabs and newlines stay. */
export const clean = text => String(text).replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|.)?/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '');

function inline(text, p) {
  return text
    .replace(/`([^`]+)`/g, (_, code) => p.gold(code))
    .replace(/\*\*([^*]+)\*\*/g, (_, b) => p.bold(b))
    .replace(/(^|\s)\*([^*\s][^*]*)\*(?=\s|[.,;:!?]|$)/g, (_, a, i) => a + p.italic(i));
}

/** Streams Markdown line by line: a line is drawn when it is whole, so a half-written `**` never shows. */
export function markdownWriter(write, p) {
  let rest = '', code = false;
  const line = text => {
    const fence = /^\s*```\s*([\w+-]*)/.exec(text);
    if (fence) { code = !code; write(p.dim(code ? `  ╭─ ${fence[1] || 'code'}` : '  ╰─') + '\n'); return; }
    if (code) { write(`${p.dim('  │')} ${text}\n`); return; }
    const heading = /^(#{1,6})\s+(.*)/.exec(text);
    if (heading) { write(p.bold(p.gold(heading[2])) + '\n'); return; }
    const item = /^(\s*)([-*]|\d+\.)\s+(.*)/.exec(text);
    if (item) { write(`${item[1]}${p.gold(/\d/.test(item[2]) ? item[2] : '•')} ${inline(item[3], p)}\n`); return; }
    if (/^\s*>/.test(text)) { write(`${p.dim('▏')} ${p.italic(inline(text.replace(/^\s*>\s?/, ''), p))}\n`); return; }
    write(inline(text, p) + '\n');
  };
  return {
    push(text) { const lines = (rest + clean(text)).split('\n'); rest = lines.pop(); lines.forEach(line); },
    end() { if (rest) line(rest); rest = ''; if (code) { code = false; write(p.dim('  ╰─') + '\n'); } },
  };
}

const seconds = ms => (ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`);
export function summary(reply, p) {
  const parts = [];
  if (reply.durationMs) parts.push(seconds(reply.durationMs));
  if (reply.tokens) parts.push(`${reply.tokens.toLocaleString('en-US')} tokens`);
  // Kairos: reading and writing speed, as the window's speed line says them (src/lib/speed-line.ts)
  if (reply.promptTps) parts.push(`read ${reply.promptTps >= 100 ? Math.round(reply.promptTps) : reply.promptTps.toFixed(1)} tok/s`);
  else if (reply.reused > 0 && reply.promptRead === 0) parts.push('read from cache');
  if (reply.tps) parts.push(`write ${reply.tps.toFixed(1)} tok/s`);
  if (reply.contextUsed && reply.contextMax) parts.push(`context ${Math.round(reply.contextUsed / reply.contextMax * 100)}%`);
  return parts.length ? p.dim(parts.join(' · ')) : '';
}

export function toolLine(tool, p) {
  const mark = { done: p.green('✓'), error: p.red('✗'), denied: p.orange('⊘'), running: p.gold('⋯'), approved: p.gold('⋯'), proposed: p.gold('?') }[tool.state] ?? p.dim('·');
  const target = tool.target ? ` ${p.dim(clean(tool.target).replace(/\s+/g, ' ').slice(0, 100))}` : '';
  return `  ${mark} ${clean(tool.verb ?? tool.name)}${target}${tool.state === 'done' && tool.durationMs > 1500 ? p.dim(` ${seconds(tool.durationMs)}`) : ''}`;
}

export const BANNER = p => `${p.gold('◬')} ${p.bold('Kairos')}`;
