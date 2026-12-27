# Writing the tests

Two sets, both written before the code exists.

| | Baseline | Holdout |
|---|---|---|
| Where | `tests/baseline/` in the project | `holdout/` in the state folder |
| Builder sees it | Yes, read-only | No |
| Purpose | The contract for the step | Catches code that only fits the visible tests |

The builder also writes its own unit, integration and end-to-end tests. Those are useful, but they are its own work checking itself, so they never replace these two.

## Baseline tests

- Test behavior through the interfaces the brief names (commands, function signatures, HTTP endpoints, file formats), not private helpers, so the builder stays free to design the inside.
- Match the brief both ways: every required behavior has a test, and every assertion traces to a sentence in the brief. A requirement that exists only in a test is a trap that costs fix rounds.
- Keep them deterministic: temporary folders, no network, no dependence on today's date (let the interface accept one), seeded randomness, no snapshot files.
- One file per step with a distinctive name that fits the runner's naming pattern, such as `test_baseline_step03.py` or `step03.baseline.test.js`. Earlier files stay, so the folder is also the regression suite.
- Don't pin text that a later step will extend. Assert that the usage line mentions `add`, not the whole help screen.
- When a step deliberately changes earlier behavior, update the old test while preparing the step (`gate seal tests/baseline --amend "reason"`) and list it in the brief under "Behavior that changes". Update any holdout test that checks the old behavior too.

## Holdout tests

- Same requirements with different inputs, plus edge cases the brief states or plainly implies. Never a new requirement.
- They mirror project paths: `holdout/tests/holdout/test_holdout_step03.py` in the state folder is copied to `tests/holdout/` for the length of `gate run --holdout`, then removed.
- Run them only when the builder is not working.
- When one fails, describe the behavior ("an empty name was accepted"). Once described, it is no longer hidden, so vary the check next time.

## Suite commands in config.json

Call the test runner directly. `npm test` and similar run a script the builder can edit.

```json
"suites": {
  "baseline": "python3 -m pytest tests/baseline -q",
  "unit": "python3 -m pytest tests/unit -q",
  "integration": "python3 -m pytest tests/integration -q",
  "e2e": "python3 -m pytest tests/e2e -q"
},
"holdout": "python3 -m pytest tests/holdout -q"
```

| Stack | Baseline command | Note |
|---|---|---|
| Python, no dependencies | `python3 -m unittest discover -s tests/baseline` | Suits tiny scripts; run them as a subprocess |
| Node, no dependencies | `node --test tests/baseline/*.test.js` | Can report success when no file matches, so check the count |
| Node with Vitest or Jest | `npx --no vitest run tests/baseline` or `npx --no jest tests/baseline` | `--no` stops a silent download |
| Go | `go test ./tests/baseline/...` | Go skips folders that start with `_` or `.` |
| Rust | `cargo test --test baseline` | Needs `tests/baseline/main.rs` |

Use the same pattern for the other suites. Raise `timeout_seconds` (default 600) for slow suites, and give your shell tool a long timeout when you call `gate run`.

## Before handing over

Run the baseline and read the failures. A good failure says the file, command or behavior is missing. A syntax error or bad import inside the test is your bug.

## After a gate run

Open the logs and check that the number of tests run matches the number written, with none skipped. Many runners exit successfully when they skip everything, and older Python `unittest` does so when it finds nothing. Read any change to `conftest.py`, `pytest.ini` or the Jest or Vitest config: these can silently leave tests out.

## When a test is wrong

If the builder says a test is wrong, check the brief. If the test contradicts the brief, fix it with `--amend`, tell the user and mention the change in the next brief. If it matches the brief, explain why in a fix brief. A change that makes a test easier to pass needs the user's yes.
