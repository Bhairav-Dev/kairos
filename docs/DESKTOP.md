# Kairos desktop: build it, run it, where things live

`Kairos.exe` is a native Windows app (Tauri). It starts its own local server in the background with its own Node, and shows
the interface in its own window. No browser is involved, and nothing listens outside this computer.

## Build

Needs the Rust toolchain, the Visual Studio Build Tools, Node 24.12 or newer, and an installed Strata desktop app.

```powershell
pwsh -File scripts\build-desktop.ps1 -Shortcut
```

It copies the runtime parts from the installed Strata (Node, the DeepSeek harness, Python; nothing in Strata is changed), puts
this repository's `terminal/` in as the engine tools, builds the interface and the window, and puts the app in `Documents\Kairos-App` with shortcuts on the desktop and in the Start menu
and the [`kairos` command](TERMINAL.md) (`scripts\add-shortcuts.ps1` adds just those).
`-OutDir` chooses another folder. The runtime parts are never committed.

## Use a model Strata already has

Kairos never looks in Strata's folders by itself. One script hands a model and its engine over, on purpose:

```powershell
pwsh -File scripts\adopt-strata-model.ps1 -WhatIf     # shows what it would do
pwsh -File scripts\adopt-strata-model.ps1
```

Big files become hard links, so 46 GB of model takes no extra space, and removing either app leaves the other's files
working. Strata's own files are only read. Run only one of the two apps with a model loaded at a time: both want the same
graphics card.

## Add another build of the model

```powershell
python scripts\fetch-model.py --help                    # downloads a build in several lanes and checks its SHA-256
pwsh -File scripts\prepare-model.ps1 -Model UD-Q6_K_XL   # about 5 minutes and 32.5 GB; does not load the model
```

`prepare-model.ps1` uses only files that are already in `KairosData\models`: its web access is closed. The build then shows in
Kairos > Models. `python tests\compare_models.py` runs the same six jobs on two builds and reports them side by side.

## Tests

`npm test` in `app/host` (about 12 minutes), `cargo test` in `app/desktop/src-tauri`. The files that start the server run one at a
time, each with a limit of 5 minutes. One test, "new hosts create the default", fails when the run is started by the Claude app: Windows does
not let that app's processes make a folder through a junction. It also fails there for upstream Strata.

## Where things live

| What | Folder |
|---|---|
| The app | `Documents\Kairos-App` |
| Models and the agent's default workspace | `Documents\KairosData` |
| Engine, settings, logs | `%LOCALAPPDATA%\Kairos` |
| Chats | `%USERPROFILE%\.kairos` |

An installed Strata uses other folders, another port (47831; Kairos uses 47841) and another app identity, so both can be
installed side by side. `app/host/server/kairos-env.mjs` sets this and `tests/kairos-env.test.mjs` checks it.

## Look

- Logo: `app/host/brand/kairos-logo.svg`. `python app/host/scripts/make-kairos-icons.py` makes every icon from it.
- Colours: `app/host/src/styles/kairos-theme.css`, loaded last. Obsidian, white lettering, gold.
- Name: `app/host/src/lib/brand.ts`.

## Updates

"Check for updates" does not contact Strata: its releases would replace Kairos. Strata's changes come in through
dev → staging → main ([FORK-PLAN.md](FORK-PLAN.md)).
