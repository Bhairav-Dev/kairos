"""Per-user state locations, one rule for the terminal and the host.

POSIX keeps $XDG_STATE_HOME (default ~/.local/state) under ``strata/``. Windows has no such place: state goes to
``%LOCALAPPDATA%\\Strata``. The Node host (app/host/server/platform-paths.mjs) resolves the same folders.
"""

from __future__ import annotations

import os
from pathlib import Path


def state_base(environ=None, *, windows: bool | None = None, home: Path | None = None) -> Path:
    """The folder that holds Strata's per-user state: runtime/, tuning/, time-skip/. Kairos names its own with STRATA_STATE_DIR, so its downloads, records and
    running engines are not mixed with those of a Strata installed beside it."""
    environ = os.environ if environ is None else environ
    own = environ.get("STRATA_STATE_DIR")
    if own and Path(own).is_absolute():
        return Path(own)
    windows = os.name == "nt" if windows is None else windows
    home = Path.home() if home is None else home
    if windows:
        local = environ.get("LOCALAPPDATA") or str(home / "AppData" / "Local")
        return Path(local) / "Strata"
    return Path(environ.get("XDG_STATE_HOME") or str(home / ".local" / "state")) / "strata"
