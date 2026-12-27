# Gated Build App — Manual Testing (cumulative checklist)

One checklist for the whole project. `[SMOKE]` = the few most essential
items (re-run these whenever anything changes). `[NEW]` = added in the
most recent step. Run everything from a project folder you can mess
with (e.g. a fresh temp dir), and point state at a scratch location:

```sh
export GATED_BUILD_HOME=/tmp/manual-gbh
node bin/gb.js ...
```

## Step 1 — CLI skeleton (init / status / detection)

- [SMOKE] [NEW] No arguments: `node bin/gb.js`
  → prints a usage line naming both `init` and `status`, exit code 0
  (check with `echo $?`).
- [NEW] Unknown command: `node bin/gb.js frob`
  → usage text appears on **stderr** (not stdout; try
  `node bin/gb.js frob 2>/dev/null` to see nothing), exit code 1.
- [SMOKE] [NEW] In an **empty** temp folder: `node bin/gb.js init`
  → first stdout line is `detected: new`, exit 0. A state folder
  `<GATED_BUILD_HOME>/<folder>-<10-hex>` now exists with subfolders
  `briefs reports holdout sealed runs quarantine` and files
  `state.json config.json manifest.json`.
- [NEW] `node bin/gb.js init` **again** in the same folder
  → first stdout line is `detected: in-progress`, and `state.json` is
  byte-identical to before (e.g. `sha256sum` before and after).
- [NEW] In a temp folder containing a `package.json` (write one first):
  `node bin/gb.js init` → first stdout line is `detected: existing`.
  Same for a `pyproject.toml`.
- [SMOKE] [NEW] After an init: `node bin/gb.js status`
  → exactly two stdout lines, `phase: brief` and `step: 0`, exit 0.
- [NEW] `node bin/gb.js status` in a folder where init was never run
  → nonzero exit code, stderr contains `no build state`.
- [NEW] Refusal: `GATED_BUILD_HOME=/tmp/my-proj/inside node bin/gb.js
  init` (state home inside the project)
  → nonzero exit, stderr contains `refused`, and `/tmp/my-proj/inside`
  was **not** created.
- [NEW] Refusal, other direction: run init from a subfolder of a folder
  you pass as `GATED_BUILD_HOME`
  → nonzero exit, `refused` on stderr, nothing created.
- [NEW] Default state home: `env -u GATED_BUILD_HOME HOME=/tmp/fakehome
  node bin/gb.js init`
  → state lands in `/tmp/fakehome/.gated-build/<folder>-<digest>`, not
  in your real home.
- [NEW] Determinism: delete nothing; re-run `init` twice and diff the
  state directory contents — in-progress runs change nothing
  (`diff -r` of two snapshots after each run is empty apart from the
  initial creation).
