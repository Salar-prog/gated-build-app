# Gated Build App — Handover

Current state for the next session. Step 1 of the gated-build CLI is
done: entry point, dispatch, `init`, `status`, state outside the
project.

## What exists

- `bin/gb.js` — CLI entry (argv/env/console only; dispatches to lib).
- `lib/gb.js` — all logic as plain functions with explicit args
  (no process.env, no console inside).
- `tests/baseline/step01.test.js` — read-only acceptance tests (8).
- `tests/unit/gb.logic.test.js` (12), `tests/integration/init-status.test.js`
  (7), `tests/e2e/cli.test.js` (10) — my suites.
- `docs/` — WALKTHROUGH, this HANDOVER, `handovers/step-01.md`,
  MANUAL_TESTING, E2E_TESTING.

## How to run and test

Node v24 (no dependencies; `.js` files are ESM via Node's module-syntax
detection — there is deliberately no package.json).

```sh
node bin/gb.js            # usage, exit 0
node bin/gb.js init       # in a project folder
node bin/gb.js status
GATED_BUILD_HOME=/tmp/x node bin/gb.js init   # relocate state

node --test "tests/unit/*.test.js" "tests/integration/*.test.js" \
          "tests/e2e/*.test.js" "tests/baseline/*.test.js"
```

Test counts at handover: unit 12/12, integration 7/7, e2e 10/10 pass.
Baseline: 4/8 pass as-is — **known problem below**.

## 2026-12-27 (planner, after gate)

The two baseline defects below were **fixed by the planner and re-sealed**
(amend: "planner test fix (verified by examiner)"). `tests/baseline/`
now passes 8/8 against this implementation; the gate run reports ALL RUN
CHECKS PASSED. The "Known problem" section is now historical — do not
re-diagnose it.

## Known problem: two typos in the read-only baseline file

`tests/baseline/step01.test.js` has two defects of its own, verified
empirically, not implementation issues:

1. **Line 21** — `stateDirFor`'s body calls `digest10(absPath)`, but the
   function's parameter is `projectAbs`; `absPath` is a free variable
   that exists nowhere in the module. Every one of the 4 tests that call
   `stateDirFor` (init-new, init-existing, in-progress, default-home)
   crashes with `ReferenceError: absPath is not defined`. Nothing in the
   product code can define that identifier — ESM top-level bindings are
   module-scoped, and the test file is the entry module.
   **Fix: one word on line 21, `absPath` → `projectAbs`.**
2. **Line 92** — `assert.equal(readFileSync(stateFile), before)` compares
   two `Buffer` instances. Under `node:assert/strict`, `assert.equal` is
   `strictEqual`, which compares objects by identity; two reads of an
   *unchanged* file return two distinct Buffers, so this assertion can
   never pass on Node v24 even when the file is byte-identical.
   **Fix: read as text — line 88 and 92, `readFileSync(stateFile)` →
   `readFileSync(stateFile, "utf8")`.**

I did not edit the read-only file or work around it. Verification: a
scratch copy of the baseline with exactly those two fixes, run out-of-
tree against this implementation, passes **8/8** (reproduce: copy the
test to a temp dir with `bin/` and `lib/` reachable, apply the two
fixes, `node --test`). Please apply the two fixes (or record an
amendment) so the sealed suite is honest.

## Decisions and why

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

## Next step (not built yet)

The loop continues per the PRD: brief/plan/prepare stages, test
sealing, gate. Nothing in step 1 anticipated them, so don't let this
skeleton grow extra commands — the next step brief decides that.
