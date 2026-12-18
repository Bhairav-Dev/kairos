# Run a to-do list

Give Kairos a list of jobs and let it work through them alone, one at a time, each in its own chat. Every result is checked
before the job counts as done.

The window shows the same list under **Tasks > To do** (and in the side panel's **Tasks** tab).

## 1. Add jobs

```powershell
kairos todo add "Write a README for this folder" --done-when "README.md exists and lists every script" --mode auto
```

- `--done-when` says what must be true when the job is finished. A clear one helps the check most.
- `--mode` is what the job may do: `ask` (the usual: the job is set aside when it needs a yes), `read` (look only) or `auto` (full access, never asks).
- `--dir FOLDER` and `--effort LEVEL` set the job's folder and thinking; `--no-check` skips the check of its result.
- Pipe a list to add one job per line:

```powershell
Get-Content jobs.txt | kairos todo add --mode auto
```

Or let the model cut a big goal into jobs. Nothing is added before you say yes:

```powershell
kairos todo split "Tidy up the photos folder: rename, resize, and write an index page"
```

## 2. Arrange them

```powershell
kairos todo edit
```

The jobs that have not started open in your editor as lines (`$VISUAL`, else `$EDITOR`, else Vim, else Notepad): move, delete
and add lines, then save and close. `kairos todo edit 3` opens the full text of job 3.

## 3. Start

```powershell
kairos todo start              # begin now
kairos todo start --at 23:00   # begin later
kairos todo                    # how far it is
kairos todo watch              # follow along
kairos todo pause              # start no new job; the one running finishes
```

`kairos todo stop 3`, `retry 3`, `rm 3` and `clear` stop, retry or remove jobs.

## 4. Answer a job that waits

A job that needs a yes **steps aside** and the next one starts. Answer it when you like; your answer is used once the job running then is finished.

```powershell
kairos todo yes 3              # allow what job 3 asked
kairos todo no 3               # refuse it
kairos todo say 3 "Use the blue logo instead"
kairos todo open 3             # go on in job 3's chat yourself
```

## How results are checked

Every result gets a second look by a reader that did not do the work and can only read. What it finds missing goes back to the
worker, twice at most; then the job is marked as needing you. "Could not be checked" is said, never hidden.

The check uses the same model as the worker, so it finds most slips, not all.

## Good to know

- A chat you are having comes first; jobs wait for it.
- After a crash or a restart, the open job goes on from its chat.
- One job may take up to four hours.
- **Not yet:** time or token limits per job that you can set, jobs that wait for another job, adding a job from inside a chat.
