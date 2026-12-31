import '../styles/voice.css';
import { useEffect, useState } from 'react';
import { Icon } from './ui';
import { say } from '../lib/say';
import { microphones, pickMicrophone, previewVoice, voiceSettingsChanged, setMuted, startVoice, stopTalking, stopVoice, toggleVoice, useVoice, type Heard } from '../lib/voice';
import { api } from '../lib/client';

interface VoiceStatus {
  ready: boolean; missingBytes: number; error: string | null;
  parts: { id: string; label: string; license: string; size: number; state: string }[];
  download: { part: string; file: string; done: number; total: number } | null;
  engine: { loaded: boolean; starting: boolean; failure: string | null };
  settings: { voice: number; speed: number; openSeconds: number; speakReplies: boolean; thinking: 'off' | 'low' | 'chat' };
  voices: { id: number; name: string; sound: string }[];
}

const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;
const PHASE: Record<string, string> = { starting: 'Starting the voice…', listening: 'Listening', hearing: 'Hearing you…', thinking: 'Thinking…', speaking: 'Speaking', error: 'The voice stopped' };
const WHY: Record<Heard['for'], string> = { me: '', other: 'not for me', echo: 'my own voice', listening: 'just listening', empty: '' };

/** The Talk button beside dictation. */
export function TalkButton({ disabled }: { disabled?: boolean }) {
  const v = useVoice(), on = v.phase !== 'off' || v.shown;
  return <button type="button" className={`composer-choice voice-talk${on ? ' is-on' : ''}`} aria-pressed={on} disabled={disabled && !on}
    title={say(on ? 'End the conversation' : 'Talk with Kairos')} aria-label={say(on ? 'End the conversation' : 'Talk with Kairos')} onClick={toggleVoice}>
    <Icon name="voice" size={16}/><span>{say(on ? 'Talking' : 'Talk')}</span>
  </button>;
}

/** Above the message box while voice is on: what it is doing, what it heard, and the controls. */
export function VoiceBar() {
  const v = useVoice();
  const [status, setStatus] = useState<VoiceStatus | null>(null), [settings, setSettings] = useState(false), [busy, setBusy] = useState('');
  const [mics, setMics] = useState<Awaited<ReturnType<typeof microphones>> | null>(null);
  useEffect(() => { if (settings) void microphones().then(setMics); }, [settings]);
  const visible = v.shown || v.phase !== 'off';
  const downloading = !!status?.download;

  useEffect(() => {
    if (!visible) return;
    let gone = false;
    const read = () => api.get<VoiceStatus>('/api/voice').then(s => { if (!gone) setStatus(s); }).catch(() => {});
    void read();
    const t = setInterval(read, downloading || v.needsSetup ? 1000 : 5000);
    return () => { gone = true; clearInterval(t); };
  }, [visible, downloading, v.needsSetup]);
  useEffect(() => { if (v.needsSetup && status?.ready) void startVoice(); }, [v.needsSetup, status?.ready]);

  if (!visible) return null;

  if (v.needsSetup) {
    const d = status?.download;
    return <div className="voicebar voicebar--setup" role="region" aria-label={say('Voice setup')}>
      <div className="voicebar__head"><Icon name="voice" size={18}/><strong>{say('Talk with Kairos')}</strong><span className="spacer"/>
        <button type="button" className="voicebar__icon" aria-label={say('Close')} onClick={stopVoice}><Icon name="x" size={16}/></button></div>
      <p className="voicebar__text">{say('The voice runs on this computer: nothing you say leaves it. It needs a one-time download of {0}:', [gb(status?.missingBytes ?? 1.05e9)])}</p>
      <ul className="voicebar__parts">{(status?.parts ?? []).map(p => <li key={p.id} data-state={p.state}><span>{p.label}</span><span className="voicebar__dim">{p.state === 'ready' ? say('ready') : `${gb(p.size)} · ${p.license}`}</span></li>)}</ul>
      {d ? <div className="voicebar__progress" role="progressbar" aria-valuemin={0} aria-valuemax={d.total} aria-valuenow={d.done}>
        <div style={{ width: `${Math.min(100, d.total ? d.done / d.total * 100 : 0)}%` }}/><span>{say('{0} of {1} · {2}', [gb(d.done), gb(d.total), d.file])}</span></div> : null}
      {status?.error ? <p className="voicebar__error">{status.error}</p> : null}
      <div className="voicebar__actions">
        {d ? <button type="button" className="btn" onClick={() => void api.post('/api/voice/setup/stop', {})}>{say('Pause')}</button>
          : <button type="button" className="btn btn--primary" onClick={() => void api.post<VoiceStatus>('/api/voice/setup', {}).then(setStatus).catch(() => {})}>{say(status?.error ? 'Try again' : 'Download')}</button>}
        <button type="button" className="btn" onClick={stopVoice}>{say('Not now')}</button>
      </div>
    </div>;
  }

  const last = v.heard[v.heard.length - 1];
  const patch = (p: Partial<VoiceStatus['settings']>) => void api.patch<VoiceStatus>('/api/voice/settings', p).then(x => { setStatus(x); voiceSettingsChanged(x.settings); }).catch(() => {});
  const s = status?.settings;
  return <div className={`voicebar voicebar--${v.phase}`} role="region" aria-label={say('Voice')}>
    <div className="voicebar__head">
      <span className="voicebar__orb" aria-hidden="true" style={{ ['--level' as string]: String(v.muted ? 0 : v.level) }}/>
      <strong aria-live="polite">{say(v.muted && v.phase === 'listening' ? 'Microphone off' : PHASE[v.phase] ?? '')}</strong>
      {v.open && v.phase !== 'error' ? <span className="voicebar__dim">{say('in a conversation')}</span> : <span className="voicebar__dim">{v.phase === 'listening' ? say('say "Kairos" to start') : ''}</span>}
      <span className="spacer"/>
      {v.phase === 'speaking' ? <button type="button" className="voicebar__icon" title={say('Stop talking')} aria-label={say('Stop talking')} onClick={stopTalking}><Icon name="stop" size={15}/></button> : null}
      <button type="button" className="voicebar__icon" aria-pressed={v.muted} title={say(v.muted ? 'Turn the microphone on' : 'Turn the microphone off')} aria-label={say(v.muted ? 'Turn the microphone on' : 'Turn the microphone off')} onClick={() => setMuted(!v.muted)}><Icon name="mic" size={15}/></button>
      <button type="button" className="voicebar__icon" aria-expanded={settings} title={say('Voice settings')} aria-label={say('Voice settings')} onClick={() => setSettings(x => !x)}><Icon name="sliders" size={15}/></button>
      <button type="button" className="voicebar__icon" title={say('End the conversation')} aria-label={say('End the conversation')} onClick={stopVoice}><Icon name="x" size={16}/></button>
    </div>
    {last ? <p className={`voicebar__heard voicebar__heard--${last.for}`}>{last.for === 'me' ? <>{say('You:')} </> : <span className="voicebar__dim">{say('Heard ({0}):', [WHY[last.for] || last.why])} </span>}{last.text}</p> : null}
    {v.error ? <p className="voicebar__error">{v.error}</p> : null}
    {settings && s ? <div className="voicebar__settings">
      <label>{say('Microphone')}<select value={mics?.picked ?? ''} onChange={e => { pickMicrophone(e.target.value || null); void microphones().then(setMics); }}>
        <option value="">{say('The system default')}</option>
        {(mics?.list ?? []).filter(m => m.id !== 'default').map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
      <label>{say('Voice')}<select value={s.voice} onChange={e => patch({ voice: Number(e.target.value) })}>
        {(status?.voices ?? []).map(x => <option key={x.id} value={x.id}>{x.name} · {x.sound}</option>)}</select></label>
      <button type="button" className="btn" disabled={!!busy} onClick={() => { setBusy('preview'); void previewVoice('Hi, I am Kairos. This is how I sound.', s.voice, s.speed).catch(() => {}).finally(() => setBusy('')); }}>{say(busy === 'preview' ? 'Playing…' : 'Hear it')}</button>
      <label>{say('Speed')}<input type="range" min={0.8} max={1.3} step={0.05} value={s.speed} onChange={e => patch({ speed: Number(e.target.value) })}/><span>{s.speed.toFixed(2)}×</span></label>
      <label>{say('After it last spoke, a conversation stays open for')}<select value={s.openSeconds} onChange={e => patch({ openSeconds: Number(e.target.value) })}>
        {[15, 30, 60, 120, 300].map(n => <option key={n} value={n}>{n < 60 ? say('{0} seconds', [n]) : say('{0} minutes', [n / 60])}</option>)}</select></label>
      <label>{say('Thinking before a spoken answer')}<select value={s.thinking} onChange={e => patch({ thinking: e.target.value as VoiceStatus['settings']['thinking'] })}>
        <option value="off">{say('Off (fastest)')}</option><option value="low">{say('Low')}</option><option value="chat">{say('As the chat is set')}</option></select></label>
      <label className="voicebar__check"><input type="checkbox" checked={s.speakReplies} onChange={e => patch({ speakReplies: e.target.checked })}/>{say('Speak replies')}</label>
    </div> : null}
  </div>;
}
