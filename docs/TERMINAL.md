# Kairos in a terminal

`kairos` is the same agent as in the window: same chats, same tools, same approvals, same model. If the app is closed, the
command opens it.

```text
kairos                              talk to the agent in this folder
kairos "fix the failing test"       one task; the answer goes to stdout, then it exits
git diff | kairos "review this"     a pipe is read as part of the task
kairos -c        kairos -r ID       go on with the last chat, or a certain one
kairos chats                        list chats
```

`--mode ask|read|auto|chat` sets what it may do (ask first is the usual), `--effort off|low|medium|high|max` how long it
thinks, `--dir` the folder. A one-task run has nobody to ask, so it never makes a change unless you give it `--mode auto`.

While talking: `/help` lists the commands. **Ctrl+G** (or `/edit`) opens the message in `$VISUAL`, `$EDITOR`, else Vim, else
Notepad: write, `:wq`, and it is sent. Ctrl+C stops an answer; twice quits. `:q` works too.

## The to-do list

Jobs the agent works through alone, one at a time, each in its own chat. The window shows the same list under Tasks > To do.

```text
kairos todo add "TASK" --done-when "what must be true" --mode auto     add a job (a pipe adds one per line)
kairos todo split "BIG GOAL"        the model cuts it into jobs; nothing is added before you say yes
kairos todo edit                    the jobs that have not started, in Vim: move, delete and add lines
kairos todo start [--at 23:00]      begin now or later; pause starts no new job
kairos todo                         how far it is
kairos todo yes 3 · no 3 · say 3 "TEXT" · open 3      answer a job that waits, or go on in its chat
```

- **A job that needs a yes steps aside** and the next one starts. Your answer is used when the job running then is finished.
- **Every result is checked** by a second look that did not do the work and can only read. What it finds missing goes back to the worker, twice at most;
  then the job is marked as needing you. "Could not be checked" is said, never hidden. The check is done by the same model, so it finds most slips, not all:
  a clear `--done-when` helps it most.
- A chat you are having comes first. After a crash or a restart the open job goes on from its chat. One job may take four hours.

## Engine tools

Strata's Terminal tools, with Kairos's folders: `kairos models list`, `doctor`, `monitor`, `status`, `logs`, `launch`, `tune`,
`bench`, `topo` and more (`kairos tools`, and `--help` after any of them). `update` and `install` are left out: they download
Strata's engine releases, and Kairos takes those in on purpose ([FORK-PLAN.md](FORK-PLAN.md)). Strata's own `code` command is
left out because it was never finished there; `kairos` is the agent.

## Where it lives

`scripts\add-shortcuts.ps1` adds the app's `bin` folder to your PATH. The program is `app/host/cli/`; the engine tools are
`terminal/` (Strata's, MIT, upstream v0.2.33, `4f07a6b`).
