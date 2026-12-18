/** `kairos media`: image and video tools with no AI model (server/media-tools.mjs), on files in this folder. */
import { KairosError } from './api.mjs';
import { clean } from './render.mjs';

export const MEDIA_HELP = p => `${p.bold('kairos media')} FILE                         what it is: size, length, picture size, frame rate
  kairos media resize FILE 1200[x800] [--fit cover|exact]   kairos media crop FILE W H [X Y]
  kairos media rotate FILE 90|180|270     kairos media flip FILE horizontal|vertical
  kairos media convert FILE png|jpg|webp|mp4|webm|gif [--quality N]
  kairos media trim FILE START END        kairos media gif FILE [START END] [--width 480] [--fps 12]
  kairos media frames FILE --every 5 | --count 10 | --at 1:05     kairos media sound FILE [--as wav]
  kairos media mute FILE                  kairos media speed FILE 2
Every result is a new file beside the original; nothing is written over. Needs ffmpeg (winget install Gyan.FFmpeg).`;

const IMAGE = /\.(png|jpe?g|webp|bmp|tiff?)$/i;
const describe = i => i ? [i.width && i.height ? `${i.width}×${i.height}` : null, i.seconds ? `${i.seconds} s` : null, i.fps ? `${i.fps} fps` : null, i.video, i.audio ? `sound ${i.audio}` : null, i.bytes ? `${(i.bytes / 1e6).toFixed(2)} MB` : null].filter(Boolean).join(' · ') : '';

export async function mediaCommand(argv, { api, p, folder, print = t => console.log(t) }) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) { print(MEDIA_HELP(p)); return 0; }
  const flags = {}, words = [];
  for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true; else words.push(argv[i]); }
  const verbs = ['resize', 'crop', 'rotate', 'flip', 'convert', 'trim', 'gif', 'frames', 'sound', 'mute', 'speed', 'info'];
  const [verb, file, ...rest] = verbs.includes(words[0]) ? words : ['info', ...words];
  if (!file) throw new KairosError(`kairos media ${verb} FILE …  (kairos media --help)`);
  const q = flags.quality !== undefined ? { quality: Number(flags.quality) } : {};
  const run = async (action, options) => {
    const r = await api.post('/api/media/edit', { folder, path: file, action, options, ...(flags.name ? { name: flags.name } : {}) });
    print(`${p.green('✓')} ${clean(r.relative)}${r.info ? p.dim(`  ${describe(r.info)}`) : ''}`);
    return 0;
  };
  if (verb === 'info') { const r = await api.get(`/api/media/info?folder=${encodeURIComponent(folder)}&path=${encodeURIComponent(file)}`); print(`${clean(file)}  ${describe(r.info)}`); return 0; }
  if (verb === 'resize') {
    const m = /^(\d+)?(?:x(\d+))?$/i.exec(rest[0] ?? '');
    if (!m || (!m[1] && !m[2])) throw new KairosError('kairos media resize FILE WIDTH[xHEIGHT]   (x800 for a height only)');
    const resize = { width: m[1] ? Number(m[1]) : undefined, height: m[2] ? Number(m[2]) : undefined, fit: flags.fit };
    return run(IMAGE.test(file) ? 'image' : 'video', { resize, ...q, ...(flags.as ? { format: flags.as } : {}) });
  }
  if (verb === 'crop') { const [w, h, x = 0, y = 0] = rest.map(Number); if (!w || !h) throw new KairosError('kairos media crop FILE WIDTH HEIGHT [X Y]'); return run('image', { crop: { width: w, height: h, x, y }, ...q }); }
  if (verb === 'rotate') return run('image', { rotate: Number(rest[0]), ...q });
  if (verb === 'flip') return run('image', { flip: rest[0], ...q });
  if (verb === 'convert') {
    const to = String(rest[0] ?? '').toLowerCase();
    if (!to) throw new KairosError('kairos media convert FILE FORMAT');
    return run(['png', 'jpg', 'jpeg', 'webp'].includes(to) ? 'image' : 'video', { format: to, ...q });
  }
  if (verb === 'trim') { if (rest.length < 2) throw new KairosError('kairos media trim FILE START END   (seconds or m:ss)'); return run('video', { start: rest[0], end: rest[1], ...(flags.as ? { format: flags.as } : {}) }); }
  if (verb === 'gif') return run('video', { format: 'gif', ...(rest[0] ? { start: rest[0] } : {}), ...(rest[1] ? { end: rest[1] } : {}), ...(flags.width ? { resize: { width: Number(flags.width) } } : {}), ...(flags.fps ? { fps: Number(flags.fps) } : {}) });
  if (verb === 'frames') return run('frames', { ...(flags.every ? { every: Number(flags.every) } : {}), ...(flags.count ? { count: Number(flags.count) } : {}), ...(flags.at ? { at: String(flags.at) } : {}), ...(flags.as ? { format: flags.as } : {}) });
  if (verb === 'sound') return run('audio', { format: flags.as === 'wav' ? 'wav' : 'mp3' });
  if (verb === 'mute') return run('video', { mute: true });
  if (verb === 'speed') return run('video', { speed: Number(rest[0]) });
  throw new KairosError(`There is no kairos media ${verb}.`);
}
