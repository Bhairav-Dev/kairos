# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(A Tauri 2 desktop app on Windows; the interface is HTML/CSS/JS in WebView2, so its design language is web.)

## Users

Primary: the owner, who runs an off-grid clothing / print-on-demand business (Etsy, Printify, mockups,
bulk listings) and wants a capable local AI on one Windows laptop (Ryzen 7 4800H, 64 GB RAM,
GTX 1660 Ti 6 GB). They use the harness directly, often while other agents and apps compete for memory.

Secondary: people who download Kairos from the public repository. They get the same app; they are not
the design target.

## Product Purpose

Kairos is a local agent harness for open-weight models served by the Strata engine. It lets a model
on consumer hardware do real work in a folder: read and write files, answer questions, and make
things the user can look at. Success: the owner hands it a task and gets a correct, checkable result
without a cloud model, and can see exactly what the model did along the way.

Jobs it must do well (all confirmed):
- building code and small apps (Codex / Claude Code style);
- business file work: listings, CSVs, reports, product copy;
- images and mockups: looking at images now (the engine has vision), generating them later;
- general chat with the model.

## Positioning

Runs one tuned open-weight model (Qwen4-35B-A3B GSQ-RCO-IQ2_S) fully offline on a 6 GB GPU, through a
source-built Strata engine, with a harness that shows every step and guards against the specific
failures seen in Strata's logs (undeclared tool names, repeated calls, paths outside the workspace).

## Operating Context

- Windows 11 laptop; the engine needs ~10 GB RAM and most of the 6 GB GPU while loaded, so the owner
  plans model sessions around other work.
- The engine server runs at `http://127.0.0.1:8099` (OpenAI-compatible `/v1/chat/completions`, `/health`).
- The agent works inside one workspace folder per run; it can list, read and write, never delete.
- Every run writes a JSONL log.
- Development flow is dev → staging → main with branch protection; Strata upstream changes are
  taken in deliberately through that flow.

## Capabilities and Constraints

- Built: Rust agent loop (Tauri backend), Python CLI (`python -m kairos`), workspace tools
  (`list_dir`, `read_file`, `write_file`), live run timeline, file pane with text/image/HTML preview
  (HTML in a sandboxed frame that cannot reach Kairos commands).
- Tested on the real model: the Python loop (3/3 smoke tasks). The desktop app has not yet completed
  a run on the real model.
- Stop takes effect only between model turns.
- Open / undecided: image generation, email and local-drive connectors, fine-tuning, multi-model support.
- Model weights and engine binaries are never committed to the public repo.

## Brand Commitments

- Name: Kairos. Mark: a ring with one clock hand, ring in the interface's ink and hand in its emerald accent (`app/host/public/brand/`, drawn by `app/host/scripts/make-kairos-icons.py`). It replaces the first app's amber icon.
- Credits Strata (MIT, Niko1221 and contributors) as its base; see NOTICE.md.
- Binding direction from the owner (2026-12-14): the app should look and feel like the Strata desktop
  app, or similar to OpenAI Codex / Claude Code. Basics only, not every Claude feature.
- Binding (2026-12-15): Kairos is a dark-themed app. Dark is the default on first run whatever the system setting; light stays available in Settings.

## Evidence on Hand

- Real-model results: `docs/AGENT.md` (smoke test), `docs/BUILD.md` (engine speed, vision and 40K-token
  long-context tests).
- No users, testimonials, benchmarks against other tools, or download counts exist; do not invent them.

## Product Principles

1. Show the work: every model turn, tool call, error and correction is visible and logged.
2. Trust the file, not the report: results are checked against what was actually written.
3. Local first: nothing leaves the machine; the harness respects the laptop's memory limits.
4. Safe by default: one workspace, no delete, no reach outside the folder.
5. Basics done well before breadth.
