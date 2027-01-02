# Versions, and how Kairos relates to Strata

## Kairos is a fork of Strata

[Strata](https://github.com/Niko1221/Strata) is an MIT-licensed local AI desktop app and engine by Niko1221 and its contributors.
Kairos took Strata's desktop app whole (its interface, Node host and Tauri shell) because that was the quickest way to get every
Strata feature, and builds its own features on top: the side panel, undo points, the activity feed, the vault, online helpers with
limits, artifacts, the to-do list, the model library and the voice.

Kairos is independent: it is not affiliated with, endorsed by, or a product of Niko1221 or the Strata project.

## Strata's changes come in on purpose

Kairos does not follow Strata automatically. Strata's new versions are brought in deliberately, through the repository's
`dev` → `staging` → `main` branches, and tested there. That is why:

- Kairos's "Check for updates" never contacts Strata: Strata's releases would replace Kairos.
- `kairos update` and `kairos install` from Strata's terminal tools are left out: they download Strata's engine releases.

Today Kairos is based on **Strata 0.2.33**.

## Kairos has its own version numbers

Kairos uses [Semantic Versioning](https://semver.org) on a line of its own, separate from Strata's:

- The first Kairos release is **0.3.0**.
- Kairos releases are tagged `kairos-vX.Y.Z`. The plain `vX.Y.Z` tags in the repository are Strata's.
- Each release names the Strata version it is based on.

`kairos --version` and, after the next desktop build, the window show the Kairos version (0.3.0). The rules are in
[`docs/VERSIONING.md`](https://github.com/Bhairav-Dev/kairos/blob/main/docs/VERSIONING.md).
What changed in each version: [`CHANGELOG.md`](https://github.com/Bhairav-Dev/kairos/blob/main/CHANGELOG.md).
