/**
 * The account's own folders (AppData, Documents) as Windows names them, read from the registry. This used to start a PowerShell for each question, and PowerShell
 * looks at every drive when it starts: with one failing USB drive connected it never answers, cannot be ended, and Kairos did not open. reg.exe looks at no drive
 * and takes a few hundredths of a second. PowerShell is still asked when the answer cannot be read.
 */
import { execFileSync } from 'node:child_process';
import { win32 } from 'node:path';

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
export const FOLDER_VALUES = Object.freeze({ ApplicationData: 'AppData', LocalApplicationData: 'Local AppData', MyDocuments: 'Personal' });

/** reg.exe's answer as { value name: folder }, with %USERPROFILE% and the like filled in. A folder that could not be read exactly is left out. */
export function parseShellFolders(text, env = process.env) {
  const out = {}, of = name => env[Object.keys(env).find(k => k.toLowerCase() === name.toLowerCase())];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s+(.+?)\s{2,}REG_(?:EXPAND_)?SZ\s{2,}(.+?)\s*$/.exec(line);
    if (!m) continue;
    let known = true;
    const path = m[2].replace(/%([^%]+)%/g, (all, name) => of(name) ?? (known = false, all));
    // reg.exe writes in the console's old code page: a letter outside it comes back as "?" or a replacement mark, which no folder name can hold.
    if (known && win32.isAbsolute(path) && !/[?\uFFFD]/.test(path)) out[m[1]] = path;
  }
  return out;
}

/** The folder by its .NET name (`MyDocuments`), or null. */
export function windowsFolder(name, { env = process.env, run = () => execFileSync('reg.exe', ['query', KEY], { encoding: 'utf8', timeout: 5000, windowsHide: true }) } = {}) {
  try { return parseShellFolders(run(), env)[FOLDER_VALUES[name]] ?? null; } catch { return null; }
}
