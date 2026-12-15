# The Kairos desktop app

`app/` is the Kairos window: a Rust program built with [Tauri 2](https://tauri.app)
(the same shell Strata's desktop app uses). It shows a run live: every model turn, its
thinking, each tool call and result, and every time a safeguard steps in. A file pane
shows what the agent wrote, with previews for text, images and HTML pages.

- `app/src-tauri/src/agent.rs`: the agent loop, a Rust port of `kairos/agent.py` with the
  same safeguards (exact tool names, stall guard, workspace-only paths, JSONL log).
- `app/src-tauri/src/tools.rs`: `list_dir`, `read_file`, `write_file`. No delete.
- `app/src-tauri/src/client.rs`: the engine's `/v1/chat/completions` and `/health`.
- `app/src-tauri/src/main.rs`: the window and the commands the page calls.
- `app/ui/`: plain HTML, CSS and JavaScript. No Node build step.

The Python version in `kairos/` stays as the command-line tool.

## Build and run

Needs the Rust toolchain (`winget install Rustlang.Rustup`) and the VS 2022 Build Tools
from [BUILD.md](BUILD.md). WebView2 ships with Windows 11.

```powershell
cd app\src-tauri
cargo build
.\target\debug\kairos-desktop.exe
```

The first build takes a few minutes (2 min 14 s on the test laptop); later ones take seconds.

Start the engine server first (see [BUILD.md](BUILD.md)). The dot in the top right turns
green when the app can reach it. To try the window without loading a model:

```powershell
python tests\fake_engine.py
```

That serves one scripted run (it is not a model) that shows every kind of card.

Run logs go to `%LOCALAPPDATA%\dev.bhairav.kairos\logs\`. The app shows each run's log path.

## Tests

```powershell
cd app\src-tauri
cargo test --lib
```

16 tests, using a fake engine inside the test: the same cases as the Python tests plus
argument checks, `..` handling, drive-relative paths and Stop.

## Checked on 2026-12-14

| Check | Result |
|---|---|
| `cargo build` (debug), Rust 1.100.1 | Built, no warnings |
| `cargo test --lib` | 16/16 pass |
| Window opens, engine dot reads `/health` | Yes (fake engine) |
| Scripted run shows the model, tool, tool error, correction, file write and finish cards | Yes, seen on screen |
| Written file shows in the file pane, highlighted | Yes |
| HTML preview renders, and its own scripts run | Yes |
| A previewed page can reach the parent page or `localStorage` | No: blocked (SecurityError) |
| A previewed page can call Kairos commands (`list_workspace`, `engine_health`) | No: Tauri refused both ("Origin header is not…") |
| Task, workspace and settings kept after restart | Yes |

Not checked yet:

- A run through the app against the real Qwen model (the Python loop has been; see [AGENT.md](AGENT.md)).
- The "Thinking" card on screen: it was scrolled out of view. The run log shows the reasoning reached the window.
- A release build or an installer (`bundle.active` is off for now).

## Known limits

- **Stop** takes effect before the next model turn. A reply already being written finishes first.
- The workspace is typed in as a path; there is no folder picker yet.
- Previewed HTML runs its scripts in a sandboxed frame. Tauri still injects its bridge
  object into that frame, but the frame's calls are refused (checked above).
