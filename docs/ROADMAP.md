# Kairos roadmap

What the owner asked for (2026-12-15), in order, with what was found out about each. "Reported" numbers are the projects'
own unless marked; nothing here has been tested in Kairos yet unless it says so.

## 1. Browser and desktop control, with secrets the agent can use but never sees

Example jobs: set up a Hetzner server, configure a Cloudflare firewall.

**What exists.** The bundled Playwright MCP (harness, `@playwright/mcp`) drives Chrome or Edge, can attach to the person's own
signed-in browser (`--extension`) and has a `--secrets` file option. It is opt-in in Settings > Tools. There is no Windows desktop control.

**Design.**
- **Vault:** secrets live in Windows Credential Manager, entered by the person in a Kairos window, never in a chat. There is no
  command that reads one back.
- **References only:** the model sees names, such as `{{secret:hetzner}}`. Kairos's own process puts the value in at the last
  moment, after the model is done, and only where that secret is allowed (a list of sites or programs per secret).
- **Scrubbing:** everything that comes back (pages, command output, errors, logs, screenshots of fields, the saved chat) is
  checked for the value and for its common encodings before the model or the disk sees it.
- **Limits that hold:** the local model already means nothing is sent to an AI company. A vault stops a key from leaking; it does
  not stop a web page from tricking the agent into misusing a key it is allowed to use. So: approval for every use at first,
  narrow keys (a Cloudflare token for one zone, not the global key), and spending or deleting always asks.
- **APIs before clicking:** Hetzner and Cloudflare both have full APIs. A small tool per service is faster, checkable, and
  can show a plan before it changes anything. The browser is for sites without one; the desktop for programs without either.

Order: vault and references, then service tools (Hetzner, Cloudflare), then the browser with the vault, then the desktop.
Existing brokers to compare before building: mcp-warden, Passman (MIT), fnox, playwright-secure-mcp. Windows support unchecked.

**Built on 2026-12-17: the vault** (`server/vault.mjs`, the side panel's Vault tab, `kairos vault`). Not in Credential Manager after all: one file in
Kairos's data, sealed with AES-256-GCM, its key protected by Windows (DPAPI) for this user only. Each secret names the sites it may be used on. The agent
has three tools: `secret_list` (names and sites), `browser_fill_secret` (types a value into a page field) and `secret_web_request` (a request with
`{{secret}}` in a header, address or body). None of them returns the value, all refuse in plan mode, and every browser result is scrubbed of each
value in its raw, base64, URL and JSON forms. Not yet: secrets for programs (only sites), service tools (Hetzner, Cloudflare).

## Asked for on 2026-12-16 (order to be decided)

**First answer too slow.** In the app the first message of a chat reads about 12,400 tokens of instructions and tool descriptions at about
54 a second: 231 of 285 seconds in the first trial (small model, GTX 1660 Ti). Later steps reuse it. To try: fewer tools by default,
reading it once when the model loads, keeping it on disk between starts, a larger prompt chunk.

**A to-do list the agent works through alone. Built on 2026-12-17** (`server/todo.mjs`, Tasks > To do, `kairos todo`): many jobs at once, in order, one at a
time, each in its own chat and folder; a job that needs a yes is set aside; a check of every result; splitting a big goal; a start time; it survives a restart.
Not yet: limits on time or tokens for one job that a person can set, jobs that wait for another job, adding a job from inside a chat.

**Helpers on an online model.** The local model stays in charge and hands parts of a job to helpers on OpenRouter or Experiential Labs, which really run
side by side. Today: both can be added as a connection, and a helper runs on a connected model when it is asked for by name. Wanted:
- one switch, Helpers: Off, This computer, Online (with the model to use). Off means their tools are not sent to the model at all.
- no internet: online helpers switch themselves off, the chat says so once, and the job goes on alone.
- what leaves the computer is shown before the first time in a chat. Files a helper may read are named; secrets never go.
- a limit on money for each job and each day, kept by Kairos, as well as the limit on the key itself.
- Experiential Labs stores prompts by default; not storing them needs its paid plan (Pro). Ask for routes that do not train on the data.

**Built on 2026-12-17** (`server/helpers-online.mjs`, Settings > General > Helpers, `kairos helpers`): the switch (Off leaves the helper tools out; This
computer keeps helpers on local models; Online adds one chosen model and makes it the helpers' default). Online helpers' requests go through this host
(a `~h` route of the profile, forwarded by llm-shape.mjs): before each one the connection's address is checked (no answer: refused, said once in the
window, the agent does the part itself) and the per-job and per-day limits in dollars; after each one its cost is written down (OpenRouter's reported
cost, or the tokens times prices the person sets; a model with neither is refused while limits are on). A refused request comes back as the helper's
own short answer with the reason, so the agent can say why. Tested with the real local model and a stand-in provider on this computer (no key, no money):
a helper ran and was metered, then was refused by the day's limit and by "no internet", and the agent finished the work itself each time.
Not yet: showing what leaves the computer before the first time in a chat (Settings says it in one line: the task and whatever the helper reads with
its tools), limiting which files a helper may read, a price list fetched from OpenRouter.

**Built on 2026-12-17: the side panel** (`src/app/SidePanel.tsx`, `server/side-routes.mjs`): Browser in the person's hands (the agent's own, so sign-ins are shared;
fits the panel or desktop size), the project's apps from .claude/launch.json with a play button, real terminals (node-pty, xterm.js), Files, Changes with undo points
(`server/undo.mjs`), Activity with the safety feed and run replay (`server/activity.mjs`), and Tasks (the to-do list, downloads, terminals). Ctrl+J.
Not yet: dragging files into the panel, more than one browser tab, a terminal in the terminal (`kairos` says it is in the window).

**A side panel like Claude Code's.** Tabs beside the chat: Changes, Browser, Files, Terminal, Background tasks. The browser tab lists the
project's own apps with a play button, read from the project's `.claude/launch.json`, so apps set up for Claude Code appear in Kairos too.
Already there: a live picture of the agent's browser (look only) and file previews. Missing: a browser the person can use, a terminal, changes, and
the app list. The agent component already ships the terminal parts (node-pty, xterm, dsh-terminal).

**A model library (asked for on 2026-12-16).** Find, download and switch models from Hugging Face inside Kairos, for all kinds of work.
- Search Hugging Face, or paste a link. No model is hidden: uncensored builds are listed like any other, with their figures.
- Each model shows what it is good at (tools, coding, pictures, long texts, chat), its size, its licence, whether it fits this computer, and whose figures those are.
- Kairos's own test jobs can be run on a model, so models are compared on this computer and not only by their makers' figures.
- Files that several models share (the Qwen4 word table, 21.8 GB) are kept once. A download says its size and the free space first, and can go on after a stop.
- What runs today on the Strata engine: Qwen4, Qwen3.6, Ornith 1.5, Inkling 2 Mini, Ling 3.2, Flash-Next, and fine-tunes of these. Gemma, Llama and others need
  another engine: first through an Ollama that is already installed, as a local connection.

**The terminal and the window stay equal (asked for on 2026-12-16).** Both talk to the same host, so tools, approvals and chats are shared. Every new feature gets its
`kairos` command in the same change, with a test: to-do list, models, memory, helpers. A window that only the app can show is said so in the terminal.

**Built on 2026-12-17:** search, versions with sizes and fit, downloads, watched folders, rename, move and delete (`server/library.mjs`, Models > Library,
`kairos library`). Also built on 2026-12-17: Set up in one click (`server/library-setup.mjs`), the engine's own check and plan, asking first only when
something is fetched; tested on this computer up to that question (the only candidate, Qwen3.8-Flash-Next, would fetch a drafter and possibly missing
model files, so the setup itself was not run). Not yet: Kairos's own test jobs on a model, models with terms to accept, renaming or moving
a model that is in use, files other than GGUF from Hugging Face.

**Watched model folders (asked for on 2026-12-16).** The person names folders, on any drive, and Kairos keeps an eye on them.
- Every model in them appears in the app by itself, also when it was put there by hand: name, size, what it is, whether the engine can run it.
- Models can be renamed, moved to another folder and removed in the app. Removing one deletes its files from the drive.
- Before a delete the app names the files, their size and what else uses them (a word table shared by several models stays). They go to the Recycle Bin when they
  fit in it; otherwise the app says the delete is for good.
- One main models folder for everything, with other drives as extra storage. The folders of Ollama and LM Studio are left out (decided on 2026-12-16): their files
  have names and shared parts of their own. Ollama keeps running the image and embedding models until Kairos takes those over.
- A drive that is unplugged or does not answer must not slow the app: its models are shown as away.

**Asked for and built on 2026-12-17: talking with Kairos.** Speak to it like a person; it knows when it is spoken to and when not, and can be
interrupted (docs/TERMINAL.md, Voice). Offline: sherpa-onnx in a worker thread of the host, Silero VAD, NVIDIA Parakeet v3 int8 (speech to text,
about 0.2-0.5 s for a sentence on this CPU), Kokoro v1.0 (voices, faster than real time). Kairos's own text-to-sounds (voice-words.mjs) replaces
espeak-ng, which is GPL and which sherpa-onnx 2.x no longer ships. Whether speech is for it is decided by rules (its name, an open conversation,
words to someone else, its own words echoed back), not by asking the model, so nothing waits on the model and the chat's cache is not disturbed.
Freefall (github.com/walidboulanouar/freefall, MIT) was read first; its Windows client has no microphone yet, so nothing of it runs here.
Not yet: telling voices apart (a voice print would let it ignore a TV or another person even mid-conversation), a wake word while the window is
closed, echo cancelling in the terminal, and the model's own judgement for unclear cases.

## 2. Memory for years

**Today** (`server/cognitive-memory.mjs`): on, but modest. It saves only when the model calls `memory_remember`, or after
phrases like "from now on"; 500 items per folder; recall only at a chat's first turn; matching by hashed words, so a
paraphrase is easily missed. No screen shows it. Old chats are not searchable by the agent.

| | Option | What it is |
|---|---|---|
| Simplest | **Every chat, searchable** | Keep every transcript forever and index it in the SQLite that is already there; turn on the harness's own session search; dates on everything. No new software. |
| Ready-made | [MemPalace](https://github.com/MemPalace/mempalace) (MIT) | Stores conversations word for word, needs no model to write. A [Windows regression](https://github.com/MemPalace/mempalace/issues/3167) is open in 3.12.0. Fallback: [basic-memory](https://github.com/basicmachines-co/basic-memory), Markdown files you can edit in Vim (AGPL-3.0). |
| Luxury | [Hindsight](https://github.com/hindsightai/hindsight) (MIT) | Facts with the date they happened and the date learned, linked to their source; merges and corrects over time. Native Windows, 1.5 to 2 GB RAM; its writing shares the one local model. |

**Plan:** the simplest first, because raw transcripts can feed either of the others later. Research agrees:
[LongMemEval](https://arxiv.org/html/2410.10813) found that replacing raw text with summaries generally hurt, and that search
that knows dates raised recall. Then a real local embedding model, then a Memory screen (see, correct, forget), then backups.

**First:** Strata deletes chats seven days after they are archived (`src/lib/store.ts`). Kairos must never do that.

**Built on 2026-12-18: step 1 of [MEMORY.md](MEMORY.md), records and hybrid search** (`server/memory/`, Settings > Context and
memory > Memory of earlier chats, the chat search, `kairos recall`, `kairos memory`). Every chat kept (archived chats are no longer
deleted) and indexed by words (FTS5) and meaning (Qwen3-Embedding-0.6B on llama.cpp, processor), re-ranked by hs-rerank-1 (ONNX,
processor); matching earlier chats added to each message; `memory_search` and `memory_read` for the agent, allowed in Read only.
Measured: right passage first 31/31 on made-up chats; in the app a new chat answered a question about an earlier chat, in other
words, with the chat and day. Not yet: compiled pages, open threads, skills, the Memory screen (steps 2 and 3).

**Built on 2026-12-18: step 2 of [MEMORY.md](MEMORY.md), what Kairos knows** (`server/memory/facts-store.mjs`, `learn.mjs`, `pages.mjs`,
`learner.mjs`; the side panel's Memory tab, `kairos memory`, Markdown in `Documents\KairosData\Memory`). Quiet chats are read by the local
model when nothing else runs; each fact needs the person's own words, found by code, and a second yes from the model; facts change, finish
and disagree with a history and an undo. The pages are printed by code, so the planned test questions for pages are not needed. Not yet:
skills from work (step 3), facts from folders or notes, a backup, the older `memory_remember` notes in the same list (they are shown beside it).

**Shape (asked for on 2026-12-16): hybrid search, the agent decides when to look, and knowledge compilation.** No limit on the number of notes.
1. *Raw records*: every chat, note and job result, kept as it was. Never rewritten.
2. *Compiled pages*: Markdown pages by subject that link to each other, readable in Obsidian. Every fact names its source. This is the "LLM wiki" pattern.
3. *Search*: compiled pages first, then the raw records; by words and by meaning.
4. *Upkeep while the computer is idle*: add what is new, merge doubles, ask when two facts disagree.

**To try first:** [QMD](https://github.com/tobi/qmd) (MIT, by Tobi Lütke, Shopify). It searches folders of Markdown by words and by meaning and re-ranks, with small local
models, and can be used as a Node library inside the host. Open Windows problems on 2026-12-16 (hangs, failed installs, its background service): test it on this computer
before relying on it, on the processor only, because the graphics card is full with the main model.

**Checked against the research on 2026-12-17.** The shape stands, with the weight moved: good search over the raw records first, compiled pages as a checked helper.
- [Raw history against six memory systems](https://arxiv.org/abs/2610.24671) (Oct 2026, answers by a 30B-A3B model like ours): no steady gain over searching the raw
  history well. Built memory helps with tight context and smaller models, which is this computer. Some systems lose the fact while building.
- [WiCER](https://arxiv.org/abs/2605.07068) (May 2026): pages compiled without a check failed badly in 53 to 60% of cases. Asking test questions of the pages and putting
  back what was dropped recovered 80% of the loss. So: no compiled page is used before it passes its questions.
- [BM25 at scale](https://arxiv.org/abs/2607.26497) (Jul 2026): word search is the strongest cheap default as a collection grows, and the agent's own looking works best
  after a ranked search, not instead of it. Graph databases were costlier and behind.
- [LongMemEval-V2](https://arxiv.org/abs/2605.12493) (May 2026): for remembering how jobs are done, an agent that searches its saved job records as files scored 72.5%,
  plain RAG 48.5%. It is slow. So: keep every job's record as files, plus short notes on what worked and what went wrong.
- [HEAMS](https://arxiv.org/abs/2611.20144) (Nov 2026): no system leads everywhere, and strong scores can come with weak protection against planted memories. So: rules
  for what may be kept and what may be recalled, and a delete that really deletes.

**Rules:**
- Adding something and making it searchable are two steps, and the list shows which items are not searchable yet. Nothing is missing in silence.
- Compiling shows how much of the material it covered, can stop and go on, and makes no doubles.
- Where the agent may look is part of the search itself, never a filter after it.
- A quoted source opens at the exact passage; one that changed since is marked as old.
- An answer says whether it comes from the material, from an earlier chat, or from the model itself.
- Things from outside wait for a yes before they become memory, and text in them is never an instruction.

## 3. Artifacts and a dashboard the agent builds

- A file the agent writes opens in the preview panel. The `present` tool, which the agent is told to use, is not connected to
  it. Connecting it is the first step.
- Missing next to Claude's artifacts: a library across chats, versions, editing in the panel, storage inside a page.
- **Dashboard:** no such thing exists. Plan: a Dashboard screen that shows an agent-owned page from the data folder, and a tool
  for the agent to update it (the memory tool is a ready pattern), refreshed by Strata's scheduled tasks.

**Built on 2026-12-17** (`server/artifact-library.mjs`, the side panel's Artifacts tab, `kairos artifacts`): a library across chats (HTML pages, Markdown,
SVG, CSV, JSON, text) where every version is kept and an old one can be made the newest again; a dashboard of cards (a value with a label, a short text,
a table) that the agent sets by name. Agent tools: artifact_save, artifact_list, artifact_read, dashboard_update (served with the browser tools; plan mode
only reads). Tested with the real local model: it saved a price list and set a card, then read the list, saved a raised-price version with a note and
changed the card. Not yet: the `present` tool and the per-chat preview panel feeding the library, editing in the panel, scheduled tasks that refresh
the dashboard by themselves (a to-do job or a Task can ask the agent to).

## 4. Better at 3D, games, web and UI: tools first, then training

Qwen4-35B-A3B can be trained (Apache-2.0, full weights published). Not on a 6 GB card; on a rented one.

Reported before and after, for models of similar size:

| Skill | Model | Before | After |
|---|---|---|---|
| Blender scenes | Qwen3.8-27B | 53.0 | 70.1 |
| Three.js scenes | Qwen3.8-27B | 51.6 | 57.6 |
| Web pages | Qwen3.6-35B-A3B | 48.8 | 56.9 |
| Small games | Qwen3.6-35B-A3B | 68.8 | 75.3 |
| Coding agent | Qwen3-Coder-30B-A3B | 51.6 | 61.7 |
| Secure code (CWEval) | QwQ-32B | 48.2 | 62.2 |

Sources: [3D](https://arxiv.org/html/2611.28783), [web and games](https://arxiv.org/html/2611.05151),
[coding](https://arxiv.org/html/2606.16038), [security](https://arxiv.org/abs/2604.03587). Training can also make a model worse:
[an independent test](https://arxiv.org/html/2501.08200) found one security tuning halved its working code.

- **Free and first:** let it run its work, read the error and try again. One model went from
  [53.5% to 92.7% of Blender scripts running](https://arxiv.org/html/2606.01057) with no training. Kairos's model can also look at its own render.
- **The engine cannot load a LoRA.** A trained model has to be merged and converted to a standard format the engine accepts. The current 2-bit format cannot be made at home.
- **Cost:** a first small run is about $2 of rented GPU by the researcher's arithmetic, before mistakes; serious ones reported $1,000 to $2,000.
- **Path:** write 40 to 50 fixed tasks and score today's model; add the retry loop and a skill, score again; practise on a small
  model; then one LoRA, kept only if it beats the second score.

## 5. Image creation

The engine can run Qwen-Image-2.1-Turbo on this card by parking the chat model (about 10 GB of downloads, `docs/IMAGES.md`
upstream). **Its licence is research-only, so not for a shop.** Find a model whose licence allows commercial use first.

**Built on 2026-12-17: image and video tools with no AI model** (`server/media-tools.mjs`, `kairos media`, the Files tab of the side panel): resize, crop,
rotate, flip and convert pictures (PNG, JPG, WebP); trim, resize, change speed, mute and convert videos (MP4, WebM, GIF); stills from a video; its sound
as MP3. ffmpeg does the work (found on PATH; Kairos does not ship it). Agent tools media_info, image_edit, video_edit, video_frames, audio_extract. Every
result is a new file beside the original, inside the chat's folder. Tested with the real local model (a 300 px WebP copy and a GIF made through the tools)
and in the window (a resized copy from the Files tab). Not yet: joining clips, text or a logo on a picture, batch edits of a folder, shipping ffmpeg.

**Fixed on 2026-12-18: two chats at once.** Kairos's own tool server (browser, vault, artifacts, media) serves every chat, and the Harness does not tell
it which chat calls. The host used to send every call to the chat that started last, so a chat in the terminal and one in the window could act in each
other's folder or browser. Now each call carries its chat (`agent/plugins/strata-chat-tag.mjs` wraps those tools in place, before their first call;
a helper's calls count for its chat). Tested with two chats at once, each with its own photo.png: each copy landed in its own folder (before: both in
the newer chat's folder).

**Decided on 2026-12-18: documentation and versions.** The GitHub wiki is published from `docs/wiki` (Diátaxis: a tutorial, how-to guides,
reference, explanation), and every change keeps it, `CHANGELOG.md` and the other docs current (AGENTS.md). Kairos has its own version line:
the first release is 0.3.0, tagged `kairos-v0.3.0`, based on Strata 0.2.33 (docs/VERSIONING.md). The app's own version strings were checked
against the updater and set to 0.3.0 on 2026-12-18.

**Measured and built on 2026-12-18: conversations at once.** Two chats share the one model slot: the engine answers them strictly in turn at full
speed (about 38 to 45 tokens a second), so each waiting chat waits about one answer (one chat 6.8 s; two 7.1 and 11.2 s; three 6, 10 and 14.2 s).
The slow speeds seen before were the waiting counted into the speed. Settings > General > Conversations at once and `kairos limit N|none` cap how
many chats work at once (`server/conversation-limit.mjs`); the rest wait in line and are told why. No cap unless set.

**Built on 2026-12-18: staying signed in.** Kairos's browser keeps one profile (`browser/profile` in the data folder), so sign-ins and
"remember me" cookies last across restarts; a second browser at the same time gets a copy. Saved logins in the vault (`server/site-logins.mjs`,
`kairos vault login`, the agent's `browser_sign_in`) fill and send a site's sign-in form by themselves, on that site only. Sites that refuse an
automated browser (Google, Cloudflare checks) are signed in to by the person in a normal browser window on the same profile ("Sign in yourself"
in the Browser tab); Kairos does not try to get past those checks. Also: a full-screen button for the Browser tab. Tested on a local sign-in page:
signed in by itself with "remember me" ticked, still signed in after the browser was restarted, and the normal window's sign-ins used after it closed.

## Models (decided 2026-12-15)

- **Everyday:** Qwen4-35B-A3B, the only open Qwen 4 model so far (Qwen4-Max is online only). Try its IQ3_XXS size (15.5 GB, 2.1 GB
  more than today's IQ2_S): its makers report the full model's average score, against 95.3% for IQ2_S.
- **Being compared:** the same model at UD-Q6_K_XL, the closest to the original that fits this machine (97.83% same top choice as the
  full-precision model, by its maker's figures). Prepared, not run yet. It wants about 45 GB of free memory.
- **Heavy jobs:** Qwen3.8-Flash-Next Q2_0 (125B, 6B active), already downloaded on this machine. Slower; needs about 44 GB of
  free memory. The owner has tested it and wants it kept as an option. Licence: fine for a shop, but selling an AI assistant
  with it inside needs Qwen's permission.
- **Passed on:** Ornith-1.5-35B-A3B. When a bigger open Qwen 4 appears, compare it here first.

## Also found switched off

Local speech-to-text (SenseVoice), shells that stay open between steps, a second model that reviews each risky tool call,
Word/Excel/PowerPoint skills, agent teams (conflicts with Strata's helpers).
