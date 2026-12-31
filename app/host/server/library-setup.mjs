/**
 * Setting up a model found in the library in one click: the same check and the same setup as Models > "Use local model files", started from
 * the library row.
 *
 * 1. Control checks the files (its local preview: read only) and says which family and size they are, or that they are a custom build.
 * 2. The setup's settings are made the way the "Use local model files" screen makes them (components/NativeLocalModel.tsx): the folder or
 *    file to use, a name for a custom build, the context, pictures when a reader is there.
 * 3. Control's plan says what the setup would fetch. Nothing to fetch: it starts at once. Something to fetch: the size is shown and the person
 *    says yes first (as everywhere in the library, a download never starts from the first click).
 */

const cleanName = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
export const nameFor = (suggested, path) => cleanName(suggested) || cleanName(String(path ?? '').split(/[\\/]/).filter(Boolean).pop()?.replace(/-\d{5}-of-\d{5}(?=\.gguf$)/i, '').replace(/\.(gguf|strata)$/i, ''));

/** Pictures: on when the files bring a reader (or one is prepared already), as the "Use local model files" screen decides (lib/own-files-vision.ts). */
function pictures(projectors, visionReader, installed, family) {
  if (family === 'inkling-2-mini') return (projectors ?? []).some(p => p.status === 'ok') ? 'yes' : 'no';
  if (!visionReader) return 'no';
  if ((projectors ?? []).some(p => (p.status === 'ok' && p.pinned) || p.status === 'other_name')) return 'yes';
  return (installed ?? []).some(m => m.visionPrepared === true) ? 'yes' : 'no';
}

/** The plain reason a file set cannot be set up, from Control's codes. */
export function whyNot(preview) {
  const plain = Array.isArray(preview?.plain_issues) && preview.plain_issues.length ? preview.plain_issues.join(' ') : null;
  if (plain) return plain;
  const codes = Array.isArray(preview?.issues) ? preview.issues : [];
  if (codes.some(c => /unsupported|family|architecture/i.test(c))) return 'The engine does not run this kind of model. Strata runs Qwen3.8-Flash-Next, Qwen3.6-35B-A3B, Qwen4-35B-A3B, HY-4 Flash and Inkling-2-Mini, and fine-tunes and quantizations of them.';
  if (codes.some(c => /missing|shard|incomplete/i.test(c))) return 'Some of its files are missing. Keep every part of the model in the same folder.';
  return codes.length ? `The engine cannot use these files (${codes.slice(0, 3).join(', ')}).` : 'The engine cannot use these files.';
}

/**
 * The setup's settings from Control's check, or why there are none.
 * @returns {{ ok: true, args, custom: boolean, label: string|null, family, model } | { ok: false, message, launchOnly?: boolean }}
 */
export function setupArgs({ path, preview, label = null, recommendation = null, visionReader = false, installed = [] }) {
  const selection = preview?.candidate_selection;
  if (preview?.file_set_status !== 'plausible' || !selection) return { ok: false, message: whyNot(preview) };
  if (selection.launch_only === true) return { ok: false, launchOnly: true, message: 'These files are already set up: load the model from Models.' };
  const custom = selection.custom === true;
  const inkling = selection.family === 'inkling-2-mini';
  const target = preview.setup_path ?? (custom && /\.(gguf|strata)$/i.test(path) ? path : inkling && /\.(gguf|strata)$/i.test(path) ? path : (preview.model_dir ?? path));
  const name = custom ? cleanName(label) || nameFor(selection.suggested_label, path) : null;
  if (custom && !name) return { ok: false, message: 'Give this model a name.' };
  const dataDir = preview.already_set_up?.pack ? preview.already_set_up.data_dir : null;
  const ownData = !custom && dataDir && /strata/i.test(String(dataDir).split(/[\\/]/).filter(Boolean).pop() ?? '') ? dataDir : null;
  return {
    ok: true, custom, label: name, family: selection.family, model: selection.model,
    args: {
      family: selection.family, model: selection.model, gguf_dir: target,
      ...(custom ? { custom_label: name, drafting: 'auto' } : {}),
      ...(ownData ? { data_dir: ownData } : {}),
      context: inkling ? 32768 : (recommendation?.context ?? 32768),
      vision: pictures(preview.projectors, visionReader, installed, selection.family),
      kv: 'int8', loadAfter: false,
    },
  };
}

/**
 * What a setup would fetch, from Control's plan: the model files still missing (`download_left_gb`; when Control cannot tell whether the files here
 * are complete it gives the whole `download_gb` as "at most"), and a drafter that is not on this computer yet.
 */
export function planFetches(plan) {
  const p = plan?.plan ?? {};
  const left = Number.isFinite(Number(p.download_left_gb)) && p.download_left_gb !== null ? Number(p.download_left_gb) : p.files_complete === true || p.already_installed === true ? 0 : Number(p.download_gb) || 0;
  const drafter = plan?.drafting?.needed ? Number(plan.drafting.gb) || 0 : 0;
  return { modelGb: left, atMost: p.download_left_gb === null || p.download_left_gb === undefined ? p.files_complete !== true && left > 0 : false, drafterGb: drafter, gb: left + drafter, diskNeededGb: Number(p.disk_needed_gb) || 0, diskFreeGb: Number(p.disk_free_gb) || null, folder: p.data_folder ?? null, takes: p.takes ?? null, ram: p.ram ?? null, title: p.title ?? null };
}

/**
 * The whole click: refuse what cannot be set up, check the files with Control, plan, then start (or ask first when the plan fetches anything).
 * `native` is the engine control (localPreview, state, plan, operation).
 */
export async function setUpFound(found, { label = null, confirm = false } = {}, { native, busy = () => false }) {
  const no = (message, status = 409) => Object.assign(new Error(message), { status });
  if (found.kind !== 'chat') throw no('Only a chat model can be set up; this is a part or another kind of model.');
  if (!found.engine) throw no(`The engine does not run this type of model${found.type ? ` (${found.type})` : ''}.`);
  if (found.usedBy) throw no('This model is set up already: load it from Models.');
  if (busy()) throw no('Wait for the model folder check to finish.');
  const path = found.files?.[0]?.path;
  if (!path) throw no("The model's files were not found. Look again.");
  const preview = await native.localPreview(path), st = native.state() ?? {};
  const made = setupArgs({ path, preview, label, recommendation: st.catalog?.recommendation ?? null, visionReader: st.visionReader === true, installed: st.installed?.models ?? [] });
  if (!made.ok) return { started: false, message: made.message, launchOnly: made.launchOnly === true };
  const fetches = planFetches(await native.plan(made.args));
  const what = { title: fetches.title ?? made.label ?? found.title ?? found.name, family: made.family, model: made.model, custom: made.custom, label: made.label, ...fetches };
  if (fetches.gb > 0 && !confirm) return { started: false, confirm: what };
  const job = native.operation('install', made.args);
  return { started: true, job, ...what };
}
