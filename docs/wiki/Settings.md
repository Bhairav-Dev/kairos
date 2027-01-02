# Settings that matter

Most of Kairos works without changing anything. These are the settings worth knowing. The Settings screen has a search box:
typing the name below finds the setting.

## Per chat

| Setting | Where | Values |
|---|---|---|
| **Mode** | Beside the message box; `--mode` or `/mode` in a terminal | **Chat only** (no tools) · **Ask first** (asks before commands and file changes; the usual) · **Read only** (reads and plans, changes nothing) · **Auto** (reads, edits and runs commands without asking) |
| **Effort** | Beside the message box (the menu says what effort means and marks the model's own default *Recommended*); `--effort` or `/effort` | Off, Low, Medium, High, Max, or the levels the model has (Qwen 4: Off, Low, High, X-High). More thinking is slower and often better. The same menu has the **Thinking limit** (No limit, 2K, 8K, 32K tokens a step). |
| **Auto thinking** | The switch at the bottom of the Effort menu (the button then says, for example, *High · Auto*); `--auto-think` or `/auto on` | Steps that follow tool results which worked (a file read, a search, an edit, a command that passed) think at most about 1,000 tokens; the first step of an answer and a step after anything that failed think fully. The level stays the same, so the model does not read its instructions again. |
| **Folder** | When the chat starts; `--dir` or `/folder` | The one folder the chat works in. |

Read the [Safety and privacy](Safety-and-Privacy) page before using **Auto**.

## Settings screen

| Setting | What it does |
|---|---|
| **New chats** | What a new chat starts with: its mode, its effort, how long it may think, and Auto thinking. A chat you are in keeps its own choice. |
| **Helpers** | Off · This computer · Online, with the online model and the dollar limits per job and per day. See [Use online helpers](Use-Online-Helpers). |
| **Conversations at once** | How many chats may work at the same time (No limit, or 1, 2, 3, 4, 6, 8). Chats share the one local model and take turns at it, so each extra chat waits about one answer; over the limit a chat waits in line and says why. No limit unless you set one. Also `kairos limit N` or `kairos limit none`. |
| **Helper time limit** | Stops a helper that works longer than this. Off lets helpers run as long as they need. |
| **Tools** (its own panel) | Switch groups of the agent's tools on and off: run commands, read and change files, find files, long-running jobs, open web pages, search the web, helpers, goals, questions for you, to-do list, skills, show results, and the browser. See [The agent's tools](Agent-Tools). |
| **Models** (its own panel) | Online connections and their keys (for example OpenRouter), used by online helpers. |
| **Auto-load last used model** | Load the last model when Kairos starts, if it is ready on disk. |
| **Check for updates automatically** | See [Versions and Strata](Versions-and-Strata): Kairos's updater never contacts Strata. |
| **Appearance** | Dark (the default on first run), Light or System, and reading size, width, spacing and motion. |
| **Memory of earlier chats** (Context and memory) | Sets up search by meaning, shows what is indexed, and turns off adding matching earlier chats to each message. See [Remember earlier chats](Remember-Earlier-Chats). |
| **Context and memory** | How older messages are summarised and how much RAM to keep free. Some of these are marked experimental. |

## Voice

Set in the voice bar of the window, or with `kairos voice set`: the voice, its speed (0.8 to 1.3), how long a conversation stays
open (30 seconds by default), whether replies are spoken, and the thinking before a spoken answer (Low by default).
See [Talk with Kairos by voice](Talk-with-Kairos-by-Voice).

## Files outside the app

| File | What it is |
|---|---|
| `.claude/launch.json` in a project folder | The project's apps for the side panel. See [Use the side panel](Use-the-Side-Panel). |
| `.gitignore` in a chat folder | What it names is left out of [undo points](Take-Back-a-Change). |
