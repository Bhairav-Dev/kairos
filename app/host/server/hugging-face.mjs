/**
 * Looking for models on Hugging Face: search, the versions in a repository with their sizes, and the download plan. Only the words typed leave
 * this computer, and only when a search is asked for. Nothing is left out of the answers: what a model was made for is the person's business.
 * The downloading itself is Strata's (`strata downloads`): it resumes, and compares every file with the checksum Hugging Face publishes.
 */
import { totalmem } from 'node:os';
import { basename, join } from 'node:path';
import { ENGINE_TYPES, quantOf } from './library-scan.mjs';

const HOST = 'https://huggingface.co';
const REPO = /^[\w][\w.-]{0,95}\/[\w][\w.-]{0,95}$/;
export const SORTS = { downloads: 'downloads', likes: 'likes', new: 'lastModified', trending: 'trendingScore' };
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** "owner/name" out of what was typed: the name itself or any address of the repository's page. Null when it is a search. */
export function repoOf(text) {
  const t = String(text ?? '').trim(), m = /^(?:https?:\/\/)?(?:www\.)?(?:huggingface\.co|hf\.co)\/([^/\s?#]+\/[^/\s?#]+)/i.exec(t);
  const name = m ? m[1] : /^[^\s]+\/[^\s]+$/.test(t) ? t : null;
  return name && REPO.test(name) && !/^(datasets|spaces|models|docs|api)\//i.test(name) ? name : null;
}

/** How a file of this size sits in this computer's memory. It is the model file only; a long chat needs some more. */
export const fitOf = (bytes, memory = totalmem()) => (bytes < memory * 0.7 ? 'fits' : bytes < memory * 0.92 ? 'tight' : 'too-big');

/** A repository's files as the versions a person can choose: the parts of one model together, the picture readers apart. */
export function versionsOf(files, { memory } = {}) {
  const groups = new Map();
  for (const f of files) {
    if (f.type !== 'file' || !/\.gguf$/i.test(f.path)) continue;
    const m = /^(.*)-(\d{5})-of-(\d{5})\.gguf$/i.exec(f.path), key = m ? `${m[1]}|${m[3]}` : f.path;
    const g = groups.get(key) ?? { name: basename(m ? m[1] : f.path.replace(/\.gguf$/i, '')), parts: m ? Number(m[3]) : 1, files: [] };
    g.files.push({ path: f.path, bytes: f.lfs?.size ?? f.size ?? 0, sha256: f.lfs?.oid ?? null }); groups.set(key, g);
  }
  return [...groups].map(([id, g]) => {
    const bytes = g.files.reduce((n, f) => n + f.bytes, 0), reader = /^mmproj|[-_.]mmproj/i.test(g.name), helper = reader || /(^|[-_.])(imatrix|ngram|mtp|draft)([-_.]|$)/i.test(g.name);
    return { id, name: g.name, quant: quantOf(`${g.name}.gguf`), bytes, files: g.files.sort((a, b) => a.path.localeCompare(b.path)), reader, helper, fit: fitOf(bytes, memory), whole: g.files.length === g.parts };
  }).sort((a, b) => Number(a.helper) - Number(b.helper) || a.bytes - b.bytes);
}

export function createHuggingFace({ fetcher = fetch, memory = totalmem() } = {}) {
  async function ask(path) {
    let res;
    try { res = await fetcher(`${HOST}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000), redirect: 'follow' }); }
    catch (e) { throw fail(e?.name === 'TimeoutError' ? 'Hugging Face did not answer in time.' : 'Hugging Face cannot be reached. Check the internet connection.', 502); }
    if (res.status === 401 || res.status === 404) throw fail('There is no such model on Hugging Face, or it is private.', 404);
    if (res.status === 429) throw fail('Hugging Face asks to wait a moment. Try again in a minute.', 429);
    if (!res.ok) throw fail(`Hugging Face answered with an error (${res.status}).`, 502);
    return res.json();
  }
  const FIELDS = ['gguf', 'downloads', 'likes', 'tags', 'lastModified', 'gated', 'pipeline_tag'].map(f => `expand[]=${f}`).join('&');
  const row = m => { const type = m.gguf?.architecture ?? null; return { repo: m.id, type, engine: ENGINE_TYPES.has(type), context: m.gguf?.context_length ?? null, parameters: m.gguf?.total ?? null, downloads: m.downloads ?? 0, likes: m.likes ?? 0, updated: m.lastModified ?? null, gated: Boolean(m.gated), license: m.tags?.find(t => t.startsWith('license:'))?.slice(8) ?? null, pictures: m.pipeline_tag === 'image-text-to-text' || Boolean(m.tags?.includes('vision')) }; };
  return {
    async search(text, { sort = 'downloads', engineOnly = false } = {}) {
      const words = String(text ?? '').trim().slice(0, 200); if (!words) throw fail('Type what to look for.');
      const exact = repoOf(words);
      if (exact) return { models: [row(await ask(`/api/models/${exact}?${FIELDS}`))] };
      const found = await ask(`/api/models?search=${encodeURIComponent(words)}&filter=gguf&sort=${SORTS[sort] ?? 'downloads'}&direction=-1&limit=${engineOnly ? 100 : 40}&${FIELDS}`);
      const models = (Array.isArray(found) ? found : []).map(row);
      return { models: engineOnly ? models.filter(m => m.engine).slice(0, 40) : models };
    },
    async versions(repo) {
      const name = repoOf(repo); if (!name) throw fail('This is not the name of a repository.');
      const [info, files] = await Promise.all([ask(`/api/models/${name}?${FIELDS}`), ask(`/api/models/${name}/tree/main?recursive=true`)]);
      return { ...row(info), page: `${HOST}/${name}`, versions: versionsOf(Array.isArray(files) ? files : [], { memory }) };
    },
    /** The files of some versions as the downloader takes them, all into a folder named after the repository. */
    async plan(repo, ids, folder) {
      const found = await this.versions(repo), chosen = found.versions.filter(v => ids.includes(v.id));
      if (!chosen.length) throw fail('Choose a version.');
      if (found.gated) throw fail('The makers of this model ask you to accept their terms on its Hugging Face page first. Kairos cannot download those yet.', 409);
      const dir = join(folder, found.repo.replace('/', '__')), files = chosen.flatMap(v => v.files).map(f => ({ name: basename(f.path), to: join(dir, basename(f.path)), bytes: f.bytes, sha256: f.sha256, url: `${HOST}/${found.repo}/resolve/main/${f.path.split('/').map(encodeURIComponent).join('/')}` }));
      if (new Set(files.map(f => f.to.toLowerCase())).size !== files.length) throw fail('Two of these files have the same name. Choose one version at a time.');
      return { title: `${found.repo.split('/')[1]}${chosen[0].quant ? ` ${chosen[0].quant}` : ''}`, dir, files, bytes: files.reduce((n, f) => n + f.bytes, 0) };
    },
  };
}
