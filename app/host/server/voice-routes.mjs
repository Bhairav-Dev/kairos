/**
 * `/api/voice…`: set up the voice, listen, and speak. The window and `kairos talk` use the same routes.
 *
 *   GET    /api/voice                    what is set up, the engine, the settings, the voices
 *   POST   /api/voice/setup              download what is missing (answers at once; progress in GET and `voice` events)
 *   POST   /api/voice/setup/stop         stop the download (it goes on from there next time)
 *   DELETE /api/voice/setup              remove the downloaded voice
 *   PATCH  /api/voice/settings           { voice, speed, openSeconds, speakReplies }
 *   POST   /api/voice/listen             open a listener → { id }
 *   POST   /api/voice/listen/:id         body: Int16 LE 16 kHz mono audio; ?speaking=1 while Kairos's voice plays → { events, open }
 *   POST   /api/voice/listen/:id/touch   { closed? } a reply ended: the conversation stays open (or closes after "bye")
 *   DELETE /api/voice/listen/:id         close it
 *   POST   /api/voice/say                { text | sentences, listener?, voice?, speed? } → audio/L16 (Int16 LE, mono) as it is made; x-sample-rate
 */
import { readBody, readRaw } from './util.mjs';
import { VOICE_DEFAULTS } from './voice-engine.mjs';

export function createVoiceRoutes({ setup, engine, settings, saveSettings, changed = () => {} }) {
  const view = () => ({ ...setup.status(), engine: engine.state(), settings: settings(), voices: engine.VOICES });
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

  return async function voiceRoute(req, res, method, path, query) {
    if (path === '/api/voice' && method === 'GET') return { body: view() };
    if (path === '/api/voice/setup' && method === 'POST') {
      const run = setup.start();
      run.then(() => { changed(); }, () => changed());
      return { body: view(), status: 202 };
    }
    if (path === '/api/voice/setup/stop' && method === 'POST') { setup.stop(); return { body: view() }; }
    if (path === '/api/voice/setup' && method === 'DELETE') { engine.unload(); setup.remove(); return { body: view() }; }
    if (path === '/api/voice/settings' && method === 'PATCH') {
      const b = await readBody(req), now = settings();
      const next = {
        voice: b.voice === undefined ? now.voice : engine.VOICES.some(v => v.id === Number(b.voice)) ? Number(b.voice) : now.voice,
        speed: b.speed === undefined ? now.speed : num(b.speed, 0.7, 1.4, VOICE_DEFAULTS.speed),
        openSeconds: b.openSeconds === undefined ? now.openSeconds : num(b.openSeconds, 5, 300, VOICE_DEFAULTS.openSeconds),
        speakReplies: b.speakReplies === undefined ? now.speakReplies : !!b.speakReplies,
        mic: b.mic === undefined ? now.mic ?? null : b.mic ? String(b.mic).slice(0, 200) : null,
        thinking: ['off', 'low', 'chat'].includes(b.thinking) ? b.thinking : now.thinking ?? VOICE_DEFAULTS.thinking,
      };
      saveSettings(next); changed();
      return { body: view() };
    }
    if (path === '/api/voice/listen' && method === 'POST') return { body: { id: await engine.open() } };
    const listen = /^\/api\/voice\/listen\/([\w-]+)(\/touch)?$/.exec(path);
    if (listen && method === 'POST' && !listen[2]) {
      const pcm = await readRaw(req, 2 * 1024 * 1024);
      return { body: engine.hear(listen[1], pcm, { speaking: query.get('speaking') === '1' }) };
    }
    if (listen && method === 'POST' && listen[2]) { const b = await readBody(req); engine.touch(listen[1], { closed: !!b.closed }); return { body: { ok: true } }; }
    if (listen && method === 'DELETE') { engine.close(listen[1]); return { body: { ok: true } }; }
    if (path === '/api/voice/say' && method === 'POST') {
      const b = await readBody(req);
      const text = Array.isArray(b.sentences) ? b.sentences.map(String).filter(s => s.trim()).slice(0, 40) : String(b.text ?? '').trim();
      if (!text.length) throw Object.assign(new Error('Nothing to say.'), { status: 400 });
      let headed = false;
      const head = rate => { if (!headed) { headed = true; res.writeHead(200, { 'content-type': `audio/L16; rate=${rate}; channels=1`, 'x-sample-rate': String(rate), 'cache-control': 'no-store' }); } };
      const speech = engine.say({ text, listener: b.listener ? String(b.listener) : null, voice: b.voice ?? settings().voice, speed: b.speed ?? settings().speed, onAudio: (buf, rate) => { head(rate); res.write(buf); } });
      res.on('close', () => { if (!res.writableEnded) speech.stop(); });
      try { const r = await speech.done; head(24000); res.end(); void r; }
      catch (e) { if (!headed) throw e; res.end(); }
      return null;
    }
    return undefined;
  };
}
