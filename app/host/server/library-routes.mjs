/** /api/library/…: the model library (library.mjs), Hugging Face (hugging-face.mjs) and the download of what was chosen there. */
import { readdirSync, readFileSync, statfsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { gb, pathsIn } from './library.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** Kairos's own model folder: the "models" folder its run settings name their files in. Null before anything is set up. */
export function ownModelFolder(configFolder) {
  if (!configFolder) return null;
  let names = []; try { names = readdirSync(configFolder).filter(n => /^strata-.*\.json$/.test(n)); } catch { return null; }
  for (const name of names) {
    let paths = []; try { paths = [...pathsIn(JSON.parse(readFileSync(join(configFolder, name), 'utf8')).args ?? [])]; } catch { continue; }
    for (const path of paths) { const parts = path.split(/[\\/]/), at = parts.findLastIndex(p => /^models$/i.test(p)); if (at > 0 && at < parts.length - 1 && /\.(gguf|strata)$/i.test(path)) return parts.slice(0, at + 1).join(sep); }
  }
  return null;
}

/** Answers one request: { status, body }. `pick` opens the folder chooser. */
export function createLibraryRoutes({ library, huggingFace, downloads, pick, setup = null, room = folder => { const s = statfsSync(folder); return s.bavail * s.bsize; } }) {
  return async function handle(method, path, body, query) {
    const [area, id, action] = path.split('/').filter(Boolean).slice(2);
    const ok = (b, status = 200) => ({ status, body: b });
    if (!area && method === 'GET') return ok(await library.view({ fresh: query.get('fresh') === '1' }));
    if (area === 'folders') {
      if (method === 'POST' && id === 'pick') { const got = await pick(body.path); if (got.unavailable) throw Object.assign(fail(got.message ?? 'The folder window could not be opened. Type the path.', 501), { code: 'folder-chooser-unavailable' }); return ok(got.path ? await library.addFolder(got.path) : { cancelled: true }); }
      if (method === 'POST') return ok(await library.addFolder(body.path, { main: body.main === true }), 201);
      if (method === 'PUT') return ok(await library.setMain(body.path));
      if (method === 'DELETE') return ok(library.dropFolder(query.get('path')));
    }
    if (area === 'search' && method === 'GET') return ok(await huggingFace.search(query.get('q'), { sort: query.get('sort') ?? undefined, engineOnly: query.get('engine') === '1' }));
    if (area === 'versions' && method === 'GET') return ok(await huggingFace.versions(query.get('repo')));
    if (area === 'download' && method === 'POST') {
      const folder = body.folder ?? library.main();
      if (!folder || !library.folders().some(f => f.toLowerCase() === String(folder).toLowerCase())) throw fail('Choose one of your model folders first.', 409);
      const plan = await huggingFace.plan(body.repo, Array.isArray(body.versions) ? body.versions.map(String) : [], folder), free = room(folder);
      if (free < plan.bytes + 5e9) throw fail(`There is not enough room in ${folder}: it needs ${gb(plan.bytes + 5e9)} and ${gb(free)} are free.`, 409);
      // asked first, with the size and the room left: a download never starts from the first click
      if (body.confirm !== true) return ok({ confirm: { title: plan.title, folder: plan.dir, files: plan.files.length, bytes: plan.bytes, free, left: free - plan.bytes } });
      const item = await downloads.fetch({ title: plan.title, files: plan.files }); library.refresh(folder);
      return ok({ item }, 202);
    }
    if (area === 'models' && id) {
      if (method === 'PATCH' && !action) return ok(await library.rename(id, body.name));
      if (method === 'POST' && action === 'move') return ok(await library.move(id, body.folder), 202);
      if (method === 'GET' && action === 'delete') return ok(await library.plan(id));
      // One click: the same check and setup as Models > "Use local model files" (library-setup.mjs), asked first only when something is fetched.
      if (method === 'POST' && action === 'setup' && setup) {
        const found = (await library.view()).items.find(i => i.id === id);
        if (!found) throw fail('This model is not in your folders any more. Look again.', 404);
        return ok(await setup(found, { label: body.name ?? null, confirm: body.confirm === true }));
      }
    }
    if (area === 'delete' && method === 'POST') return ok(await library.remove(String(body.token ?? ''), { forever: body.forever === true }));
    if (area === 'move' && id === 'cancel' && method === 'POST') return ok(library.cancelMove());
    throw fail('Not found.', 404);
  };
}
