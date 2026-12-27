# Step 02 — What this step changed

**Goal met:** a single state store that every state-file read or write
flows through — atomic (never-torn) writes, quarantine-keep of
replaced versions, a deterministic vault sequence, and the resume
contract — plus `prompt: null` on the fresh `state.json`.

## Created

- `lib/state-store.js` — the state store. Named exports:
  - `saveState(stateDir, state, io?)` — atomically persist
    `state.json` (the store's general write, pinned to that name);
  - `loadState(stateDir)` — parse and return `state.json`;
  - `saveJsonFile(stateDir, name, data, io?)` — the same atomic +
    quarantine write for any state file (`config.json`,
    `manifest.json`, …);
  - `loadJsonFile(stateDir, name)` — parse and return that file.
  Guarantees, all deterministic:
  - pinned byte format for every state JSON file:
    `JSON.stringify(data, null, 2) + "\n"`;
  - atomic write: new bytes go to `<name>.tmp` in the state dir, then
    one `renameSync` over `<name>` — a crash leaves either the old or
    the new version, never a torn file; no `.tmp` remains after a
    success;
  - quarantine-keep: when the new bytes differ, the *old* bytes are
    copied (Buffer-faithful: read + write, no `copyFileSync`) into
    `quarantine/<vault>/<name>` **after** the rename, where
    `<vault>` is the lowest free zero-padded four-digit number
    (`0001`, `0002`, …) derived from the existing vault directory
    names — one global sequence per state dir, never from the clock;
  - an identical re-save is a complete no-op (no write, no vault);
    a file that did not exist yet quarantines nothing;
  - errors: missing file → `"<name> is missing"`; unparseable file
    (including an empty one) → a message containing `"<name> is not
    valid JSON"`;
  - the optional last argument `io` is an fs-like object
    (`writeFileSync, readFileSync, renameSync, existsSync,
    mkdirSync, readdirSync`), default `node:fs` — tests pass fakes
    whose `renameSync`/`writeFileSync` throw to simulate crashes.
- `tests/unit/state-store.test.js` — 13 store unit tests: pinned
  bytes, round-trip, no `.tmp` left, no vault for new files, no-op
  identical re-save (bytes *and* mtime), ascending vaults,
  lowest-free-vault reuse, `saveJsonFile`/`loadJsonFile`, the two
  error messages (incl. empty file), crash-at-rename, crash-at-tmp,
  and recovery (old version survives; the next successful save
  quarantines it into `0001` and clears `.tmp`).
- `tests/integration/state-store.test.js` — 4 store integration
  tests: `runInit` + store over real temp folders (empty quarantine
  after fresh and in-progress init; re-created deleted `config.json`
  quarantines nothing; changed state file keeps old bytes in
  `0001`; resume contract round-trip).
- `tests/e2e/state-store.test.js` — 4 spawn-based CLI tests: fresh
  init with the new state shape `[SMOKE]`, in-progress re-init, the
  resume contract after a hand-written state change `[SMOKE]`, and
  `status` on a corrupt state (exit 1, store's not-valid-JSON
  message).
- `docs/handovers/step-02.md` — this file.

## Changed

- `lib/gb.js`:
  - `runInit` now writes all three state files **through the store**
    (`saveState` / `saveJsonFile`), still only-when-missing, and the
    fresh `state.json` gains `prompt: null` (the field later build
    steps will fill). No other behavior changed;
  - new `readState(stateDir)` — loads `state.json` through the store;
  - `readStatus` now goes through `readState`: still returns
    `{ phase, step }` or `null` when state is missing, but a corrupt
    state.json propagates the store's "is not valid JSON" error
    instead of a raw `JSON.parse` `SyntaxError`;
  - module no longer reads or writes the state JSON files itself.
- `bin/gb.js`: the `status` branch catches the store's error and
  prints `state.json is not valid JSON` on stderr with exit 1 (the
  success-path output is unchanged: exactly `phase: X` / `step: N`).
- `tests/unit/gb.logic.test.js`: the fresh-state test now also pins
  `prompt: null` and the store's exact byte format (still 12 tests).
- `tests/integration/init-status.test.js`: the state-shape test now
  also checks `prompt: null` (still 7 tests).
- `docs/WALKTHROUGH.md`: step-2 content (new store section, updated
  init/state sections, test-file listing, determinism note).
- `docs/HANDOVER.md`: refreshed for the next session (step-2
  decisions, current counts, step-01 known-problem section marked
  historical).
- `docs/MANUAL_TESTING.md`: new "Step 2 — state store" section with
  `[NEW]` items (two tagged `[SMOKE]`); step-1 `[NEW]` marks retired
  to plain items, all `[SMOKE]` marks kept.
- `docs/E2E_TESTING.md`: added the step-2 file and its 4 tests to the
  coverage table.

## Not touched

- `tests/baseline/step01.test.js` and `tests/baseline/step02.test.js`
  — read-only. `step01` passes 8/8 (planner re-seal), `step02` passed
  8/8 against this implementation with no edits to the file.
- No git commits.

## Interfaces now pinned (later steps must keep them)

- Store API: `saveState(stateDir, state, io?)`, `loadState(stateDir)`,
  `saveJsonFile(stateDir, name, data, io?)`,
  `loadJsonFile(stateDir, name)`; `io` is always the last optional
  argument and defaults to `node:fs`.
- Byte format of every state JSON file:
  `JSON.stringify(x, null, 2) + "\n"`.
- Quarantine layout: `quarantine/` always exists in a state dir;
  vaults are the lowest-free zero-padded four-digit sequence, global
  per state dir; a replaced file lands in the vault only after a
  successful rename; nothing is ever deleted.
- `state.json` fields: `project`, `phase`, `step`, `history`,
  `prompt` (fresh init: `"prompt": null`).
- Errors: `"<name> is missing"` / a message containing `"<name> is
  not valid JSON"`.
- `status` stdout unchanged: exactly `phase: X` and `step: N`; exit 1
  with the store's message for a corrupt state.
- All step-1 interfaces from `docs/handovers/step-01.md` remain in
  force.
