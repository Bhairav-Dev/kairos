# How Kairos is put together

Kairos is Strata's desktop app, forked whole and then extended. It has four layers, each started by the one above it.

```text
 Kairos window (Tauri 2, Rust)            kairos command (terminal)
            │                                     │
            └──────────────┬──────────────────────┘
                           ▼
        Node host  (app/host/server)  ── interface (React, app/host/src)
            │   chats, approvals, side panel, vault, undo points,
            │   activity, artifacts, media, voice, to-do list, library
            ▼
        Agent harness  (DeepSeek Harness, MIT, pinned)
            │   the agent loop, its tools and plugins
            ▼
        Strata engine  (strata.exe on the graphics card)
                OpenAI-compatible API on this computer only
```

## The layers

- **The desktop shell** (`app/desktop`, Tauri 2). A native Windows window. It starts the host in the background with its own Node
  and shows the interface in WebView2. No browser is involved, and nothing listens outside the computer.
- **The Node host** (`app/host/server`). The heart of Kairos. It keeps the chats, runs the approval gate, takes undo points, records
  the activity feed, holds the vault, serves Kairos's own tools (browser, vault, artifacts, media) and runs the voice engine in a
  worker thread. The interface (`app/host/src`) is a React app the host serves to the window.
- **The agent harness.** A separate, pinned component (MIT) that runs the agent loop: it sends the conversation to the model, runs
  the tools the model asks for, and starts helpers. Kairos adds plugins to it, for example the approval gate and the tag that tells
  Kairos's tools which chat is calling.
- **The Strata engine.** Runs the model on the graphics card and answers on an OpenAI-compatible API on this computer. Strata Control
  (`terminal/`, Python) manages it; Kairos's `kairos` command includes its engine tools.

## The window and the terminal are equal

The `kairos` command talks to the same host as the window. Chats, tools, approvals and the model are shared, so a chat started in
the terminal appears in the window and the other way round. Every feature gets its `kairos` command in the same change as its
screen; the few things only the window can show (the panel's browser and terminals) say so in the terminal.

## One model, several chats

The local model answers one chat at a time. When two chats are busy, a message waits its turn and says so. Each call to Kairos's own
tools carries its chat, so two chats never act in each other's folder or browser.

## Older parts in the repository

`kairos/` (a small Python agent loop) and `app/src-tauri` with `app/ui` (the first Kairos window, in Rust) came before the fork.
They stay in the repository until the forked app does everything they did; the desktop app described here does not use them.
See [`docs/AGENT.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/AGENT.md) and
[`docs/APP.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/APP.md).

## Building the engine yourself

[`docs/BUILD.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/BUILD.md) records how the Strata engine is built from source
for a 6 GB GTX 1660 Ti, with the measured speeds. `scripts\build-fast-engine.ps1` builds it with two open Strata pull requests and
Kairos's own prompt kernels for cards without tensor cores; on the test laptop reading went from 74-82 to 567-579 tokens a second,
depending on length ([`patches/README.md`](https://github.com/Bhairav-Dev/kairos/blob/main/patches/README.md)).
