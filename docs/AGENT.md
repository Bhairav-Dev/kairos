# The Kairos agent loop

`kairos/` is a small agent loop that talks to the engine server's OpenAI-compatible
endpoint (`/v1/chat/completions`). It uses only the Python standard library.

## Run it

Start the engine server first (see [BUILD.md](BUILD.md)), then from the repo root:

```powershell
python -m kairos "Read notes.txt and write a summary to summary.md" --workspace C:\path\to\a\folder
```

Options: `--endpoint` (default `http://127.0.0.1:8099`), `--max-steps` (25),
`--max-tokens` per reply (4096), `--timeout` per reply in seconds (900),
`--log` (default `logs/kairos-<time>.jsonl`; `logs/` is git-ignored).

The answer prints to stdout; a status line (`done`, `stalled`, `max_steps`,
`cut_off`, `engine_error`) prints to stderr. Exit code 0 only for `done`.

## Tools

| Tool | What it does |
|---|---|
| `list_dir` | Lists a folder inside the workspace |
| `read_file` | Reads a UTF-8 file (first 200 KB) |
| `write_file` | Creates or overwrites a UTF-8 file, making parent folders |

Every path must be relative and resolve inside the workspace (symlinks included).
There is no delete tool.

## What it fixes from the Strata logs

| Problem seen | What the loop does |
|---|---|
| Model called a tool name that was not declared | Reads `strata_rejected_tool_calls`, tells the model the exact valid names and the server's closest match, lets it retry. Three bad turns in a row stop the run as `stalled`. |
| Tool-call markup that did not parse | Reads `strata_unread_tool_markup` and tells the model the call did not run. |
| Model repeated the same call | The second identical call in a row gets a warning; the third stops the run as `stalled`. |
| Relative/absolute path mistakes | Absolute paths and paths that escape the workspace come back as errors the model can read. |
| Hard to see what went wrong | Every model turn, tool call, tool error, correction and stall goes to the JSONL log. |
| Long thinking resent each turn | `reasoning_content` is not sent back in the history. |

## Tests

```powershell
python -m unittest discover -s tests -v
```

The tests use a fake engine server that replays scripted replies, so no model is
needed. Not yet tested against the real model.
