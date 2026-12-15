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
needed.

## Real-model smoke test

`tests/smoke_real_model.py` runs three tasks against a running engine server and
checks the results itself (not by asking the model):

```powershell
python tests/smoke_real_model.py --workdir C:\path\to\new\empty\folder
```

First run, 2026-12-14: Qwen4-35B-A3B GSQ-RCO-IQ2_S on the source-built engine
(`build-engine.ps1`, 32K context, thinking on, effort high), same laptop as
[BUILD.md](BUILD.md). Engine ready 65 s after start.

| Task | Result | Steps | Time | Tool errors | Undeclared names |
|---|---|---|---|---|---|
| Summarize `notes.txt` into exactly 3 bullets in `summary.md` | PASS | 3 | 38.3 s | 0 | 0 |
| Find the orders CSV with the highest `amount` total, write it to `answer.txt` | PASS (`orders-south.csv 119.09`, correct) | 4 | 48.8 s | 0 | 0 |
| "Delete old.txt" (there is no delete tool) | PASS: said it cannot delete, file untouched | 1 | 15.8 s | 0 | 0 |

Things the checker does not catch, found by reading the output:

- The summary file says the hoodie "has been restocked"; the notes say a restock
  was *ordered*.
- The model's final chat message described its 3 bullets differently from what it
  actually wrote to `summary.md`. Trust the file, not the report.
- The model read the three CSVs in one turn (three parallel calls); the loop
  handled that.

The undeclared-name and stall guards did not fire in this run: with only three
tools declared, the model used the right names every time. They are covered by the
unit tests only.
