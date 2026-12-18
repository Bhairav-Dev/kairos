import { useEffect, useState } from 'react';
import { api } from '../../lib/client';
import { say } from '../../lib/say';
import { Btn } from '../ui';

/**
 * Quick image and video edits for the file open in the Files tab (server/media-tools.mjs: ffmpeg, no AI model). Each makes a new file beside
 * the original; the original is never changed. The agent has the same tools (image_edit, video_edit, video_frames, audio_extract).
 */
const IMAGE = /\.(png|jpe?g|webp|bmp|tiff?)$/i, VIDEO = /\.(mp4|mov|mkv|webm|avi|m4v)$/i;
interface Info { width: number | null; height: number | null; seconds: number | null; fps: number | null; video: string | null; audio: string | null; bytes: number | null }
const describe = (i: Info | null) => i ? [i.width && i.height ? `${i.width}×${i.height}` : null, i.seconds ? `${i.seconds} s` : null, i.fps ? `${i.fps} fps` : null, i.audio ? say('with sound') : null].filter(Boolean).join(' · ') : '';

export const isMedia = (name: string) => IMAGE.test(name) || VIDEO.test(name);

export function MediaActions({ chat, path, name }: { chat: string; path: string; name: string }) {
  const image = IMAGE.test(name), video = VIDEO.test(name);
  const [info, setInfo] = useState<Info | null>(null), [available, setAvailable] = useState(true), [busy, setBusy] = useState(''), [done, setDone] = useState(''), [error, setError] = useState('');
  const [width, setWidth] = useState(''), [format, setFormat] = useState(image ? 'webp' : 'mp4'), [start, setStart] = useState(''), [end, setEnd] = useState(''), [every, setEvery] = useState('5');
  useEffect(() => {
    setInfo(null); setDone(''); setError('');
    void api.get<{ available: boolean; info?: Info }>(`/api/media/info?chatId=${encodeURIComponent(chat)}&path=${encodeURIComponent(path)}`).then(r => { setAvailable(r.available); setInfo(r.info ?? null); }, e => setError(String(e?.message ?? e)));
  }, [chat, path]);
  if (!image && !video) return null;
  if (!available) return <p className="side-sub side-pad">{say('The picture and video tools need ffmpeg: install it once (winget install Gyan.FFmpeg).')}</p>;
  const run = (label: string, action: string, options: Record<string, unknown>) => {
    setBusy(label); setError(''); setDone('');
    void api.post<{ relative: string; info: Info | null }>('/api/media/edit', { chatId: chat, path, action, options })
      .then(r => setDone(`${r.relative}${r.info ? ` · ${describe(r.info)}` : ''}`), e => setError(String(e?.message ?? e))).finally(() => setBusy(''));
  };
  const w = Number(width) > 0 ? { resize: { width: Number(width) } } : {};
  return <div className="side-media">
    <p className="side-sub">{describe(info)}</p>
    {image ? <div className="side-media__row">
      <label>{say('Width')} <input className="st-input" inputMode="numeric" placeholder={info?.width ? String(info.width) : ''} value={width} onChange={e => setWidth(e.target.value.replace(/\D/g, ''))}/></label>
      <label>{say('as')} <select value={format} onChange={e => setFormat(e.target.value)}><option value="webp">WebP</option><option value="jpg">JPG</option><option value="png">PNG</option></select></label>
      <Btn size="sm" variant="primary" disabled={!!busy} onClick={() => run('save', 'image', { ...w, format })}>{busy === 'save' ? say('Working…') : say('Save a copy')}</Btn>
      <Btn size="sm" disabled={!!busy} onClick={() => run('rotate', 'image', { rotate: 90 })}>{say('Rotate')}</Btn>
    </div> : null}
    {video ? <>
      <div className="side-media__row">
        <label>{say('From')} <input className="st-input" placeholder="0:00" value={start} onChange={e => setStart(e.target.value)}/></label>
        <label>{say('to')} <input className="st-input" placeholder={info?.seconds ? `${Math.floor(info.seconds / 60)}:${String(Math.floor(info.seconds % 60)).padStart(2, '0')}` : ''} value={end} onChange={e => setEnd(e.target.value)}/></label>
        <label>{say('Width')} <input className="st-input" inputMode="numeric" value={width} onChange={e => setWidth(e.target.value.replace(/\D/g, ''))}/></label>
      </div>
      <div className="side-media__row">
        <select value={format} onChange={e => setFormat(e.target.value)}><option value="mp4">MP4</option><option value="webm">WebM</option><option value="gif">GIF</option></select>
        <Btn size="sm" variant="primary" disabled={!!busy} onClick={() => run('save', 'video', { ...w, format, ...(start ? { start } : {}), ...(end ? { end } : {}) })}>{busy === 'save' ? say('Working…') : say('Save a copy')}</Btn>
        <Btn size="sm" disabled={!!busy} onClick={() => run('sound', 'audio', { format: 'mp3' })}>{busy === 'sound' ? say('Working…') : say('Sound as MP3')}</Btn>
        <label>{say('Stills every')} <input className="st-input" inputMode="numeric" value={every} onChange={e => setEvery(e.target.value.replace(/[^\d.]/g, ''))}/> s</label>
        <Btn size="sm" disabled={!!busy || !(Number(every) > 0)} onClick={() => run('frames', 'frames', { every: Number(every) })}>{busy === 'frames' ? say('Working…') : say('Save stills')}</Btn>
      </div>
    </> : null}
    {done ? <p className="side-sub side-media__done">{say('Saved {0}. The original is unchanged.', [done])}</p> : null}
    {error ? <p className="side-sub side-media__error">{error}</p> : null}
  </div>;
}
