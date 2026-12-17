#!/usr/bin/env node
/** Enumerate test files explicitly so npm test works without shell glob expansion. */
import {readFileSync,readdirSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
/* Relative to the host folder, where node runs (cwd below): the command line must not grow with the length of the checkout's own path. 337 absolute paths in a worktree
   with a long name were 34,272 characters against Windows' 32,767 and the spawn failed with ENAMETOOLONG; relative, the line is about 12,000 wherever the checkout is. */
const files=readdirSync(resolve(root,'tests')).filter(name=>name.endsWith('.test.mjs')).sort().map(name=>`tests/${name}`);
/* Every test file runs against scratch copies of the per-user places the host writes to (the owner's real profile is never touched). */
import {existsSync,mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const scratch=mkdtempSync(join(tmpdir(),'strata-host-suite-profile-'));
// Harness discovers personal skills through the home directory, independently of APPDATA/XDG.
// AppData\Local is there because Chrome looks for its own folder in it, and refuses to be driven when there is none.
const home=join(scratch,'home');mkdirSync(join(home,'AppData','Local'),{recursive:true});
// KAIROS_STRATA_UPDATES: Strata's own update check, which Kairos turns off, stays tested.
const env={...process.env,KAIROS_STRATA_UPDATES:'1',HOME:home,USERPROFILE:home,STRATA_HOME:home,STRATA_SETTINGS_FILE:join(scratch,'app-settings.json'),STRATA_COMPONENTS_DIR:join(scratch,'components'),LOCALAPPDATA:join(scratch,'Local'),APPDATA:join(scratch,'Roaming'),XDG_DATA_HOME:join(scratch,'xdg-data'),XDG_STATE_HOME:join(scratch,'xdg-state'),XDG_CONFIG_HOME:join(scratch,'xdg-config')};
/* Run from PowerShell 7 (GitHub's Windows runners), PSModulePath names PowerShell 7's module folders first and a Windows PowerShell 5.1 child
   that a test starts cannot load Get-Acl / Get-FileHash from them: keep only the folders that are not PowerShell 7's. */
if(process.platform==='win32'&&env.PSModulePath){const ps7=p=>{const l=p.toLowerCase().replace(/\//g,'\\');return l.includes('\\powershell\\')&&!l.includes('\\windowspowershell\\');};env.PSModulePath=env.PSModulePath.split(';').filter(p=>p&&!ps7(p)).join(';');}
/* A test that never finishes fails after STRATA_TEST_TIMEOUT_MS (default 10 minutes) instead of holding the whole run for ever; extra arguments (a reporter, --test-name-pattern) go to node --test. */
/* Some tests compare the app with the Terminal's files (terminal/ at the repository root). Where that folder is missing they are left out, and said so. */
const terminal=resolve(root,'../../terminal');
const needsTerminal=['tests/computer-use-reserve.test.mjs','tests/gpu-roles.test.mjs'];
const needsTerminalNames=['the drafter memory figures in the app are the ones strata_control','(b) the Terminal and the app hold the same words','no French string keeps a plain space before',
  'every German string addresses the reader as Sie','A19: a tuning measured on an older engine says so',"the app's fit word is Control's"];
const skips=[];
if(!existsSync(terminal)){
 for(const name of needsTerminal)if(files.includes(name))files.splice(files.indexOf(name),1);
 for(const name of needsTerminalNames)skips.push(`--test-skip-pattern=${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`);
 console.log(`Left out (they read Strata's Terminal, which is not in this repository): ${needsTerminal.length} files and ${needsTerminalNames.length} tests.`);
}
const timeout=Number(process.env.STRATA_TEST_TIMEOUT_MS)||600000;
/* Some files start the real host, which takes 4 to 6 seconds each time (it asks Windows about the hardware). Several at once run past their own start limits or
   never finish, so each runs in a process of its own, one after another. A file that fails with its servers up never ends by itself: it is stopped after 5 minutes. */
const startsHost=name=>{const text=readFileSync(resolve(root,name),'utf8');return /\b(?:spawn(?:Sync)?|fork)\(/.test(text)&&text.includes('index.mjs');};
const hostFiles=files.filter(startsHost),others=files.filter(name=>!hostFiles.includes(name));
const run=(list,limitMs=0)=>new Promise(done=>{
 if(!list.length)return done(0);
 const child=spawn(process.execPath,['--test',`--test-timeout=${timeout}`,...skips,...process.argv.slice(2),...list],{cwd:root,stdio:'inherit',env});
 const limit=limitMs&&setTimeout(()=>{
  console.error(`${list[0]} did not end within ${limitMs/60000} minutes: stopped.`);
  if(process.platform==='win32')spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true});else child.kill('SIGKILL');
 },limitMs);
 child.on('error',error=>{console.error(error.message);clearTimeout(limit);done(1);});
 child.on('exit',(code,signal)=>{clearTimeout(limit);done(code??(signal?1:0));});
});
const first=await run(others);
if(hostFiles.length)console.log(`Now the ${hostFiles.length} files that start the host, one at a time.`);
const failed=[];
for(const file of hostFiles)if(await run([file],300000))failed.push(file);
if(hostFiles.length)console.log(failed.length?`Of these, ${failed.length} failed: ${failed.join(', ')}`:'All of these passed.');
process.exitCode=first||(failed.length?1:0);
