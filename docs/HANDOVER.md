# Gated Build App — Handover

Current state for the next session. Step 2 of the gated-build CLI is
done: a single state store (`lib/state-store.js`) that every state-file
read or write flows through — atomic writes that can never corrupt
state, replaced versions kept in quarantine vaults, and the resume
contract (reopening the state restores the same phase, step and
prompt).

## What exists

- `bin/gb.js` — CLI entry (argv/env/console only; dispatches to lib).
- `lib/gb.js` — all logic as plain functions with explicit args
  (no process.env, no console inside). No longer touches the state
  JSON files itself: `runInit` writes through the store; `readStatus`
  reads through the store (new `readState` in between).
- `lib/state-store.js` — **the state store (new in step 2).** Named
  exports `saveState`, `loadState`, `saveJsonFile`, `loadJsonFile`;
  pinned byte format; tmp+rename atomicity; quarantine vaults;
  crash-simulatable via an optional last `io` argument.
- `tests/baseline/step01.test.js` + `step02.test.js` — read-only
  acceptance tests (8 + 8).
- `tests/unit/gb.logic.test.js` (12) + `state-store.test.js` (13),
  `tests/integration/init-status.test.js` (7) + `state-store.test.js`
  (4), `tests/e2e/cli.test.js` (10) + `state-store.test.js` (4) —
  my suites.
- `docs/` — WALKTHROUGH, this HANDOVER, `handovers/step-01.md`,
  `handovers/step-02.md`, MANUAL_TESTING, E2E_TESTING.

## How to run and test

Node v24 (no dependencies; `.js` files are ESM via Node's module-syntax
detection — there is deliberately no package.json).

```sh
node bin/gb.js            # usage, exit 0
node bin/gb.js init       # in a project folder
node bin/gb.js status
GATED_BUILD_HOME=/tmp/x node bin/gb.js init   # relocate state

node --test "tests/baseline/*.test.js" "tests/unit/*.test.js" \
          "tests/integration/*.test.js" "tests/e2e/*.test.js"
```

Test counts at handover: baseline 16/16, unit 25/25, integration 11/11,
e2e 14/14 — all green.

## 2026-12-27 (planner, after gate)

The two baseline defects below were **fixed by the planner and re-sealed**
(amend: "planner test fix (verified by examiner)"). `tests/baseline/`
now passes 8/8 against this implementation; the gate run reports ALL RUN
CHECKS PASSED. The "Known problem" section is now historical — do not
re-diagnose it.

## 2026-12-27 (step 2, executor)

Step 2 implemented and sealed: `lib/state-store.js` passes the
read-only `tests/baseline/step02.test.js` (8/8) on first seal — no
changes to that file were needed. The step-01 regression suite still
passes 8/8. Fresh `state.json` now carries `prompt: null` (the field
the build-loop steps will fill); all step-1 behavior and interfaces are
unchanged. Details in `docs/handovers/step-02.md`.

## Historical: two typos in the read-only step-01 baseline file

`tests/baseline/step01.test.js` had two defects of its own (a free
variable `absPath` on line 21, and a strict Buffer comparison on line
92), which the planner fixed and re-sealed (see the planner annotation
above). Kept here only so the next session knows the story; the file
now passes 8/8 as-is.

## Decisions and why

**Step 1 (kept)**

- **Logic in `lib/gb.js`, CLI in `bin/gb.js`.** The brief requires plain
  functions with explicit arguments so behavior is unit-testable; the
  entry file is the only place that reads env or prints.
- **`runInit` refuses before any filesystem write.** The refusal is a
  pure path comparison (`resolve` + `sep`-aware prefix check, so
  `/p/proj` does not match `/p/project`), which guarantees "creates
  nothing" even when the state home doesn't exist yet.
- **Files written only when missing** (not "when changed"): that is the
  documented contract, and it makes an in-progress init a no-op.
- **No realpath/symlink resolution** of the project path: the baseline
  computes its expected state dir from `resolve(cwd)` and the CLI must
  produce the identical string, so the CLI uses `process.cwd()` as-is.
- **Extra stdout line after `detected: …`** on init (`state: <dir>`):
  the brief pins only the *first* line; this makes the state location
  visible to the user at no interface cost.

**Step 2 (new)**

- **Vault numbers are a global sequence per state dir** (one number per
  replacement event, across all files), not per file: the store keeps
  `quarantine/0001/`, `0002/`, … where each vault may hold the
  replaced version of *any* state file. Lowest free number is derived
  from the existing vault directory names — deterministic, no clock.
- **Write order: read old bytes → no-op if identical → ensure
  `quarantine/` exists → write `<name>.tmp` → rename → copy old bytes
  into the next vault.** The quarantine copy happens *after* the
  rename so a crash mid-write can never lose the replaced version or
  corrupt the live file; an identical re-save stops before touching
  anything (no write, no vault, mtime untouched).
- **Quarantine copy is `readFileSync` + `writeFileSync` (Buffer), not
  `copyFileSync`:** the baseline crash test's fake `io` exposes only
  `writeFileSync, readFileSync, renameSync, existsSync, mkdirSync,
  readdirSync` — so the store may use exactly those six.
- **Error contract:** missing file → `"<name> is missing"`; unparseable
  (including empty) → a message containing `"<name> is not valid
  JSON"`. `readStatus` maps the missing-file error to `null` (the
  step-1 "no build state" path); the not-valid-JSON error propagates to
  `bin/gb.js`, which prints it on stderr and exits 1 (step 1 crashed
  with a raw `SyntaxError` here — now a clean one-line message).
- **`loadState`/`loadJsonFile` take no `io`** (reads use `node:fs`
  directly); only the writers take the optional last `io` argument,
  which is what the crash-simulation tests need.

## Next step (not built yet)

The loop continues per the PRD: brief/plan/prepare stages, test
sealing, gate. Step 2 deliberately added nothing beyond the store —
the `prompt` field on state.json is the hook the build loop will fill
and consume. Don't grow the CLI with commands the next brief does not
ask for.
