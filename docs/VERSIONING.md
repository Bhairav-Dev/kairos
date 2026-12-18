# Versioning

## Kairos has its own version line

Kairos uses [Semantic Versioning](https://semver.org) (`MAJOR.MINOR.PATCH`) on a line of its own, separate from the Strata
version it is based on.

- **The first Kairos release is 0.3.0.** It holds everything built on top of Strata 0.2.33 (see [CHANGELOG.md](../CHANGELOG.md)).
- While Kairos is below 1.0, a new feature or a change in behaviour raises the minor number (0.3.0 → 0.4.0); a fix alone raises
  the patch number (0.3.0 → 0.3.1).
- Taking in a newer Strata is a change like any other, and the changelog says which Strata version came in.

## Tags

- Kairos releases are tagged **`kairos-vX.Y.Z`**, for example `kairos-v0.3.0`.
- The plain **`vX.Y.Z`** tags in this repository (`v0.2.30`, `v0.2.33`) are **Strata's**, brought in with its history. They are not
  Kairos releases.

## Each release names its Strata version

Every release's notes and its changelog entry say which Strata version it is based on. Kairos 0.3.0 is based on **Strata 0.2.33**.
Strata's changes come in deliberately, through `dev` → `staging` → `main` ([FORK-PLAN.md](FORK-PLAN.md)), never by an automatic update.

## The app's own version strings still read 0.2.33

These still say `0.2.33`, Strata's version:

- `app/host/package.json`
- `app/desktop/package.json`
- `app/desktop/src-tauri/Cargo.toml`

(`app/desktop/src-tauri/tauri.conf.json` sets no version of its own.)

They are **left as they are on purpose** until it is checked how the app's updater and the engine tools compare versions.
The shell reports the version in `Cargo.toml` to the host (`app/host/server/app-version.mjs`), Tauri uses it for the installer, file
names and its updater, and `kairos --version` prints the one in `app/host/package.json`. Changing them to 0.3.0 without checking
could make the app think it is newer or older than it is. Until that is checked, the window and `kairos --version` show 0.2.33; the
Kairos version is the one in the release tag and in [CHANGELOG.md](../CHANGELOG.md).

## Making a release

1. Move the `## [Unreleased]` entries of [CHANGELOG.md](../CHANGELOG.md) under a new `## [X.Y.Z] - YYYY-MM-DD` heading, with the
   Strata version it is based on.
2. Merge to `main` (the owner merges pull requests).
3. Create the release on GitHub with the tag `kairos-vX.Y.Z` on `main`, with the changelog entry as its notes.
