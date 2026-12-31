import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { audioArgs, createMediaTools, findFfmpeg, framesArgs, imageArgs, inside, MEDIA_TOOLS, outputFor, readInfo, runMediaTool, seconds, videoArgs } from '../server/media-tools.mjs';
import { mediaCommand } from '../cli/media.mjs';

const temp = () => mkdtempSync(join(tmpdir(), 'kairos-media-'));

test('times, new names that never write over a file, and nothing outside the chat\'s folder', () => {
  assert.deepEqual([seconds('5'), seconds('1:05'), seconds('0:01:05.5'), seconds(12), seconds('x'), seconds('-1')], [5, 65, 65.5, 12, null, null]);
  const taken = new Set(['C:\\f\\photo-edited.webp']);
  assert.equal(outputFor('C:\\f\\photo.png', 'webp', { exists: p => taken.has(p) }), 'C:\\f\\photo-edited-2.webp');
  assert.equal(outputFor('C:\\f\\clip.mp4', '', { suffix: 'stills', exists: () => false }), 'C:\\f\\clip-stills', 'a folder has no extension');
  assert.equal(outputFor('C:\\f\\a.png', '.jpg', { name: 'cover.png', exists: () => false }), 'C:\\f\\cover.jpg');
  const root = temp();
  try {
    assert.equal(inside(root, 'a/b.png'), join(root, 'a', 'b.png'));
    assert.throws(() => inside(root, '../escape.png'), /outside this chat's folder/);
    assert.throws(() => inside(root, 'C:\\Windows\\win.ini'), /outside this chat's folder/);
    assert.throws(() => inside(null, 'x.png'), /no folder/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the ffmpeg commands for pictures', () => {
  const a = imageArgs('in.png', 'out.webp', { resize: { width: 800 }, quality: 80 });
  assert.deepEqual(a.slice(a.indexOf('-vf'), a.indexOf('-vf') + 2), ['-vf', 'scale=800:-2']);
  assert.ok(a.includes('-quality') && a.includes('80'));
  assert.match(imageArgs('in.png', 'o.png', { resize: { width: 400, height: 400, fit: 'cover' } }).join(' '), /scale=400:400:force_original_aspect_ratio=increase,crop=400:400/);
  assert.match(imageArgs('in.png', 'o.png', { crop: { x: 10, y: 20, width: 100, height: 50 }, rotate: 90, flip: 'horizontal' }).join(' '), /crop=100:50:10:20,transpose=1,hflip/);
  assert.deepEqual(imageArgs('in.png', 'o.jpg', { quality: 100 }).slice(-3), ['-q:v', '2', 'o.jpg'], 'JPG quality 100 is the best ffmpeg setting');
  assert.throws(() => imageArgs('i', 'o.png', { rotate: 45 }), /90, 180 or 270/);
  assert.throws(() => imageArgs('i', 'o.png', { resize: {} }), /width or a height/);
  assert.throws(() => imageArgs('i', 'o.png', { crop: { width: 10 } }), /width and a height/);
});

test('the ffmpeg commands for video, stills and sound', () => {
  const trim = videoArgs('in.mov', 'out.mp4', { start: '0:05', end: '0:12' });
  assert.deepEqual(trim.slice(4, 8), ['-ss', '5', '-i', 'in.mov']);
  assert.deepEqual(trim.slice(8, 10), ['-t', '7']);
  assert.ok(trim.includes('libx264') && trim.includes('+faststart'));
  const gif = videoArgs('in.mp4', 'out.gif', {});
  assert.match(gif.join(' '), /-filter_complex fps=12,scale=480:-1:flags=lanczos,split\[a\]\[b\];\[a\]palettegen/);
  assert.ok(gif.includes('-an'));
  assert.match(videoArgs('in.mp4', 'o.mp4', { speed: 4 }).join(' '), /setpts=0\.2500\*PTS.*-filter:a atempo=2,atempo=2\.0000/);
  assert.ok(videoArgs('in.mp4', 'o.webm', { mute: true }).includes('libvpx-vp9'));
  assert.throws(() => videoArgs('i', 'o.mp4', { start: 10, end: 5 }), /end comes after the start/);
  assert.throws(() => videoArgs('i', 'o.mp4', { speed: 9 }), /0\.25/);
  assert.match(framesArgs('in.mp4', 'd/still-%03d.jpg', { every: 2 }).join(' '), /-vf fps=1\/2 -frames:v 200/);
  assert.match(framesArgs('in.mp4', 'd/still-%03d.jpg', { count: 4 }, 20).join(' '), /fps=1\/5 -frames:v 4/);
  assert.deepEqual(framesArgs('in.mp4', 'd/still-%03d.png', { at: '1:00' }).slice(4, 6), ['-ss', '60']);
  assert.throws(() => framesArgs('i', 'p', {}), /how many stills/);
  assert.ok(audioArgs('in.mp4', 'o.mp3').includes('libmp3lame'));
  assert.deepEqual(readInfo({ format: { format_name: 'mov,mp4', duration: '3.0', size: '1000' }, streams: [{ codec_type: 'video', codec_name: 'h264', width: 320, height: 240, avg_frame_rate: '25/1' }, { codec_type: 'audio', codec_name: 'aac' }] }),
    { format: 'mov,mp4', bytes: 1000, seconds: 3, width: 320, height: 240, fps: 25, video: 'h264', audio: 'aac' });
  assert.deepEqual(readInfo({ format: { format_name: 'png_pipe', size: '6172' }, streams: [{ codec_type: 'video', codec_name: 'png', width: 1280, height: 720, avg_frame_rate: '25/1' }] }),
    { format: 'png_pipe', bytes: 6172, seconds: null, width: 1280, height: 720, fps: null, video: 'png', audio: null }, 'a picture has no frame rate');
});

const ff = findFfmpeg();
test('with the real ffmpeg: a picture resized and converted, a video trimmed, made a GIF, stills and sound saved, nothing written over', { skip: !ff && 'ffmpeg is not on this computer' }, async () => {
  const root = temp();
  try {
    const make = args => { const r = spawnSync(ff.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true }); assert.equal(r.status, 0, String(r.stderr)); };
    make(['-f', 'lavfi', '-i', 'testsrc=size=640x480', '-frames:v', '1', join(root, 'photo.png')]);
    make(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', join(root, 'clip.mp4')]);
    const media = createMediaTools({});
    const info = await media.info(root, 'clip.mp4');
    assert.deepEqual([info.width, info.height, info.fps, info.video, info.audio, Math.round(info.seconds)], [320, 240, 25, 'h264', 'aac', 4]);
    const img = await media.edit({ root, input: 'photo.png', action: 'image', options: { resize: { width: 200 }, format: 'webp' } });
    assert.deepEqual([img.relative, img.info.width, img.info.height], ['photo-edited.webp', 200, 150]);
    const again = await media.edit({ root, input: 'photo.png', action: 'image', options: { crop: { width: 100, height: 100 }, rotate: 90 } });
    assert.deepEqual([again.relative, again.info.width, again.info.height], ['photo-edited.png', 100, 100]);
    assert.equal((await media.edit({ root, input: 'photo.png', action: 'image', options: { format: 'webp' } })).relative, 'photo-edited-2.webp', 'the first copy is not written over');
    const cut = await media.edit({ root, input: 'clip.mp4', action: 'video', options: { start: '1', end: '3' } });
    assert.equal(cut.relative, 'clip-edited.mp4'); assert.ok(Math.abs(cut.info.seconds - 2) < 0.3, `about 2 s: ${cut.info.seconds}`);
    const gif = await media.edit({ root, input: 'clip.mp4', action: 'video', options: { format: 'gif', resize: { width: 160 } } });
    assert.deepEqual([gif.relative, gif.info.width], ['clip-clip.gif', 160]);
    const stills = await media.edit({ root, input: 'clip.mp4', action: 'frames', options: { every: 1 } });
    assert.equal(stills.relative, 'clip-stills');
    assert.ok(readdirSync(join(root, 'clip-stills')).length >= 3);
    const sound = await media.edit({ root, input: 'clip.mp4', action: 'audio', options: {} });
    assert.equal(sound.relative, 'clip-sound.mp3'); assert.equal(sound.info.audio, 'mp3');
    await assert.rejects(media.edit({ root, input: 'photo.png', action: 'video' }), /not a video/);
    await assert.rejects(media.edit({ root, input: '../x.png', action: 'image' }), /outside this chat's folder/);
    await assert.rejects(media.edit({ root, input: 'none.png', action: 'image' }), /There is no file/);
    // The agent's tools: plan mode only looks.
    assert.deepEqual(MEDIA_TOOLS.map(t => t.name), ['media_info', 'image_edit', 'video_edit', 'video_frames', 'audio_extract']);
    assert.match(await runMediaTool(media, 'media_info', { path: 'clip.mp4' }, { root }), /320×240, 4 s, 25 fps, h264, sound: aac/);
    assert.match(await runMediaTool(media, 'image_edit', { path: 'photo.png', format: 'jpg' }, { root, mode: 'plan' }), /read-only \(plan\) mode/);
    assert.equal(existsSync(join(root, 'photo-edited.jpg')), false);
    assert.match(await runMediaTool(media, 'image_edit', { path: 'photo.png', format: 'jpg', name: 'thumb.jpg', resize: { width: 64 } }, { root }), /^Saved thumb\.jpg \(64×48/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('without ffmpeg the tools say how to get it', async () => {
  const media = createMediaTools({ find: () => null });
  assert.equal(media.available(), false);
  await assert.rejects(media.info(tmpdir(), 'x.png'), /winget install Gyan\.FFmpeg/);
});

test('kairos media: the words become the edits', async () => {
  const sent = [], lines = [], p = new Proxy({}, { get: () => s => String(s) });
  const api = { post: async (path, b) => { sent.push(b); return { relative: 'out.webp', info: { width: 1200, height: 800 } }; }, get: async () => ({ info: { width: 10, height: 10 } }) };
  const run = argv => mediaCommand(argv, { api, p, folder: 'C:\\work', print: l => lines.push(l) });
  await run(['resize', 'a.png', '1200x800', '--fit', 'cover']);
  assert.deepEqual(sent.at(-1), { folder: 'C:\\work', path: 'a.png', action: 'image', options: { resize: { width: 1200, height: 800, fit: 'cover' } } });
  await run(['convert', 'b.mov', 'webm']);
  assert.deepEqual(sent.at(-1).action, 'video'); assert.equal(sent.at(-1).options.format, 'webm');
  await run(['gif', 'b.mov', '0:02', '0:06', '--width', '320']);
  assert.deepEqual(sent.at(-1).options, { format: 'gif', start: '0:02', end: '0:06', resize: { width: 320 } });
  await run(['frames', 'b.mov', '--count', '6']);
  assert.deepEqual([sent.at(-1).action, sent.at(-1).options], ['frames', { count: 6 }]);
  await run(['a.png']);
  assert.match(lines.at(-1), /a\.png {2}10×10/);
  await assert.rejects(run(['resize', 'a.png', 'big']), /WIDTH\[xHEIGHT\]/);
});
