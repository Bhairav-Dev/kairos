/**
 * Image and video tools with no AI model: ffmpeg and ffprobe, run on this computer.
 *
 * Images: resize, crop, rotate, flip, convert (PNG, JPG, WebP), quality.
 * Video: trim, resize, convert (MP4, WebM, GIF), frame rate, mute, speed, stills from it, its sound as MP3 or WAV.
 * Info: size, length, picture size, frame rate, codecs.
 *
 * Every result is a new file beside the original (name-edited.ext, name-edited-2.ext, ...): nothing is written over. Files are read and
 * written only inside the folder the chat works in. ffmpeg is found on PATH, or where `KAIROS_FFMPEG` points; without it the tools say how
 * to get it.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';

export const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.tif', '.tiff'];
export const VIDEO_EXT = ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.gif'];
export const AUDIO_EXT = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** Where ffmpeg and ffprobe are, or null. */
export function findFfmpeg(env = process.env, run = spawnSync) {
  const look = name => {
    if (env.KAIROS_FFMPEG) { const p = name === 'ffmpeg' ? env.KAIROS_FFMPEG : join(dirname(env.KAIROS_FFMPEG), `ffprobe${extname(env.KAIROS_FFMPEG)}`); if (existsSync(p)) return p; }
    const r = run(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8', windowsHide: true });
    return r.status === 0 ? String(r.stdout).split(/\r?\n/).find(Boolean)?.trim() ?? null : null;
  };
  const ffmpeg = look('ffmpeg'), ffprobe = look('ffprobe');
  return ffmpeg && ffprobe ? { ffmpeg, ffprobe } : null;
}
export const NO_FFMPEG = 'The image and video tools need ffmpeg, which is not on this computer. Install it once (Windows: winget install Gyan.FFmpeg), then try again.';

/** A path inside `root`, or an error: the tools never reach outside the chat's folder. */
export function inside(root, path) {
  if (!root) throw fail('This chat has no folder to work in.');
  const full = resolve(isAbsolute(String(path ?? '')) ? String(path) : join(root, String(path ?? '')));
  const rel = relative(resolve(root), full);
  if (!path || rel.startsWith('..') || isAbsolute(rel)) throw fail(`${path || 'That file'} is outside this chat's folder.`);
  return full;
}

/** A new file name beside `input` that does not exist yet: photo.png → photo-edited.webp, then photo-edited-2.webp, ... */
export function outputFor(input, ext, { suffix = 'edited', exists = existsSync, name = null } = {}) {
  const dir = dirname(input), stem = name ? basename(name, extname(name)) : `${basename(input, extname(input))}-${suffix}`;
  const e = !ext ? '' : ext.startsWith('.') ? ext : `.${ext}`;   // no extension: a folder name
  for (let i = 1; i < 1000; i++) { const p = join(dir, `${stem}${i === 1 ? '' : `-${i}`}${e}`); if (!exists(p)) return p; }
  throw fail('Too many files with that name already.');
}

const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const even = n => Math.max(2, Math.round(n / 2) * 2);
/** "1:23.5", "83.5", "00:01:23" → seconds. */
export function seconds(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return v >= 0 ? v : null;
  const parts = String(v).trim().split(':').map(Number);
  if (parts.some(n => !Number.isFinite(n) || n < 0) || parts.length > 3) return null;
  return parts.reduce((t, n) => t * 60 + n, 0);
}

function scaleFilter(width, height, fit = 'inside') {
  const w = num(width, 1, 16384), h = num(height, 1, 16384);
  if (!w && !h) return null;
  if (w && h && fit === 'exact') return `scale=${Math.round(w)}:${Math.round(h)}`;
  if (w && h && fit === 'cover') return `scale=${Math.round(w)}:${Math.round(h)}:force_original_aspect_ratio=increase,crop=${Math.round(w)}:${Math.round(h)}`;
  if (w && h) return `scale=${Math.round(w)}:${Math.round(h)}:force_original_aspect_ratio=decrease`;
  return w ? `scale=${Math.round(w)}:-2` : `scale=-2:${Math.round(h)}`;
}

/**
 * The ffmpeg arguments for an image edit. `o`: { resize: { width, height, fit: inside|cover|exact }, crop: { x, y, width, height },
 * rotate: 90|180|270, flip: horizontal|vertical, format: png|jpg|webp, quality: 1-100 }.
 */
export function imageArgs(input, output, o = {}) {
  const filters = [];
  if (o.crop) {
    const c = o.crop, w = num(c.width, 1, 16384), h = num(c.height, 1, 16384), x = num(c.x ?? 0, 0, 16384), y = num(c.y ?? 0, 0, 16384);
    if (!w || !h || x === null || y === null) throw fail('A crop needs a width and a height in pixels (and x, y from the top left).');
    filters.push(`crop=${Math.round(w)}:${Math.round(h)}:${Math.round(x)}:${Math.round(y)}`);
  }
  const scale = o.resize ? scaleFilter(o.resize.width, o.resize.height, o.resize.fit) : null;
  if (o.resize && !scale) throw fail('A resize needs a width or a height in pixels.');
  if (scale) filters.push(scale);
  if (o.rotate !== undefined && o.rotate !== null) {
    const r = Number(o.rotate);
    if (r === 90) filters.push('transpose=1'); else if (r === 270 || r === -90) filters.push('transpose=2'); else if (r === 180) filters.push('transpose=1,transpose=1'); else if (r !== 0) throw fail('Rotate by 90, 180 or 270 degrees.');
  }
  if (o.flip === 'horizontal') filters.push('hflip'); else if (o.flip === 'vertical') filters.push('vflip'); else if (o.flip) throw fail('Flip horizontal or vertical.');
  const ext = extname(output).toLowerCase(), q = num(o.quality ?? 90, 1, 100);
  const quality = ext === '.jpg' || ext === '.jpeg' ? ['-q:v', String(Math.round(2 + (100 - q) * 29 / 99))] : ext === '.webp' ? ['-quality', String(Math.round(q))] : [];
  return ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, ...(filters.length ? ['-vf', filters.join(',')] : []), '-frames:v', '1', ...quality, output];
}

/**
 * The ffmpeg arguments for a video edit. `o`: { start, end (seconds or m:ss), resize: { width, height }, format: mp4|webm|gif, fps, mute,
 * speed: 0.25-4, quality: high|medium|small }.
 */
export function videoArgs(input, output, o = {}) {
  const start = seconds(o.start), end = seconds(o.end);
  if (o.start !== undefined && start === null) throw fail('The start is a time like 12, 1:05 or 0:01:05.');
  if (o.end !== undefined && end === null) throw fail('The end is a time like 30, 1:30 or 0:01:30.');
  if (start !== null && end !== null && end <= start) throw fail('The end comes after the start.');
  const ext = extname(output).toLowerCase(), gif = ext === '.gif', webm = ext === '.webm';
  const filters = [];
  const speed = o.speed === undefined ? 1 : num(o.speed, 0.25, 4);
  if (speed === null) throw fail('Speed is between 0.25 (slower) and 4 (faster).');
  if (speed !== 1) filters.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
  const fps = o.fps === undefined ? (gif ? 12 : null) : num(o.fps, 1, 120);
  if (o.fps !== undefined && fps === null) throw fail('Frames per second is between 1 and 120.');
  if (fps) filters.push(`fps=${fps}`);
  const scale = o.resize ? scaleFilter(o.resize.width, o.resize.height, 'inside') : gif ? 'scale=480:-2' : null;
  if (o.resize && !scale) throw fail('A resize needs a width or a height in pixels.');
  if (scale) filters.push(gif ? scale.replace('-2', '-1') + ':flags=lanczos' : scale);
  const crf = { high: 18, medium: 23, small: 30 }[o.quality ?? 'medium'] ?? 23;
  const vf = gif ? `${filters.join(',')}${filters.length ? ',' : ''}split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5` : filters.join(',');
  const audio = gif || o.mute ? ['-an'] : speed !== 1 ? ['-filter:a', atempo(speed)] : [];
  const codec = gif ? [] : webm ? ['-c:v', 'libvpx-vp9', '-crf', String(crf + 8), '-b:v', '0', ...(o.mute ? [] : ['-c:a', 'libopus'])] : ['-c:v', 'libx264', '-crf', String(crf), '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...(o.mute ? [] : ['-c:a', 'aac', '-b:a', '160k'])];
  return ['-hide_banner', '-loglevel', 'error', '-y', ...(start !== null ? ['-ss', String(start)] : []), '-i', input, ...(end !== null ? ['-t', String(end - (start ?? 0))] : []),
    ...(vf ? (gif ? ['-filter_complex', vf] : ['-vf', vf]) : []), ...audio, ...codec, output];
}
function atempo(speed) { const parts = []; let s = speed; while (s > 2) { parts.push('atempo=2'); s /= 2; } while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; } parts.push(`atempo=${s.toFixed(4)}`); return parts.join(','); }

/** Stills from a video: every N seconds, or N spread over it, or one at a time. */
export function framesArgs(input, pattern, o = {}, duration = null) {
  const every = o.every === undefined ? null : num(o.every, 0.05, 3600), count = o.count === undefined ? null : num(o.count, 1, 200), at = seconds(o.at);
  if (at !== null) return ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(at), '-i', input, '-frames:v', '1', pattern.replace('%03d', '001')];
  const step = every ?? (count && duration ? Math.max(0.05, duration / count) : null);
  if (!step) throw fail('Say how many stills (count), how often (every N seconds), or at which time (at).');
  return ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-vf', `fps=1/${step}`, '-frames:v', String(count ?? 200), pattern];
}

/** The sound of a video as MP3 or WAV. */
export const audioArgs = (input, output) => ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-vn', ...(extname(output).toLowerCase() === '.wav' ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'libmp3lame', '-q:a', '2']), output];

/** ffprobe's answer, in plain fields. */
export function readInfo(probe) {
  const f = probe?.format ?? {}, v = (probe?.streams ?? []).find(s => s.codec_type === 'video'), a = (probe?.streams ?? []).find(s => s.codec_type === 'audio');
  const rate = v?.avg_frame_rate && v.avg_frame_rate !== '0/0' ? (() => { const [n, d] = v.avg_frame_rate.split('/').map(Number); return d ? Math.round((n / d) * 100) / 100 : null; })() : null;
  const duration = Number(f.duration);
  // A single picture (PNG, JPG, WebP, BMP) has no length or frame rate, whatever ffprobe guesses for it.
  const still = /_pipe$|^(image2|png|bmp|tiff|webp)$/.test(String(f.format_name ?? '')) && !/gif/.test(String(f.format_name ?? ''));
  if (still) return { format: f.format_name ?? null, bytes: Number(f.size) || null, seconds: null, width: v?.width ?? null, height: v?.height ?? null, fps: null, video: v?.codec_name ?? null, audio: null };
  return {
    format: f.format_name ?? null, bytes: Number(f.size) || null, seconds: Number.isFinite(duration) && duration > 0 && (v?.codec_name !== 'png' && v?.codec_name !== 'mjpeg' || duration > 0.05) ? Math.round(duration * 100) / 100 : null,
    width: v?.width ?? null, height: v?.height ?? null, fps: rate && rate < 1000 ? rate : null, video: v?.codec_name ?? null, audio: a?.codec_name ?? null,
  };
}

export function createMediaTools({ find = () => findFfmpeg(), runImpl = runFfmpeg, timeoutMs = 10 * 60_000 }) {
  const tools = () => { const t = find(); if (!t) throw fail(NO_FFMPEG, 501); return t; };
  async function info(path) {
    const t = tools();
    const out = await runImpl(t.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], { timeoutMs: 30_000 });
    return readInfo(JSON.parse(out.stdout || '{}'));
  }
  const kindOf = path => { const e = extname(path).toLowerCase(); return IMAGE_EXT.includes(e) && e !== '.gif' ? 'image' : VIDEO_EXT.includes(e) ? 'video' : AUDIO_EXT.includes(e) ? 'audio' : null; };

  /** One edit. `root` is the chat's folder; `input` a path in it. Returns { output, info }. */
  async function edit({ root, input, action, options = {}, name = null }) {
    const t = tools();
    const file = inside(root, input);
    if (!existsSync(file) || !statSync(file).isFile()) throw fail(`There is no file ${input} in this chat's folder.`, 404);
    const kind = kindOf(file);
    const wanted = String(options.format ?? '').toLowerCase().replace(/^\./, '');
    if (name) inside(root, join(dirname(file), basename(name)));
    let args, output;
    if (action === 'image') {
      if (kind !== 'image') throw fail('That is not a picture this tool edits (PNG, JPG, WebP, BMP, TIFF).');
      const ext = wanted ? (['png', 'jpg', 'jpeg', 'webp'].includes(wanted) ? `.${wanted === 'jpeg' ? 'jpg' : wanted}` : null) : extname(file).toLowerCase() === '.jpeg' ? '.jpg' : ['.bmp', '.tif', '.tiff'].includes(extname(file).toLowerCase()) ? '.png' : extname(file).toLowerCase();
      if (!ext) throw fail('Pictures can be saved as PNG, JPG or WebP.');
      output = outputFor(file, ext, { name }); args = imageArgs(file, output, options);
    } else if (action === 'video') {
      if (kind !== 'video') throw fail('That is not a video this tool edits (MP4, MOV, MKV, WebM, AVI).');
      const ext = wanted ? (['mp4', 'webm', 'gif'].includes(wanted) ? `.${wanted}` : null) : '.mp4';
      if (!ext) throw fail('Videos can be saved as MP4, WebM or GIF.');
      output = outputFor(file, ext, { name, suffix: ext === '.gif' ? 'clip' : 'edited' }); args = videoArgs(file, output, options);
    } else if (action === 'frames') {
      if (kind !== 'video') throw fail('Stills come from a video.');
      const ext = ['png', 'jpg'].includes(wanted) ? wanted : 'jpg';
      const dir = outputFor(file, '', { suffix: 'stills' });
      mkdirSync(dir, { recursive: true });
      output = dir;
      const duration = options.count ? (await info(file)).seconds : null;
      args = framesArgs(file, join(dir, `still-%03d.${ext}`), options, duration);
    } else if (action === 'audio') {
      if (kind !== 'video' && kind !== 'audio') throw fail('The sound comes from a video or a sound file.');
      output = outputFor(file, wanted === 'wav' ? '.wav' : '.mp3', { name, suffix: 'sound' }); args = audioArgs(file, output);
    } else throw fail('Choose image, video, frames or audio.');
    await runImpl(t.ffmpeg, args, { timeoutMs });
    return { output, relative: relative(resolve(root), output), info: action === 'frames' ? null : await info(output).catch(() => null) };
  }
  return { info: (root, path) => info(inside(root, path)), edit, available: () => !!find(), kindOf };
}

/** Runs ffmpeg or ffprobe; an error carries its last words. */
export function runFfmpeg(bin, args, { timeoutMs = 600_000 } = {}) {
  return new Promise((ok, no) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; }); child.stderr.on('data', d => { stderr += d; if (stderr.length > 20_000) stderr = stderr.slice(-10_000); });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on('error', e => { clearTimeout(timer); no(e); });
    child.on('close', code => { clearTimeout(timer); if (code === 0) ok({ stdout, stderr }); else no(fail(`ffmpeg could not do it: ${stderr.trim().split('\n').slice(-2).join(' ') || `exit ${code}`}`, 422)); });
  });
}

/* ------------------------------------------------------------- agent tools */

export const MEDIA_TOOLS = [
  { name: 'media_info', description: 'What a picture, video or sound file in this chat\'s folder is: size, length, picture size, frame rate, codecs.', parameters: { type: 'object', properties: { path: { type: 'string', description: 'The file, relative to the chat\'s folder.' } }, required: ['path'] } },
  {
    name: 'image_edit',
    description: 'Edit a picture without any AI model (ffmpeg): resize, crop, rotate, flip, convert to PNG, JPG or WebP. The result is a new file beside the original; the original is never changed.',
    parameters: { type: 'object', properties: {
      path: { type: 'string', description: 'The picture, relative to the chat\'s folder.' },
      resize: { type: 'object', properties: { width: { type: 'number' }, height: { type: 'number' }, fit: { type: 'string', enum: ['inside', 'cover', 'exact'], description: 'inside: keep the shape within the size (default); cover: fill and cut; exact: stretch.' } } },
      crop: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } }, description: 'Pixels from the top left of the original.' },
      rotate: { type: 'number', enum: [90, 180, 270] }, flip: { type: 'string', enum: ['horizontal', 'vertical'] },
      format: { type: 'string', enum: ['png', 'jpg', 'webp'] }, quality: { type: 'number', description: '1-100 for JPG and WebP (default 90).' },
      name: { type: 'string', description: 'Optional file name for the result.' },
    }, required: ['path'] },
  },
  {
    name: 'video_edit',
    description: 'Edit a video without any AI model (ffmpeg): trim, resize, change speed or frame rate, mute, convert to MP4, WebM or an animated GIF. The result is a new file beside the original.',
    parameters: { type: 'object', properties: {
      path: { type: 'string' }, start: { type: 'string', description: 'Start time, for example "5" or "1:05".' }, end: { type: 'string', description: 'End time.' },
      resize: { type: 'object', properties: { width: { type: 'number' }, height: { type: 'number' } } }, format: { type: 'string', enum: ['mp4', 'webm', 'gif'] },
      fps: { type: 'number' }, mute: { type: 'boolean' }, speed: { type: 'number', description: '0.25 to 4.' }, quality: { type: 'string', enum: ['high', 'medium', 'small'] }, name: { type: 'string' },
    }, required: ['path'] },
  },
  { name: 'video_frames', description: 'Save stills from a video (no AI model): at one time, every N seconds, or a number spread over it. They go in a new folder beside the video.', parameters: { type: 'object', properties: { path: { type: 'string' }, at: { type: 'string' }, every: { type: 'number' }, count: { type: 'number' }, format: { type: 'string', enum: ['jpg', 'png'] } }, required: ['path'] } },
  { name: 'audio_extract', description: 'Save the sound of a video as MP3 (or WAV), beside it.', parameters: { type: 'object', properties: { path: { type: 'string' }, format: { type: 'string', enum: ['mp3', 'wav'] } }, required: ['path'] } },
];
export const MEDIA_TOOL_NAMES = MEDIA_TOOLS.map(t => t.name);

const describe = i => i ? [i.width && i.height ? `${i.width}×${i.height}` : null, i.seconds ? `${i.seconds} s` : null, i.fps ? `${i.fps} fps` : null, i.video, i.audio ? `sound: ${i.audio}` : null, i.bytes ? `${(i.bytes / 1e6).toFixed(2)} MB` : null].filter(Boolean).join(', ') : '';

/** Runs one of the agent's media tools in the chat's folder. Plan (read-only) mode may only look. */
export async function runMediaTool(media, name, args = {}, { root, mode = 'manual' }) {
  if (name === 'media_info') return `${args.path}: ${describe(await media.info(root, args.path))}`;
  if (mode === 'plan') return 'This chat is in read-only (plan) mode, so no file is made. Say what you would do instead.';
  const { path, name: fileName, ...options } = args;
  const action = { image_edit: 'image', video_edit: 'video', video_frames: 'frames', audio_extract: 'audio' }[name];
  if (!action) throw new Error(`Unknown media tool ${name}.`);
  const r = await media.edit({ root, input: path, action, options, name: fileName ?? null });
  return action === 'frames' ? `Saved the stills in ${r.relative}.` : `Saved ${r.relative} (${describe(r.info)}). The original is unchanged.`;
}
