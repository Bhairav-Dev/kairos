/**
 * Kairos keeps its own folders. The forked host would otherwise share Strata's: its state in ~/.strata, its data and
 * components in %LOCALAPPDATA%\Strata, and the Control helper of an installed Strata (in the first preview run it found
 * that helper and ran `repair-access` with it).
 *
 * This module is the first import of index.mjs, so it runs before any other module reads the environment. Each variable
 * is set only when nothing else set it, so a start script, the desktop shell or the owner can still point Kairos
 * somewhere on purpose (for example STRATA_CONTROL_DIR to use a Strata Control).
 */
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The folders Kairos uses by default, as the STRATA_* variables the host already understands. */
export function kairosDefaults(env = process.env, home = homedir(), platform = process.platform) {
  const win = platform === 'win32';
  const local = win ? (env.LOCALAPPDATA || join(home, 'AppData', 'Local')) : (env.XDG_DATA_HOME || join(home, '.local', 'share'));
  const roaming = win ? (env.APPDATA || join(home, 'AppData', 'Roaming')) : (env.XDG_CONFIG_HOME || join(home, '.config'));
  const data = join(local, win ? 'Kairos' : 'kairos');
  const documents = join(env.USERPROFILE || home, 'Documents', 'KairosData');   // not Documents\Kairos: that is where the source is cloned
  return {
    STRATA_HOME: join(env.USERPROFILE || home, '.kairos'),
    STRATA_DATA_DIR: data,
    STRATA_COMPONENTS_DIR: join(data, 'components'),
    STRATA_TUNE_DIR: join(data, 'tuning'),
    STRATA_TIMESKIP_DIR: join(data, 'time-skip'),
    STRATA_TERMINAL_SETTINGS_FILE: join(roaming, win ? 'Kairos' : 'kairos', 'settings.json'),
    STRATA_MODELS_DIR: join(documents, 'Models'),
    STRATA_WORKSPACE: join(documents, 'Workspace'),
    STRATA_PORT: '8795',                        // the installed Strata's own host uses 8791
  };
}

/** Fill in the unset ones; returns the names it set. */
export function applyKairosDefaults(env = process.env, ...rest) {
  const set = [];
  for (const [name, value] of Object.entries(kairosDefaults(env, ...rest))) {
    if (!env[name]) { env[name] = value; set.push(name); }
  }
  return set;
}

applyKairosDefaults();
