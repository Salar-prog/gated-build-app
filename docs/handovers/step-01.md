# Step 01 — What this step changed

**Goal met:** walking skeleton of the gated-build CLI — entry point,
argument dispatch, `init` and `status`, state stored outside the project.

## Created

- `bin/gb.js` — ESM entry (`#!/usr/bin/env node`): dispatches
  `init`/`status`; no args → usage to stdout, exit 0; unknown command →
  usage to stderr, exit 1; refusal / missing-state → exit 1 with a
  message on stderr.
- `lib/gb.js` — all logic, plain functions with explicit arguments
  (no env reads, no console):
  - `digest10` / `stateDirFor` — state dir =
    `<home>/<project-name>-<sha256(abs path) first 10 hex>`;
  - `stateHomeFor` / `expandTilde` — `GATED_BUILD_HOME` (`~` expanded
    against `HOME`), default `<HOME>/.gated-build`;
  - `checkRefusal` — pure path check: state home inside the project,
    project inside the state home, or same folder → refuse before
    creating anything;
  - `detectInitState` — `in-progress` (state.json exists) →
    `existing` (`package.json`/`pyproject.toml` present) → `new`;
  - `runInit` — creates state dir + 6 subfolders (`briefs`, `reports`,
    `holdout`, `sealed`, `runs`, `quarantine`), writes
    `state.json` / `config.json` / `manifest.json` only when missing;
  - `readStatus` — returns `{ phase, step }` or `null`.
- `tests/unit/gb.logic.test.js` — 12 unit tests on the lib functions.
- `tests/integration/init-status.test.js` — 7 flow tests over real
  temp folders.
- `tests/e2e/cli.test.js` — 10 spawn-based tests of `bin/gb.js`
  (3 tagged `[SMOKE]`).
- `docs/WALKTHROUGH.md`, `docs/HANDOVER.md`, `docs/MANUAL_TESTING.md`,
  `docs/E2E_TESTING.md`, this file.

## Not touched

- `tests/baseline/step01.test.js` — read-only; two of its own typos
  keep 4 tests red (`absPath` free variable on line 21; strict Buffer
  comparison on line 92). Details and the exact two-line fix are in
  `docs/HANDOVER.md`. A scratch copy with the fixes applied passes
  8/8 against this implementation.
- No git commits.

## Interfaces now pinned (later steps must keep them)

- State dir layout and file shapes exactly as above (the tests depend
  on them).
- First stdout line of init: `detected: new|existing|in-progress`.
- `status` stdout: exactly `phase: X` and `step: N`, one per line.
- Exit codes: 0 success / usage-no-args; 1 unknown command, refusal,
  no build state.
