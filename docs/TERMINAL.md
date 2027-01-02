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

## Model library

Your model folders on any drive, and Hugging Face. The window shows the same under Models > Library.

```text
kairos library                           every model in your folders: size, what it is, whether the engine runs its type
kairos library folders add D:\Models     watch a folder; main FOLDER is where downloads go; drop FOLDER leaves its files alone
kairos library rename 2 "New name"       kairos library move 2 C:\models       kairos library rm 2
kairos library setup 4 [--name NAME]     make a found model ready to load: the engine checks it; asks first if it fetches anything
kairos library search qwen 35b --engine  look on Hugging Face; show OWNER/NAME lists the versions; get OWNER/NAME N downloads one
kairos downloads                         how far downloads are; pause, resume, cancel
```

- A model that Kairos, or a Strata installed beside it, runs from these files is never renamed, moved or deleted here.
- A move to another drive reads the copy back and compares it before the original goes. Nothing is ever written over.
- A delete lists the files and the size first, and needs a typed yes. They go to the Recycle Bin when they fit in it; else only for good, and it says so.
- The folders of Ollama and LM Studio are left out. A drive that does not answer shows its models as away and slows nothing down.
- A search sends only the words you typed.
- Set up (a button on each model the engine runs that is not set up yet) is the same check and setup as Models > "Use local model files": the engine
  says what the files are and plans the setup. With nothing to fetch it starts at once; when it would fetch model files or a drafter, the sizes are
  shown first. Load the model on the Models page when it is ready.

## Changes, activity and apps

The side panel of the window (Ctrl+J: Browser, Terminal, Files, Changes, Activity, Tasks) has these in the terminal too, for the folder you are in:

```text
kairos changes                      what the agent changed here, turn by turn      kairos changes 2      its diff
kairos changes undo 2 [FILE…]       take a turn back (an undo point of now is kept first, so this can be undone too)
kairos activity [--refused|--asked] what the agent did, asked and was refused       kairos activity run 1   one run, step by step
kairos apps · start NAME · stop NAME · log NAME     the project's apps from .claude/launch.json
```

- Before the agent may change files (ask or auto mode) Kairos keeps an **undo point** of the folder, in a store of its own: any folder, git or not, and the
  project's own repository is never touched. Left out: what .gitignore names, node_modules and the like, model weights, files over 40 MB, repositories
  inside the folder; a drive, a home folder or Documents get no points. A turn that changed nothing leaves none behind. 120 points and 30 days are kept.
- Every turn is recorded with its steps, who said yes or no, and what the browser showed; 150 runs and 60 days of the feed are kept.
- The browser and the terminal of the panel are in the window only. The agent uses the same browser, so a sign-in you make there is its too.

## Vault

Keys and passwords the agent may use by name, without ever seeing them:

```text
kairos vault                                    the secrets: names, sites, how often used (never a value)
kairos vault add NAME SITE [SITE…] [--note TEXT]   asks for the value without showing it
kairos vault sites NAME SITE [SITE…]            kairos vault rm NAME
kairos vault login NAME SITE USER [--manual] [--no-remember]   a saved login: Kairos signs in to SITE by itself
```

- A secret works only on the sites you name. The agent fills it into a page field or sends it in a web request; what comes back is cleaned of it.
- The vault is a file in Kairos's data, sealed with a key that Windows keeps for your user only. Nothing, the window included, shows a value again.

## Artifacts and the dashboard

Pages, documents and tables the agent keeps for you, across chats, with every version (the side panel's Artifacts tab in the window):

```text
kairos artifacts [WORDS]                the library, newest first
kairos artifacts show ID [N]            an artifact (version N) · kairos artifacts versions ID · kairos artifacts restore ID N
kairos artifacts save FILE [--title T] [--id ID]    keep a file · kairos artifacts export ID FILE [N] · kairos artifacts rm ID
kairos artifacts dashboard              the dashboard's cards
kairos artifacts card NAME [--value V] [--label L] [--text T] [--remove]
```

- Ask Kairos to "save this to my library" or "keep today's orders on my dashboard": it uses its artifact tools. A new version never overwrites an
  old one; "restore" saves the old one again as the newest. In read-only (plan) mode it can read the library but not save to it.
- Pages are shown in a sandboxed frame in the panel: their scripts run, but apart from Kairos's own page (no access to its data or storage).

## Pictures and video (no AI model)

```text
kairos media FILE                       what it is: size, length, picture size, frame rate
kairos media resize FILE 1200[x800] [--fit cover|exact]     kairos media crop FILE W H [X Y]
kairos media rotate FILE 90|180|270     kairos media flip FILE horizontal|vertical
kairos media convert FILE png|jpg|webp|mp4|webm|gif [--quality N]
kairos media trim FILE START END        kairos media gif FILE [START END] [--width 480] [--fps 12]
kairos media frames FILE --every 5 | --count 10 | --at 1:05    kairos media sound FILE [--as wav]    mute FILE    speed FILE 2
```

- Every result is a new file beside the original (photo-edited.webp, photo-edited-2.webp, ...); nothing is written over. Only files in the chat's folder
  (or the folder you run kairos in) are read and written.
- The agent has the same tools, and the side panel's Files tab has buttons under a picture or video. They need ffmpeg (winget install Gyan.FFmpeg).

## Memory of earlier chats

```text
kairos recall WORDS [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--chat ID] [-n N]   search everything said in earlier chats
kairos memory                    what is indexed, what waits, whether search by meaning is set up
kairos memory setup [--from FOLDER]   set up the parts (sizes shown first; files already here are copied)
kairos memory recall on|off      add matching earlier chats to each message
kairos memory index              read every chat again now
```

What Kairos knows (the side panel's Memory tab; the numbers are the lines' own):

```text
kairos memory you | pages [NAME] | threads | changes
kairos memory add TEXT [--about NAME] [--due YYYY-MM-DD]
kairos memory fix N TEXT | forget N | pin N | unpin N | done N | undo N
kairos memory keep N new|old|both     two facts disagree: which is right
kairos memory skip CHAT | unskip CHAT   keep a chat out of it
kairos memory learn on|off | read     learn from chats when nothing else runs; read them now
```

In a chat, a line `remembered from "…" (day)` shows which earlier chats were added to the message. The same is in the window:
Settings > Context and memory > Memory of earlier chats, and the chat search.

## Conversations at once

```text
kairos limit            how many conversations may work at once, and how many are working and waiting now
kairos limit 2          at most two; a third waits its turn and says so in its chat
kairos limit none       no limit (the default)
```

One model on one graphics card answers one request at a time: conversations working together take turns and each is slower. The same
setting is in the window: Settings > General > Conversations at once.

## Effort and Auto thinking

```text
kairos --effort high --auto-think     think at High, less after steps that worked
/effort low                           in a chat: another level
/auto on | /auto off | /auto          in a chat: Auto thinking on, off, or the other way
```

Auto thinking caps the thinking of a step that follows tool results which worked at about 1,000 tokens; the first step of an
answer and a step after a failure think fully. The window has the same switch in its Effort menu.

## The line after an answer

After each answer `kairos` prints its time, tokens, reading and writing speed and how full the context is, for example
`24.3s · 370 tokens · read 589 tok/s · write 59.7 tok/s · context 9%`. "read from cache" means every prompt token came from the
conversation cache. The window shows the same under each answer.

## Graphics card power

```text
kairos power            the power the card may draw now, its own limit, and whether the computer holds it back
```

A laptop sets the card's power limit itself. After a flat battery an HP laptop held its GTX 1660 Ti at 30 W of its 80 W with the
charger in, and every model ran 5 to 10 times slower. When the card is held below 60% of its own limit, the window says so on the
Models page (This computer) and `kairos power` prints the same text and ends with exit code 1. The numbers come from nvidia-smi
(`enforced.power.limit` and `power.default_limit`), so only NVIDIA cards report them.

## Helpers

Helpers work on parts of a job at the same time. One switch (Settings > General > Helpers in the window):

```text
kairos helpers                         the switch, the online model, the limits, what was spent today
kairos helpers off | local             no helpers · helpers on this computer's model
kairos helpers online CONNECTION MODEL helpers on one online model (kairos helpers models lists them)
kairos helpers limit JOB DAY           dollars per job and per day (0: no limit)
kairos helpers price IN [OUT]          dollars per million tokens, for a provider that does not report the cost
kairos helpers spent · check           the last requests and their cost · is the online model reachable
```

- The local model stays in charge. With Online on, a helper started without a model name runs on the online one.
- Before every online request Kairos checks the internet and the limits; a request over a limit, or without a connection, is not sent, and the helper
  answers with the reason so the agent does that part itself. The limit stops the next request: one already running finishes.
- OpenRouter reports what each answer cost. For other providers set the price, or online helpers stay refused while limits are on.
- What leaves the computer: the task the agent writes for the helper, and whatever the helper reads with its tools (files, command output), since
  helpers have the agent's tools under the chat's mode. It does not see the chat itself. Vault secrets never go: the vault tools only give names.

## Voice

Talk with Kairos like with a person. In the window: the **Talk** button beside the message box. In the terminal:

```text
kairos voice                         what is set up, the voice and its settings
kairos voice setup                   download it once (about 1.05 GB): stays on this computer, nothing you say leaves it
kairos voice voices                  the voices · kairos voice set voice NAME | speed 0.8-1.3 | open SECONDS | replies on|off | thinking off|low|chat
kairos voice say TEXT [--out F.wav]  say something
kairos talk [--mic NAME] [--file F]  a spoken conversation in this folder's chat; Ctrl+C ends it
```

- **Starting:** say "Kairos" ("Kairos, how many orders came in?"). Its name alone gets a "Yes?".
- **A conversation:** after it spoke or was spoken to, it stays open (30 s by default): no name needed for a follow-up.
- **Not for it:** speech outside a conversation, and words to someone else ("Honey, …", "Sam, …") are shown as heard and not answered.
- **Cutting in:** speak over it and its voice drops at once. New words for it: it stops and answers those. "Stop", "wait", "hold on" or any
  single word: it stops and listens. "Mm-hm", "yeah" while it talks: it goes on.
- **Its own voice:** the window opens the microphone with echo cancelling, and words that match what it is saying are left alone. The terminal has no
  echo cancelling: use headphones there.
- **Spoken answers** are short and plain (the message carries a note asking for that); code and tables stay in the chat and the voice says so.
  Thinking before a spoken answer is Low by default (`thinking off` is fastest, `chat` uses the chat's own setting).
- Parts, all checked against pinned checksums: sherpa-onnx (Apache-2.0), Silero VAD (MIT), NVIDIA Parakeet v3 speech to text (CC BY 4.0), Kokoro v1.0
  voices (Apache-2.0). See notices/VOICE-MODELS.txt. The engine is loaded on first use (about 5 s) and let go after 10 minutes without use.
- `kairos talk` needs ffmpeg and ffplay (winget install Gyan.FFmpeg). With several microphones it asks once and remembers (`--mic usb` picks by part of its name).

## Engine tools

Strata's Terminal tools, with Kairos's folders: `kairos models list`, `doctor`, `monitor`, `status`, `logs`, `launch`, `tune`,
`bench`, `topo` and more (`kairos tools`, and `--help` after any of them). `update` and `install` are left out: they download
Strata's engine releases, and Kairos takes those in on purpose ([FORK-PLAN.md](FORK-PLAN.md)). Strata's own `code` command is
left out because it was never finished there; `kairos` is the agent.

## Where it lives

`scripts\add-shortcuts.ps1` adds the app's `bin` folder to your PATH. The program is `app/host/cli/`; the engine tools are
`terminal/` (Strata's, MIT, upstream v0.2.33, `4f07a6b`).
