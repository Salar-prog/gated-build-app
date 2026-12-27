# Gated Build App — Walkthrough

What exists now, file by file, for someone reading the project for the first
time. This project is the "gated-build" engine: a Node CLI that will later
drive a step-by-step, test-gated build loop (see the PRD). Step 1 is the
walking skeleton: entry point, argument dispatch, and the `init` and
`status` commands.

## How it works, end to end

1. **You run the CLI** from inside a project folder:
   `node bin/gb.js init` (or `status`, or nothing at all).
2. **The entry point** (`bin/gb.js`) does nothing but wiring:
   - no arguments → prints a usage line for every command (`init`,
     `status`) to stdout, exits 0;
   - unknown command → prints the same usage to stderr, exits 1;
   - `init` / `status` → computes the state home, calls one function from
     `lib/gb.js`, prints the result, and returns an exit code.
3. **State home**: the `GATED_BUILD_HOME` environment variable (`~` is
   expanded against `$HOME`); when unset, `$HOME/.gated-build`.
4. **State directory**: `<state-home>/<project-folder-name>-<digest>`,
   where digest is the first 10 hex chars of the SHA-256 of the absolute
   path string of the project folder. This lives *outside* the project,
   and init refuses to run when the state home and the project would
   overlap in either direction.
5. **`init`** then classifies the situation — this is the first stdout
   line, always:
   - `detected: new` — no state, no manifest (`package.json` /
     `pyproject.toml`) in the project;
   - `detected: existing` — no state, but a manifest file exists;
   - `detected: in-progress` — the state folder already has a
     `state.json`.
   It creates the state directory with six subfolders (`briefs`,
   `reports`, `holdout`, `sealed`, `runs`, `quarantine`) and writes
   three files, *only when missing* (an in-progress init is a no-op on
   them):
   - `state.json` — `{"project": <abs path>, "phase": "brief", "step": 0,
     "history": []}`;
   - `config.json` — `{"settings": {"step_size": "smallest",
     "manual_scope": "full"}, "timeout_seconds": 600, "suites":
     {"baseline": "", "unit": "", "integration": "", "e2e": ""},
     "holdout": ""}`;
   - `manifest.json` — `{"files": {}, "dirs": []}`.
6. **`status`** reads `state.json` and prints exactly two lines:
   `phase: <phase>` and `step: <step>`. Without state it exits non-zero
   with a `no build state` message on stderr.
7. **Refusal** (state home inside the project, or project inside the
   state home): init exits 1, prints `refused: <reason>` to stderr, and
   creates nothing — the check is pure path logic, done before any
   filesystem write.

Everything is deterministic: no timestamps in written files, no network,
no randomness.

## Files

### `bin/gb.js` — the CLI entry
Shebang line, ESM. The only place that touches `process.argv`,
`process.env`, `process.cwd()` and `console`. Contains `USAGE` (the
text printed for no-args and unknown commands) and `main(argv)` which
returns the exit code: 0 for no-args usage, 0 for successful
`init`/`status`, 1 for unknown command, refusal, and missing build
state. Imports every behavior from `lib/gb.js`. Runs as
`node bin/gb.js [init|status]`.

### `lib/gb.js` — all the logic
Plain exported functions with explicit arguments: no `process.env`
reads, no `console` output, built-in modules only (`node:crypto`,
`node:fs`, `node:path`).

| Function | What it does |
|---|---|
| `digest10(absPath)` | First 10 hex chars of SHA-256 of the path string. |
| `stateDirFor(projectAbs, stateHome)` | `<stateHome>/<name>-<digest>` — the exact interface the tests pin. |
| `expandTilde(p, homeDir)` | `~` / `~/…` → absolute path. |
| `stateHomeFor(env, homeDir)` | `env.GATED_BUILD_HOME` (tilde-expanded) or `<homeDir>/.gated-build`. |
| `checkRefusal(projectAbs, stateHomeAbs)` | Pure path check; returns a reason string when the folders overlap (including "same folder"), `null` otherwise. |
| `detectInitState(projectAbs, stateDir)` | `in-progress` (state.json present) → `existing` (manifest present) → `new`. |
| `runInit({ projectDir, stateHome })` | Refusal check first, then create home + state dir + 6 subfolders, write the three files only when missing. Returns `{ ok, detection, stateDir }` or `{ ok: false, refusal }`. |
| `readStatus(stateDir)` | Parses `state.json`; returns `{ phase, step }` or `null`. |

The "write only when missing" rule is what makes an in-progress init
byte-identical: existing files are never rewritten.

### `tests/baseline/step01.test.js` — the acceptance tests (read-only)
Eight E2E-style tests that spawn `bin/gb.js` with `process.execPath` in
temp folders and assert exit codes, output lines, and filesystem
effects. **Known defect — see "Known problem" in `docs/HANDOVER.md`:**
line 21 references a free variable `absPath`, so four tests crash with
`ReferenceError` regardless of the implementation; line 92 compares two
`Buffer` instances, which `node:assert/strict` treats as unequal even
when the bytes are identical. Both are typos in the test file, not in
the product. With those two one-word fixes applied to a scratch copy
out-of-tree, all 8 pass against the current implementation.

### `tests/unit/gb.logic.test.js` — unit tests (12)
Direct calls into `lib/gb.js`: digest, state-dir naming, state-home
resolution and tilde expansion, refusal (including the `/p/project` vs
`/p/proj` prefix trap and relative inputs), detection priority, the
full init layout and file contents, in-progress no-op,
write-only-when-missing, and `readStatus`.

### `tests/integration/init-status.test.js` — integration tests (7)
Multi-function flows against real temp folders: `init → status`
round-trips (new and existing), repeated-init byte-identity, status
without init, refusal blocking every creation path, deterministic
state-dir names, detection priority.

### `tests/e2e/cli.test.js` — end-to-end tests (10)
Spawns the real CLI (`node bin/gb.js`) exactly as a user would: usage
output, unknown-command exit 1, the three detections, subfolders and
files on disk, byte-identical re-init, exact `status` lines,
`no build state` error, both refusal directions, and the
`$HOME/.gated-build` default. Three items are tagged `[SMOKE]`
(usage, init-in-empty-folder, status-after-init) — they are the same
aspects in `docs/MANUAL_TESTING.md`.

### `docs/`
- `WALKTHROUGH.md` — this file.
- `HANDOVER.md` — current state for the next session.
- `handovers/step-01.md` — what step 1 changed.
- `MANUAL_TESTING.md` — cumulative manual checklist.
- `E2E_TESTING.md` — how to run and extend the automated E2E tests.

### `Gated Build App — PRD.md`
The product requirements the engine will implement. Step 1 covers
requirement R1/R2 territory (detect new/existing/in-progress, keep
state outside the project, refuse overlap).

### `.gitignore`
Ignores `.env` (API keys stay out of the repo; see PRD "Safety and
privacy") and `node_modules/`.

## Running it

```sh
node bin/gb.js            # usage, exit 0
node bin/gb.js init       # from any project folder
node bin/gb.js status
```

State lands in `$GATED_BUILD_HOME` or `~/.gated-build`. Override with,
e.g., `GATED_BUILD_HOME=/tmp/my-gbh node bin/gb.js init`.
