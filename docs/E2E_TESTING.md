# Gated Build App — E2E testing

The automated end-to-end tests live in `tests/e2e/` and drive the real
CLI exactly as a user would: each test spawns `node bin/gb.js ...`
(`spawnSync` with `process.execPath`, so it always runs under the same
Node the tests run under), in a throwaway project folder, with
`GATED_BUILD_HOME` (or `HOME`) pointed at a scratch directory.

## Run them

```sh
node --test "tests/e2e/*.test.js"
```

or all four suites at once:

```sh
node --test "tests/baseline/*.test.js" "tests/unit/*.test.js" \
           "tests/integration/*.test.js" "tests/e2e/*.test.js"
```

No dependencies, no setup; each test cleans its temp folder in a
`finally` block. Two files, 14 tests total, all passing at step 2:

`tests/e2e/cli.test.js` (step 1, 10 tests):

| Test | Covers |
|---|---|
| `[SMOKE]` no arguments | usage on stdout, exit 0, both commands listed |
| unknown command | usage on **stderr**, exit 1, empty stdout |
| `[SMOKE]` init in empty folder | `detected: new` first line, all 6 subfolders, all 3 files, `state.json` shape |
| init with manifest | `detected: existing` (`package.json`) |
| second init | `detected: in-progress`, all 3 files byte-identical |
| `[SMOKE]` status after init | stdout is exactly `phase: brief` / `step: 0`, exit 0 |
| status without state | nonzero exit, `no build state` on stderr |
| refusal: home inside project | nonzero exit, `refused`, nothing created |
| refusal: project inside home | same, other direction |
| default state home | `GATED_BUILD_HOME` unset → state under `$HOME/.gated-build` |

`tests/e2e/state-store.test.js` (step 2, 4 tests):

| Test | Covers |
|---|---|
| `[SMOKE]` fresh init with store | `state.json` has `prompt: null`, pinned byte format (`JSON.stringify(x, null, 2) + "\n"`), `quarantine/` exists and is empty, no `.tmp` |
| in-progress re-init | `detected: in-progress`, still zero vaults (write-only-when-missing kept) |
| `[SMOKE]` resume contract | hand-write a changed `state.json` in the store's byte format, then `status` prints the same `phase` / `step` |
| corrupt state | `state.json` replaced with torn JSON → `status` exits 1 with `state.json is not valid JSON` on stderr (no stack-trace crash) |

The step-2 file writes `state.json` by hand with the store's pinned
byte format — it still obeys the suite's rules: no `lib/gb.js` import,
only argv/env/filesystem. `[SMOKE]`-tagged tests mirror the
`[SMOKE]` items in `docs/MANUAL_TESTING.md` — the minimal set to
re-run after any change.

## How to add one

1. Add a `test("<scenario name>", ...)` to a file in `tests/e2e/`
   (or a new file matching `*.test.js` — the run command picks it up
   via the glob).
2. Use the file's helpers: `scratch()` for a temp project + state-home
   pair, `run(args, { cwd, env })` to spawn the CLI (it merges your
   `env` over the test process's env, and `undefined` values delete a
   variable — that is how `HOME`/`GATED_BUILD_HOME` are pointed at
   scratch space).
3. Assert exit code, then exact stdout lines where the interface
   pins them (`detected: …` first line; `phase:`/`step:` lines), and
   check filesystem effects directly (`existsSync`, `readFileSync`).
4. Clean up in `finally` (`rmSync(s.dir, { recursive: true,
   force: true })`).
5. Tag a new test `[SMOKE]` only if it would be one of the few items a
   human should check by hand; otherwise leave it untagged and add it
   to `docs/MANUAL_TESTING.md` under the current step if it is
   meaningful by hand.

Rules that keep this suite honest:

- No special-casing: tests exercise the CLI through argv, env and the
  filesystem only — never import `lib/gb.js` here (that is the unit
  suite's job).
- Deterministic: no sleeps, no network, fixed temp layouts.
- A test that pins an interface must quote the exact expected text
  (the interface list in each step brief is the source of truth).
