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
import { KAIROS_SET } from './kairos-set.mjs';
import { accountsOwnFolders, isRelocated, realProfile, windowsKnownFolders } from './sandbox-layout.mjs';

/**
 * False for a normal start. For a start with a moved profile (a sandbox, a QA run, a test: the rule of sandbox-layout.mjs), which of its
 * folders were moved: { home, local, roaming }. Windows is asked for its own AppData folders only when something differs, because an account
 * can have them redirected.
 */
export function relocatedStart(env = process.env, { real = realProfile(), knownFolders = windowsKnownFolders } = {}) {
  if (!isRelocated(env, real)) return false;
  const win = real.platform === 'win32';
  let known = null;
  if (win) {
    try { known = accountsOwnFolders(env, real, knownFolders()); } catch { /* treated as a sandbox: the safe answer */ }
    if (known && !isRelocated(env, { ...real, known })) return false;
  }
  const moved = (...names) => names.some(name => env[name] && isRelocated({ [name]: env[name] }, { ...real, known }));
  return { home: moved('USERPROFILE', 'HOME'), local: moved('LOCALAPPDATA', 'XDG_DATA_HOME'), roaming: moved('APPDATA', 'XDG_CONFIG_HOME') };
}

/**
 * The folders Kairos uses by default, as the STRATA_* variables the host already understands. `relocated` is relocatedStart's answer: a folder
 * that was not moved then goes inside one that was, so nothing is left in the real profile.
 */
export function kairosDefaults(env = process.env, home = homedir(), platform = process.platform, relocated = false) {
  const win = platform === 'win32';
  const user = env.USERPROFILE || home;
  const localOf = base => (win ? join(base, 'AppData', 'Local') : join(base, '.local', 'share'));
  const roamingOf = base => (win ? join(base, 'AppData', 'Roaming') : join(base, '.config'));
  let local = (win ? env.LOCALAPPDATA : env.XDG_DATA_HOME) || localOf(home);
  let roaming = (win ? env.APPDATA : env.XDG_CONFIG_HOME) || roamingOf(home);
  if (relocated && !relocated.local && relocated.home) local = localOf(user);
  if (relocated && !relocated.roaming) roaming = relocated.home ? roamingOf(user) : local;
  const data = (relocated && env.STRATA_DATA_DIR) || join(local, win ? 'Kairos' : 'kairos');
  const inData = relocated && !relocated.home;                                  // the user folder is still the real one
  const documents = join(env.STRATA_DOCUMENTS_DIR || join(inData ? data : user, 'Documents'), 'KairosData');   // not Documents\Kairos: that is where the source is cloned
  return {
    STRATA_HOME: inData ? join(data, 'host') : join(user, '.kairos'),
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

for (const name of applyKairosDefaults(process.env, homedir(), process.platform, relocatedStart())) KAIROS_SET.add(name);
