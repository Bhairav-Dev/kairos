# The `kairos` command

`kairos` is the same agent as the window: same chats, same tools, same approvals, same model. If the app is closed, the command
opens it. `kairos --help` and `kairos COMMAND --help` print the help. The full description, with every rule, is
[`docs/TERMINAL.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/TERMINAL.md) in the repository.

## Talk to the agent

| Command | What it does |
|---|---|
| `kairos` | Talk to the agent in this folder. |
| `kairos "TASK"` | One task; the answer goes to stdout, then it exits. Changes nothing unless `--mode auto`. |
| `git diff \| kairos "review this"` | A pipe is read as part of the task. |
| `kairos -c` | Go on with the last chat. |
| `kairos -r ID` | Go on with a certain chat. |
| `kairos chats` | List chats (the window shows the same ones). |

| Option | Values | Meaning |
|---|---|---|
| `--mode` | `ask` (usual), `read`, `auto`, `chat` | Ask before changes · only read · never ask · no tools |
| `--effort` | `off`, `low`, `medium`, `high`, `max` | How long it thinks |
| `--dir` | a folder | Work in another folder |

### While talking

| Command | What it does |
|---|---|
| `/help` | The commands |
| `/edit` or **Ctrl+G** | Write the message in `$VISUAL`, `$EDITOR`, else Vim, else Notepad |
| `/mode ask\|read\|auto\|chat`, `/effort LEVEL` | Change the mode or the thinking |
| `/folder PATH`, `/new`, `/chats`, `/resume N`, `/copy` | Folder, new chat, list, resume, copy the last answer |
| `/load`, `/status`, `/quit` (or `:q`) | Load the model, show the state, quit |
| `/plan TASK`, `/goal TASK`, `/research TOPIC`, `/compact` | Plan first · keep working until done · search the web · shorten the history |

**Ctrl+C** stops an answer; twice quits. End a line with `\` to write another.

## Feature commands

| Command | Guide |
|---|---|
| `kairos todo` · `add` · `split` · `edit` · `start [--at HH:MM]` · `pause` · `watch` · `yes N` · `no N` · `say N "TEXT"` · `open N` · `stop N` · `retry N` · `rm N` · `clear` | [Run a to-do list](Run-a-To-Do-List) |
| `kairos library` · `folders add\|main\|drop FOLDER` · `rename` · `move` · `rm [--forever]` · `setup N [--name]` · `search WORDS [--engine]` · `show OWNER/NAME` · `get OWNER/NAME N [--to FOLDER]` | [Manage the model library](Manage-the-Model-Library) |
| `kairos downloads` | How far downloads are; pause, resume, cancel |
| `kairos changes [N]` · `changes undo N [FILE…]` | [Take back a change](Take-Back-a-Change) |
| `kairos activity [--refused\|--asked]` · `activity run N` | [Take back a change](Take-Back-a-Change) |
| `kairos apps` · `start NAME` · `stop NAME` · `log NAME` | [Use the side panel](Use-the-Side-Panel) |
| `kairos vault` · `add NAME SITE… [--note]` · `sites NAME SITE…` · `rm NAME` | [Use the secrets vault](Use-the-Secrets-Vault) |
| `kairos vault login NAME SITE USER [--manual] [--no-remember]` | [Stay signed in to your sites](Stay-Signed-In) |
| `kairos recall WORDS [--from DAY] [--to DAY] [--chat ID]` · `kairos memory` · `memory setup [--from FOLDER]` · `memory recall on\|off` · `memory index` | [Remember earlier chats](Remember-Earlier-Chats) |
| `kairos memory you` · `pages [NAME]` · `threads` · `changes` · `add` · `fix N` · `forget N` · `pin N` · `done N` · `undo N` · `keep N new\|old\|both` · `skip CHAT` · `learn on\|off` · `read` | [What Kairos knows](What-Kairos-Knows) |
| `kairos limit [N\|none]` | How many conversations may work at once; see [Settings](Settings) |
| `kairos power` | The graphics card's power limit, and whether the computer holds it back; see [Known limits](Known-Limits) |
| `kairos artifacts [WORDS]` · `show ID [N]` · `versions ID` · `restore ID N` · `save FILE [--title] [--id]` · `export ID FILE [N]` · `rm ID` · `dashboard` · `card NAME …` | [Keep artifacts and a dashboard](Keep-Artifacts-and-a-Dashboard) |
| `kairos media FILE` · `resize` · `crop` · `rotate` · `flip` · `convert` · `trim` · `gif` · `frames` · `sound` · `mute` · `speed` | [Edit pictures and video](Edit-Pictures-and-Video) |
| `kairos helpers` · `off` · `local` · `online CONNECTION MODEL` · `models` · `limit JOB DAY` · `price IN [OUT]` · `spent` · `check` | [Use online helpers](Use-Online-Helpers) |
| `kairos voice` · `setup` · `voices` · `set …` · `say TEXT [--out F.wav]` | [Talk with Kairos by voice](Talk-with-Kairos-by-Voice) |
| `kairos talk [--mic NAME] [--file F]` | [Talk with Kairos by voice](Talk-with-Kairos-by-Voice) |

## Engine tools

Strata's terminal tools, pointed at Kairos's folders: `kairos models list`, `doctor`, `monitor`, `status`, `logs`, `launch`, `tune`,
`bench`, `topo` and more. `kairos tools` lists them all; `--help` after any of them explains it.

Left out on purpose: `update` and `install` (they download Strata's engine releases; Kairos takes those in deliberately, see
[Versions and Strata](Versions-and-Strata)), and Strata's own `code` command (never finished there; `kairos` is the agent).

## Where the command lives

`scripts\add-shortcuts.ps1` (run by `build-desktop.ps1 -Shortcut`) adds the app's `bin` folder to your PATH. The program is
`app/host/cli/` in the repository; the engine tools are `terminal/` (Strata's, MIT, upstream v0.2.33).
