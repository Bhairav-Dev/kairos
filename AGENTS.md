# Rules for every agent working in this repository

These apply to Claude, Codex, Qwen, DeepSeek or any other agent, and to helpers they start.

## Keep the documentation current

Documentation is part of the change, not a later chore. A change is not finished until its documentation is.

In the same commit (or the same pull request) as any change that a person or another agent would notice:

1. **`docs/TERMINAL.md`**: a new or changed `kairos` command or option.
2. **`docs/ROADMAP.md`**: what was built, fixed or decided, with the date, and what is still not done.
3. **`docs/wiki/`**: the wiki page that covers the feature (the GitHub wiki is published from this folder; see `docs/wiki/README.md`).
   A new feature gets a page or a section; a changed one has its page corrected.
4. **`CHANGELOG.md`**: a line under `## [Unreleased]`, in the right group (Added, Changed, Fixed, Removed, Security).
5. **`README.md`**: only when what Kairos is or how to start with it changes.
6. **`notices/`**: a new third-party component, model or download, with its licence.

Write what is true and was checked. If something is not verified, say so in the doc. Remove or correct a doc the moment it is wrong.

## Versions

Kairos has its own version line (Semantic Versioning), separate from the Strata version it is based on. See [docs/VERSIONING.md](docs/VERSIONING.md).
Releases are tagged `kairos-vX.Y.Z`. The `vX.Y.Z` tags in this repository are Strata's.

## Never in this public repository

Private names, personal paths (a user name in a path), keys, passwords, tokens, the names or details of the owner's other projects,
model weights, engine binaries, or the Logo folder. Examples use generic paths such as `C:\models` or `D:\Models`.

## Git

Pull requests are opened, never merged by an agent: the owner merges. Commit and push after each finished piece of work.
