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

## Engine tools

Strata's Terminal tools, with Kairos's folders: `kairos models list`, `doctor`, `monitor`, `status`, `logs`, `launch`, `tune`,
`bench`, `topo` and more (`kairos tools`, and `--help` after any of them). `update` and `install` are left out: they download
Strata's engine releases, and Kairos takes those in on purpose ([FORK-PLAN.md](FORK-PLAN.md)). Strata's own `code` command is
left out because it was never finished there; `kairos` is the agent.

## Where it lives

`scripts\add-shortcuts.ps1` adds `Documents\Kairos-App\bin` to your PATH. The program is `app/host/cli/`; the engine tools are
`terminal/` (Strata's, MIT, upstream v0.2.33, `4f07a6b`).
