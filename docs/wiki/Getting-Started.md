# Getting started

In this tutorial you build the Kairos desktop app, give it a model, have a first chat in a folder, and then do the same from a
terminal with the `kairos` command. It takes about an hour, most of it waiting for builds.

There is no installer yet: Kairos is built from source.

## What you need

- **Windows 11** and an **NVIDIA graphics card**. Kairos was built and tested on a laptop with a 6 GB GeForce GTX 1660 Ti and
  64 GB of RAM. The everyday model needs about 10 GB of RAM and most of the 6 GB card while it is loaded.
- **An installed Strata desktop app.** The build copies three runtime parts from it (Node, the agent harness, Strata Control).
  Nothing in Strata is changed.
- **Build tools:** the Rust toolchain (`winget install Rustlang.Rustup`), Visual Studio 2022 Build Tools with the C++ workload,
  Node 24.12 or newer, and Git.

## 1. Build the app

Open PowerShell and get the source:

```powershell
git clone https://github.com/Bhairav-Dev/kairos.git
cd kairos
```

Build the app and add its shortcuts:

```powershell
pwsh -File scripts\build-desktop.ps1 -Shortcut
```

When it finishes you have:

- the app in `Documents\Kairos-App` (use `-OutDir` to choose another folder);
- Kairos on the desktop and in the Start menu;
- the `kairos` command on your PATH (open a new terminal to pick it up).

## 2. Give Kairos a model

Kairos keeps its own models and never reads Strata's folders by itself. If Strata already has a model, hand it over once.
First see what would happen:

```powershell
pwsh -File scripts\adopt-strata-model.ps1 -WhatIf
```

Then run it for real:

```powershell
pwsh -File scripts\adopt-strata-model.ps1
```

It gives Kairos the model and the engine that runs it. Big files become hard links, so a 46 GB model takes no extra space, and
removing either app leaves the other's files working. Run only one of the two apps with a model loaded at a time: both want the
same graphics card.

No Strata model to hand over? See [Manage the model library](Manage-the-Model-Library) to find one in your folders or on Hugging Face.

## 3. Load the model and have a first chat

1. Start **Kairos** from the Start menu. The window is dark by default.
2. Open **Models** and load the model.
3. Start a new chat and choose a folder for it to work in. A chat only works in its folder.
4. Check the mode beside the message box. Leave it on **Ask first**: Kairos asks before it runs a command or changes a file.
5. Ask for something small and checkable, for example: *"List the files in this folder and write a one-line summary of each to summary.md."*
6. When it asks to write `summary.md`, say yes. Open the file and check it.

> The first answer of a new chat is slow, because the model first reads Kairos's instructions. On the test laptop that took 50 to
> 80 seconds; later answers in the same chat took 2 to 4 seconds.

Press **Ctrl+J** to open the [side panel](Use-the-Side-Panel). The **Changes** tab shows what the chat changed, and you can
[take it back](Take-Back-a-Change).

## 4. Use the same agent from a terminal

`kairos` is the same agent as the window: same chats, same tools, same approvals, same model. If the app is closed, the command opens it.

Open a new terminal in a folder and talk:

```powershell
cd C:\work\my-project
kairos
```

Type `/help` for the commands. **Ctrl+C** stops an answer; press it twice to quit.

Give it one task and get the answer on stdout:

```powershell
kairos "how many lines does README.md have?"
```

A one-task run has nobody to ask, so it never changes anything unless you allow it with `--mode auto`.

See your chats, and go on with the last one:

```powershell
kairos chats
kairos -c
```

## Where next

- Talk to it instead of typing: [Talk with Kairos by voice](Talk-with-Kairos-by-Voice).
- Give it a list of jobs to work through alone: [Run a to-do list](Run-a-To-Do-List).
- Learn what it may and may not do: [Safety and privacy](Safety-and-Privacy).
- Every command: [The `kairos` command](Terminal-Commands).
