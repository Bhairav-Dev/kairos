# Changelog

All notable changes to Kairos are written here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and Kairos uses [Semantic Versioning](https://semver.org) on its own version line, separate from Strata's
(see [docs/VERSIONING.md](docs/VERSIONING.md)). Kairos releases are tagged `kairos-vX.Y.Z`.

## [Unreleased]

This becomes **Kairos 0.3.0**, the first Kairos release, based on **Strata 0.2.33**.
Guides for each feature: the [wiki](https://github.com/Bhairav-Dev/kairos/wiki).

### Added

- **What Kairos knows.** When nothing else runs, Kairos reads quiet chats with the local model and keeps what is worth remembering, each
  with your own words as proof: about you, people, products, shops and suppliers, with their history, what is still open, and a diary. The
  Memory tab of the side panel, `kairos memory`, and Markdown pages in `Documents\KairosData\Memory` show the same; every line can be
  corrected, pinned, forgotten and undone. A new chat starts with a short "You".
- **Memory of earlier chats.** Every chat is kept and searchable by words and by meaning (Qwen3-Embedding), re-ranked
  (hs-rerank-1), all on this computer; matching earlier chats are added to each message, and the agent can search and open them
  (`memory_search`, `memory_read`). The chat search and `kairos recall` search what was said; Settings > Memory of earlier chats and
  `kairos memory setup` set it up, copying files already on the computer instead of downloading them. Archived chats are no longer
  deleted after seven days.
- **To-do list.** Give Kairos a list of jobs and it works through them alone, one at a time, each in its own chat. A job that needs
  a yes steps aside and the next one starts; every result gets a second, read-only check; a big goal can be split into jobs; a list
  can start at a set time and survives a restart. Tasks > To do, and `kairos todo`.
- **Model library.** Watch model folders on any drive and see every model in them, with its size, type and whether the engine runs
  it. Rename, move (checked copy) and delete (to the Recycle Bin when it fits, after a typed yes). Search Hugging Face and download
  a version, with its size shown first. Models > Library, and `kairos library` and `kairos downloads`.
- **Set up a found model in one click.** The engine checks the files and plans the setup; when it would fetch anything, the sizes
  are shown and it waits for a yes. The **Set up** button, and `kairos library setup`.
- **Side panel** beside the chat (Ctrl+J): a browser you can use and watch the agent in, real terminals, Files, Changes, Activity,
  Tasks, Artifacts and Vault. Your project's apps from `.claude/launch.json` appear with a play button (`kairos apps`).
- **Undo points.** Before the agent may change files, Kairos keeps an undo point of the folder in a store of its own; take back a
  whole turn or single files. Changes tab, and `kairos changes`.
- **Activity feed and replay.** What the agent did, asked and was refused, and each run recorded step by step for replay.
  Activity tab, and `kairos activity`.
- **Secrets vault.** Keys and passwords the agent uses by name on the sites you allow, without ever seeing them; results are
  cleaned of every value. Sealed with a key Windows protects for your user. Vault tab, and `kairos vault`.
- **Talk with Kairos.** An offline voice: speech to text and voices run on your computer. It knows when it is spoken to (its name,
  an open conversation, words to someone else, its own echo) and can be interrupted. The Talk button, `kairos voice` and `kairos talk`.
  A one-time download of about 1.05 GB.
- **Online helpers with spending limits.** One switch: Off, This computer, or Online with one chosen model. Online requests stop by
  themselves without internet, and Kairos keeps limits in dollars per job and per day. Settings > General > Helpers, and `kairos helpers`.
- **Artifacts and a dashboard.** A library of pages, Markdown, SVG, CSV, JSON and text that the agent keeps across chats, with every
  version; a dashboard of cards the agent updates. Artifacts tab, and `kairos artifacts`.
- **Picture and video tools** with no AI model (ffmpeg, which you install): resize, crop, rotate, flip and convert pictures; trim,
  resize, change speed, mute and convert videos; stills; sound as MP3 or WAV. Every result is a new file. Buttons in the Files tab,
  and `kairos media`.
- **Stay signed in.** Kairos's browser keeps one profile, so sign-ins and "remember me" last across restarts. **Saved logins** in the
  vault: Kairos fills in the e-mail and password on that site's sign-in page by itself and ticks "remember me"; the model never sees
  the password (`kairos vault login`, and the agent's `browser_sign_in`). **Sign in yourself** opens the page in a normal browser window
  on the same profile, for Google and "verify you are human" checks, which refuse an automated browser.
- **Full screen** for the side panel's browser.
- **Conversations at once.** An optional limit (Settings > General, `kairos limit`): over it, a new conversation waits its turn and says
  so. No limit unless you set one.
- **A faster engine build for GTX 16 cards.** `scripts/build-fast-engine.ps1` builds Strata's engine with two of Strata's open pull
  requests and Kairos's own prompt kernels for cards without tensor cores (an int8 path for every dense layer, IQ4_XS included, and FP32
  prompt attention). On a 6 GB GTX 1660 Ti, reading a prompt went from 74-82 tokens a second to 567-579; writing stays at about 60
  ([patches/README.md](patches/README.md)).
- **An Effort menu, and Auto thinking.** The thinking button by the message box opens an Effort menu like Claude's: a line on what effort
  means, the model's levels with its own default marked Recommended and the slowest marked, the thinking limit, and an **Auto thinking**
  switch. With it on, a step that follows tool results which worked thinks at most about 1,000 tokens, and the first step of an answer
  and a step after a failure think fully; only the step's thinking budget changes, never the level, so the prompt is not read again.
  The default for new chats is in Settings > General; in the terminal `kairos --auto-think` and `/auto on|off`.
- **Reading and writing speed under every answer.** The line under an answer says Read N tok/s · Write N tok/s, the tokens and
  the time, with the details on hover (new prompt tokens and those from the conversation cache, the first word). `kairos` prints the same
  after an answer in the terminal. The numbers are the engine's own, the ones the Monitor shows.
- **A warning when the computer holds the graphics card back.** A laptop can hold its card far below its own power limit (30 of 80 W
  after a flat battery), and every model then runs 5 to 10 times slower. The Models page (This computer) says so and what to try, and
  `kairos power` shows the card's limit now against its own. The host now reads nvidia-smi's enforced limit, which a laptop reports
  where `power.limit` is N/A, so the Monitor shows a power limit on laptops too.
- **Documentation:** the [wiki](https://github.com/Bhairav-Dev/kairos/wiki) (published from `docs/wiki`), this changelog,
  `docs/VERSIONING.md`, and rules for every agent working in the repository (`AGENTS.md`) to keep them current.

### Changed

- Based on **Strata 0.2.33** (brought in from Strata on purpose, not by an automatic update).
- The app's own version is **0.3.0** (`kairos --version`, and the window after the next desktop build), on Kairos's own version line.
- Kairos keeps its download list, records and running engines in a folder of its own instead of the installed Strata's.
- A message that waits behind another chat's answer now says so, instead of "Reading your message…" for minutes.

### Fixed

- **A model install deleted engine builds.** Installing or starting a model fetched the newest engine from Strata's feed and then deleted
  every engine folder but the two newest, including engine builds kept on purpose. Kairos now uses the engine that is installed: a model
  install or start never fetches a newer one, and no engine folder is ever deleted. Engines change only with the explicit Update, and old
  folders stay until you remove them. `STRATA_ENGINE_AUTO_UPDATE=1` brings back Strata's fetch on install and start (folders are still kept).
- **Four times slower after a restart.** With much RAM free, the engine locked the 20 GB word table in RAM and then had no room for the
  model's experts (8 to 14 tokens a second instead of 31 to 49 on the test laptop, and almost no RAM left). On a Windows PC that cannot hold
  both, the table now stays on the drive.
- **Two chats at once.** A chat in the terminal and one in the window could act in each other's folder or browser. Each call to
  Kairos's own tools now goes to its own chat.
- `kairos status`, `kairos monitor` and `kairos logs` said the server could not be reached while a model was loaded in the window;
  they now follow the model the app loaded. The shortcut script takes another build's `kairos` command off the PATH.
- A download typed in the terminal is no longer refused.
- The line "Failed to fetch" goes away when Kairos answers again.
- `scripts/prepare-model.ps1` now prepares the draft layer of a GSQ-RCO model too (it was left off).
