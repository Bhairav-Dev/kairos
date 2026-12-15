# Fork plan: Kairos on Strata's desktop app

Decided 2026-12-15: fork Strata's desktop app wholesale (option A in
[STRATA-COMPARISON.md](STRATA-COMPARISON.md)), because it is the quickest way to get every
Strata feature. Then make it feel exquisite and add Kairos's own extras.

## Where things are

- `app/host/`, `app/desktop/`: Strata's React interface, Node host and Tauri shell, copied
  unchanged from upstream commit `68d642d` (MIT; credited in NOTICE.md).
  Exception: the GT Walsheim Pro font files were left out until their licence is confirmed
  (Strata's docs say SIL OFL 1.1; the face is normally a paid Grilli Type font).
- `app/src-tauri/`, `app/ui/`: the first Kairos app (Rust). Kept until the fork does everything
  it does, then removed. Its safeguards move into the fork (step 4).

## Steps

1. **Isolate from the installed Strata.** The copied host looks for an existing Strata install
   and uses its Control helper. In the first preview run it called the installed Control's
   `repair-access` (it resets Strata's own data files to the current user; it finished in 1.9 s).
   Kairos must use its own data folder and its own engine, and never call the installed Strata
   unless the owner turns that on.
2. **Run it.** `npm ci`, `npm run build`, `npm run preview:ui` in `app/host`. The build works
   (7.6 s). The preview host did not start on 2026-12-15 while Windows' process queries were
   hanging (a stuck engine process holding GPU memory); retry after a restart.
3. **Rebrand.** Kairos name, icon and lockup; product name and identifier in
   `app/desktop/src-tauri/tauri.conf.json`. The interface names Strata ~2,800 times, mostly as
   translation keys in 10 languages, so the brand is applied in one place (the `tr()` function in
   `src/lib/i18n.ts`) instead of editing every string. Real Strata components (the Strata engine,
   Strata Control) keep their names; an About section credits Strata.
4. **Connect our engine and safeguards.** Point the host at the source-built engine
   (`docs/BUILD.md`). Port the Kairos safeguards into the harness as plugins: exact tool-name
   correction, stall guard, workspace lock, JSONL run log.
5. **The four Kairos extras** (chosen 2026-12-15):
   - **Verify step**: after a run, re-read the files and flag anything the reply claims that the
     files do not show.
   - **File checkpoints**: snapshot every file the agent writes; one click rewinds the folder to
     before any step.
   - **Safeguard feed**: a live panel of every correction, blocked path and stopped loop.
   - **Run replay**: scrub through any past run from its log, step by step.
6. **Make it exquisite.** Impeccable finish review against Strata's own look, then polish.
7. **More ideas from the owner** (to come).

Each step goes dev → staging → main as usual.
