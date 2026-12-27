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

- [SMOKE] No arguments: `node bin/gb.js`
  → prints a usage line naming both `init` and `status`, exit code 0
  (check with `echo $?`).
- Unknown command: `node bin/gb.js frob`
  → usage text appears on **stderr** (not stdout; try
  `node bin/gb.js frob 2>/dev/null` to see nothing), exit code 1.
- [SMOKE] In an **empty** temp folder: `node bin/gb.js init`
  → first stdout line is `detected: new`, exit 0. A state folder
  `<GATED_BUILD_HOME>/<folder>-<10-hex>` now exists with subfolders
  `briefs reports holdout sealed runs quarantine` and files
  `state.json config.json manifest.json`.
- `node bin/gb.js init` **again** in the same folder
  → first stdout line is `detected: in-progress`, and `state.json` is
  byte-identical to before (e.g. `sha256sum` before and after).
- In a temp folder containing a `package.json` (write one first):
  `node bin/gb.js init` → first stdout line is `detected: existing`.
  Same for a `pyproject.toml`.
- [SMOKE] After an init: `node bin/gb.js status`
  → exactly two stdout lines, `phase: brief` and `step: 0`, exit 0.
- `node bin/gb.js status` in a folder where init was never run
  → nonzero exit code, stderr contains `no build state`.
- Refusal: `GATED_BUILD_HOME=/tmp/my-proj/inside node bin/gb.js
  init` (state home inside the project)
  → nonzero exit, stderr contains `refused`, and `/tmp/my-proj/inside`
  was **not** created.
- Refusal, other direction: run init from a subfolder of a folder
  you pass as `GATED_BUILD_HOME`
  → nonzero exit, `refused` on stderr, nothing created.
- Default state home: `env -u GATED_BUILD_HOME HOME=/tmp/fakehome
  node bin/gb.js init`
  → state lands in `/tmp/fakehome/.gated-build/<folder>-<digest>`, not
  in your real home.
- Determinism: delete nothing; re-run `init` twice and diff the
  state directory contents — in-progress runs change nothing
  (`diff -r` of two snapshots after each run is empty apart from the
  initial creation).

## Step 2 — state store (atomic writes, quarantine, resume)

The state folder name is `<GATED_BUILD_HOME>/<folder>-<digest>`;
find it with `ls "$GATED_BUILD_HOME"` after an init (or `echo $SD`
from the init output).

- [SMOKE] [NEW] After a fresh init: `state.json` contains
  `"prompt": null` alongside `project` / `phase` / `step` / `history`
  (verify with
  `node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).prompt' <state folder>/state.json`
  → prints `null`), and the file ends with a newline (pinned byte
  format: `JSON.stringify(x, null, 2) + "\n"`). `quarantine/` exists
  and is empty; no `state.json.tmp` anywhere.
- [NEW] [SMOKE] Resume contract: hand-edit `state.json` in the state
  folder to the same byte format with `"phase": "gate"`,
  `"step": 3`, `"prompt": "release step 4"` (re-serialize it with the
  same `JSON.stringify(x, null, 2) + "\n"` shape), then
  `node bin/gb.js status` → stdout is exactly `phase: gate` /
  `step: 3`, exit 0.
- [NEW] Corrupt state: replace `state.json` with `{ torn` (no
  newline needed), then `node bin/gb.js status`
  → exit 1, stderr is the one line `state.json is not valid JSON` —
  **not** a stack-trace crash.
