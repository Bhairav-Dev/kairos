# Kairos

**A local AI agent for Windows that runs on consumer hardware.** Kairos runs an open-weight model on your own graphics card and
lets it do real work in a folder: read and change files, run commands, use a browser, keep pages and figures for you, and talk with
you by voice. Your chats stay on your computer; nothing is sent to an AI company unless you choose an online model.

Kairos is a fork of [Strata](https://github.com/Niko1221/Strata) (MIT). It is an early project: built from source, Windows only,
and changing fast.

## Features

- **Desktop app and terminal, equal:** the same agent, chats, tools and approvals in the window and in the `kairos` command.
- **Modes:** Chat only, Read only, Ask first (the usual) and Auto, so you choose how much it may do alone.
- **Undo points:** every change the agent makes to a folder can be taken back, whole turn or single file.
- **Activity feed and replay:** what it did, asked and was refused, step by step.
- **Secrets vault:** keys it uses by name on the sites you allow, without ever seeing them.
- **Voice:** talk with it offline; it knows when it is spoken to and can be interrupted.
- **To-do list:** jobs it works through alone, each result checked before it counts as done.
- **Model library:** your model folders on any drive, plus Hugging Face search and downloads.
- **Artifacts and a dashboard:** pages and tables it keeps for you across chats, with every version.
- **Picture and video tools:** resize, crop, convert, trim, GIFs and stills, with no AI model.
- **Side panel:** a browser, terminals, files, changes and your project's apps beside the chat.
- **Online helpers (optional):** parts of a job on an online model, within dollar limits per job and per day.

## Requirements

- Windows 11 and an NVIDIA graphics card. Tested on a laptop with a 6 GB GeForce GTX 1660 Ti and 64 GB of RAM, running
  Qwen4-35B-A3B.
- An installed Strata desktop app (the build copies its runtime parts; nothing in Strata is changed).
- To build: the Rust toolchain, Visual Studio 2022 Build Tools (C++), Node 24.12 or newer, and Git.

## Getting started

```powershell
git clone https://github.com/Bhairav-Dev/kairos.git
cd kairos
pwsh -File scripts\build-desktop.ps1 -Shortcut      # the app, shortcuts and the kairos command
pwsh -File scripts\adopt-strata-model.ps1 -WhatIf   # see how a model Strata already has would be handed over
pwsh -File scripts\adopt-strata-model.ps1           # hand it over (hard links: no extra space)
```

Then start Kairos from the Start menu, load the model on the **Models** page, and start a chat in a folder. Or, in a terminal,
`kairos` in any folder. The full walk-through: [Getting started](https://github.com/Bhairav-Dev/kairos/wiki/Getting-Started).

## Documentation

- **[The wiki](https://github.com/Bhairav-Dev/kairos/wiki):** getting started, how-to guides, reference and explanations.
- [docs/TERMINAL.md](docs/TERMINAL.md): every `kairos` command.
- [docs/DESKTOP.md](docs/DESKTOP.md): building the app, and where things live.
- [docs/BUILD.md](docs/BUILD.md): building the Strata engine from source, with measured speeds.
- [docs/ROADMAP.md](docs/ROADMAP.md): what was built when, and what is not done yet.
- [CHANGELOG.md](CHANGELOG.md): what changed.
- [AGENTS.md](AGENTS.md): rules for anyone, person or agent, changing this repository.

## Versions

Kairos has its own version line (Semantic Versioning), separate from Strata's. The first Kairos release is **0.3.0**, based on
**Strata 0.2.33**. Kairos releases are tagged `kairos-vX.Y.Z`; the plain `vX.Y.Z` tags here are Strata's.
See [docs/VERSIONING.md](docs/VERSIONING.md).

## Credits

Kairos is based on ideas and code from [Strata](https://github.com/Niko1221/Strata),
an MIT-licensed local AI desktop app by Niko1221 and its contributors. See
[NOTICE.md](NOTICE.md) for the license and attribution details. Third-party parts and models: [notices/](notices/).

## License

MIT. See [LICENSE](LICENSE).
