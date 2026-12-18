# Where data and models live

These are the default places on Windows. `Documents` is your own Documents folder.

| What | Folder |
|---|---|
| The app (`Kairos.exe`), and its `bin` folder with the `kairos` command | `Documents\Kairos-App` (choose another with `build-desktop.ps1 -OutDir`) |
| Models | `Documents\KairosData\Models` |
| The agent's default workspace | `Documents\KairosData\Workspace` |
| Engine, engine settings, logs, downloaded parts such as the voice (`components`) | `%LOCALAPPDATA%\Kairos` |
| Terminal tool settings | `%APPDATA%\Kairos\settings.json` |
| Chats | `%USERPROFILE%\.kairos` |
| Vault, undo points, activity feed and run records, artifacts | `%USERPROFILE%\.kairos\data` |
| Memory's index of every chat (words and meaning) | `%USERPROFILE%\.kairos\data\memory\index.sqlite` |
| What Kairos knows: the pages, and the list they are printed from | `Documents\KairosData\Memory`, and `%USERPROFILE%\.kairos\data\memory\facts.sqlite` |
| Memory's parts (embedding engine and model, re-ranker), about 934 MB | `%LOCALAPPDATA%\Kairos\components\memory` |
| The browser's kept sign-ins and cookies ([Stay signed in](Stay-Signed-In)) | `%USERPROFILE%\.kairos\data\browser\profile` |

Folders you add to the [model library](Manage-the-Model-Library) (for example `D:\Models`) are read where they are. Kairos only
changes them when you rename, move, delete or set up a model there.

## Side by side with Strata

An installed Strata uses other folders, another port and another app identity, so both can be installed at once. Kairos never reads
Strata's folders by itself; `scripts\adopt-strata-model.ps1` is the one deliberate hand-over (see [Getting started](Getting-Started)).
Load a model in only one of the two at a time: both want the same graphics card.

## What is never in the repository

Model weights, engine binaries, the runtime parts copied from Strata, your chats, logs and secrets. See
[Safety and privacy](Safety-and-Privacy) for what leaves your computer.
