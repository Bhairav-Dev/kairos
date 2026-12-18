# Kairos

Read and follow [AGENTS.md](AGENTS.md): the rules for every agent in this repository, including keeping the documentation current with every change.

- Where things are: `app/host` (the Node host, the window's React UI in `src`, the `kairos` terminal in `cli`), `app/desktop` (the Tauri shell),
  `terminal` (Strata Control, the engine manager, Python), `docs` (the docs; `docs/wiki` is published to the GitHub wiki).
- Tests: `node scripts/test.mjs` in `app/host`. One test fails on its own on Windows and is known
  (`new hosts create the default; custom folders and legacy weights remain in place`).
