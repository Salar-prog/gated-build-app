# Gated Build App — Walkthrough

What exists now, file by file, for someone reading the project for the first
time. This project is the "gated-build" engine: a Node CLI that will later
drive a step-by-step, test-gated build loop (see the PRD). Step 1 was the
walking skeleton (entry point, argument dispatch, `init` and `status`).
Step 2 added the single state-store module every state change must flow
through: atomic writes that can never corrupt state, replaced versions
kept in quarantine vaults, and the resume contract (reopening the state
restores the same phase, step and prompt).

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
   them). Every one of those writes goes through the state store
   (`lib/state-store.js`), which is the only place in the codebase that
   reads or writes the state JSON files:
   - `state.json` — `{"project": <abs path>, "phase": "brief", "step": 0,
     "history": [], "prompt": null}`;
   - `config.json` — `{"settings": {"step_size": "smallest",
     "manual_scope": "full"}, "timeout_seconds": 600, "suites":
     {"baseline": "", "unit": "", "integration": "", "e2e": ""},
     "holdout": ""}`;
   - `manifest.json` — `{"files": {}, "dirs": []}`.
6. **The state store** (`lib/state-store.js`) is the one module every
   state-file read or write flows through:
   - the byte format of every state JSON file is pinned:
     `JSON.stringify(x, null, 2) + "\n"`;
   - writes are atomic: the new bytes go to `<name>.tmp` in the state
     dir, then a single rename over `<name>` — a crash mid-write can
     leave only the old or the new version, never a torn file; after any
     successful save no `.tmp` remains;
   - a *changed* save quarantines the replaced bytes, after the rename
     completes, into `quarantine/<vault>/<name>` where the vault is the
     lowest free zero-padded four-digit sequence (`0001`, `0002`, ...)
     derived from the existing vault directory names — replaced files
     are kept, never deleted;
   - an identical re-save is a complete no-op (no write, no vault), and
     a file that did not exist yet quarantines nothing;
   - errors: a missing file throws `"<name> is missing"`; an
     unparseable file (including an empty one) throws a message
     containing `"<name> is not valid JSON"`;
   - every function takes an optional last `io` argument (an fs-like
     object, default `node:fs`) so tests can simulate a crash by passing
     an `io` whose `renameSync` (or `writeFileSync`) throws.
   Reopening a state dir therefore restores the same phase, step and
   prompt — that is the resume contract this step adds.
7. **`status`** reads `state.json` through the store and prints exactly
   two lines: `phase: <phase>` and `step: <step>`. Without state it
   exits non-zero with a `no build state` message on stderr; a corrupt
   state.json exits 1 with the store's `is not valid JSON` message on
   stderr.
8. **Refusal** (state home inside the project, or project inside the
   state home): init exits 1, prints `refused: <reason>` to stderr, and
   creates nothing — the check is pure path logic, done before any
   filesystem write.

Everything is deterministic: no timestamps in written files, no network,
no randomness. The vault sequence numbers are derived from the existing
vault directory names, not from the clock.

## Files

### `bin/gb.js` — the CLI entry
Shebang line, ESM. The only place that touches `process.argv`,
`process.env`, `process.cwd()` and `console`. Contains `USAGE` (the
text printed for no-args and unknown commands) and `main(argv)` which
returns the exit code: 0 for no-args usage, 0 for successful
`init`/`status`, 1 for unknown command, refusal, and missing build
state. Imports every behavior from `lib/gb.js`. Runs as
`node bin/gb.js [init|status]`.

Since step 2, the `status` branch also catches the store's "is not
valid JSON" error and turns it into exit 1 with that message on stderr
(corrupt state is no longer a stack-trace crash).

### `lib/gb.js` — the CLI logic
Plain exported functions with explicit arguments: no `process.env`
reads, no `console` output, built-in modules only (`node:crypto`,
`node:fs`, `node:path`) plus the state store. Since step 2 this module
no longer touches the state JSON files itself — every state-file read
and write goes through `lib/state-store.js`.

| Function | What it does |
|---|---|
| `digest10(absPath)` | First 10 hex chars of SHA-256 of the path string. |
| `stateDirFor(projectAbs, stateHome)` | `<stateHome>/<name>-<digest>` — the exact interface the tests pin. |
| `expandTilde(p, homeDir)` | `~` / `~/…` → absolute path. |
| `stateHomeFor(env, homeDir)` | `env.GATED_BUILD_HOME` (tilde-expanded) or `<homeDir>/.gated-build`. |
| `checkRefusal(projectAbs, stateHomeAbs)` | Pure path check; returns a reason string when the folders overlap (including "same folder"), `null` otherwise. |
| `detectInitState(projectAbs, stateDir)` | `in-progress` (state.json present) → `existing` (manifest present) → `new`. |
| `runInit({ projectDir, stateHome })` | Refusal check first, then create home + state dir + 6 subfolders, and write the three files only when missing — now through the store (`saveState` / `saveJsonFile`). The fresh state.json gains `prompt: null`. Returns `{ ok, detection, stateDir }` or `{ ok: false, refusal }`. |
| `readState(stateDir)` | Load `state.json` through the store; throws the store's missing/not-valid-JSON errors. |
| `readStatus(stateDir)` | `readState` mapped to `{ phase, step }`; `null` when state.json is missing, corrupt state propagates the store's error. |

The "write only when missing" rule is what makes an in-progress init
byte-identical: existing files are never rewritten (the store's
identical-save no-op makes that total even outside init).

### `lib/state-store.js` — the state store (new in step 2)
ESM, named exports, built-in modules only (`node:fs`, `node:path`).
The single module every state-file read or write flows through;
`init`/`status` in `lib/gb.js` are its only current callers.

| Function | What it does |
|---|---|
| `saveState(stateDir, state, io?)` | Atomically persist `state.json` (the store's general write, pinned to that name). |
| `loadState(stateDir)` | Parse and return `state.json`. |
| `saveJsonFile(stateDir, name, data, io?)` | Same atomic + quarantine write for any state file (`config.json`, `manifest.json`, ...). |
| `loadJsonFile(stateDir, name)` | Parse and return that file. |

Write order: read the old bytes → if identical, stop (true no-op) →
ensure `quarantine/` exists → write `<name>.tmp` → rename over
`<name>` → copy the old bytes into `quarantine/<vault>/<name>` (only
if the file existed before). Errors: `"<name> is missing"` / a message
containing `"<name> is not valid JSON"`. The optional last argument
`io` is an fs-like object (`writeFileSync`, `readFileSync`,
`renameSync`, `existsSync`, `mkdirSync`, `readdirSync`), default
`node:fs`; tests pass fakes to simulate crashes (see the step-02
handover note for the crash points that are covered).

### `tests/baseline/step01.test.js` + `tests/baseline/step02.test.js` — the acceptance tests (read-only)
E2E-style tests that spawn `bin/gb.js` with `process.execPath` in temp
folders and assert exit codes, output lines, and filesystem effects.
Step 1's eight tests are the regression suite; step 2 adds eight more
(`tests/baseline/step02.test.js`): the pinned byte format, round-trips,
no `.tmp` left, missing/invalid-JSON errors, quarantine vaults in
ascending order, the identical re-save no-op, the crash simulation and
recovery through a fake `io`, and the CLI-level resume contract
(`status` after a hand-written state change). Both files pass:
the two defects step 1's file had of its own were fixed by the planner
and re-sealed (see the dated planner annotation in `docs/HANDOVER.md`).

### `tests/unit/gb.logic.test.js` — unit tests (12)
Direct calls into `lib/gb.js`: digest, state-dir naming, state-home
resolution and tilde expansion, refusal (including the `/p/project` vs
`/p/proj` prefix trap and relative inputs), detection priority, the
full init layout and file contents (the fresh state.json now pins
`prompt: null` and the store's byte format), in-progress no-op,
write-only-when-missing, and `readStatus`.

### `tests/unit/state-store.test.js` — store unit tests (13, new in step 2)
Direct calls into `lib/state-store.js`: the pinned byte format,
round-trips, no `.tmp`-left guarantee, no vault for new files, the
identical re-save no-op (bytes *and* mtime untouched), ascending vault
numbers, lowest-free-vault reuse, `saveJsonFile`/`loadJsonFile`, the
`is missing` / `is not valid JSON` errors (including an empty file),
and crash simulation through a fake `io` (crash at the rename, crash at
the tmp write, and recovery: the old version survives and the next
successful save quarantines it into vault `0001`).

### `tests/integration/init-status.test.js` — integration tests (7)
Multi-function flows against real temp folders: `init → status`
round-trips (new and existing, the fresh state now pins `prompt: null`),
repeated-init byte-identity, status without init, refusal blocking
every creation path, deterministic state-dir names, detection priority.

### `tests/integration/state-store.test.js` — store integration tests (4, new in step 2)
`runInit` and the store composed over real temp folders: an empty
quarantine after a fresh init and after an in-progress re-init,
re-creating a deleted `config.json` quarantines nothing, changing a
state file through the store keeps the old bytes in vault `0001`, and
the resume contract (save a changed state, reload it, same
phase/step/prompt).

### `tests/e2e/cli.test.js` — end-to-end tests (10)
Spawns the real CLI (`node bin/gb.js`) exactly as a user would: usage
output, unknown-command exit 1, the three detections, subfolders and
files on disk, byte-identical re-init, exact `status` lines,
`no build state` error, both refusal directions, and the
`$HOME/.gated-build` default. Three items are tagged `[SMOKE]`
(usage, init-in-empty-folder, status-after-init) — they are the same
aspects in `docs/MANUAL_TESTING.md`.

### `tests/e2e/state-store.test.js` — step-2 end-to-end tests (4, new)
Spawns the CLI against store-shaped state: a fresh init leaves
`prompt: null`, the pinned byte format, and an empty quarantine
`[SMOKE]`; an in-progress re-init quarantines nothing; after writing a
changed state.json by hand, `status` reports the same phase/step —
the resume contract `[SMOKE]`; a corrupt state.json makes `status`
exit 1 with the store's not-valid-JSON message.

### `docs/`
- `WALKTHROUGH.md` — this file.
- `HANDOVER.md` — current state for the next session.
- `handovers/step-01.md`, `handovers/step-02.md` — what each step changed.
- `MANUAL_TESTING.md` — cumulative manual checklist.
- `E2E_TESTING.md` — how to run and extend the automated E2E tests.

### `Gated Build App — PRD.md`
The product requirements the engine will implement. Step 1 covers
requirement R1/R2 territory (detect new/existing/in-progress, keep
state outside the project, refuse overlap); step 2 establishes the
state-store guarantees the later build-loop steps will build on
(atomic, resumable state).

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
