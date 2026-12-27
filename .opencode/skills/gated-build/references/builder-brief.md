# Writing briefs

The brief plus the project folder is everything the builder knows.

- Self-contained and short.
- Exact about anything a test touches: names, paths, signatures, messages, exit codes.
- Silent about the plan, later steps, the gate, holdout tests and the state folder.
- Shown to the user in one code block (use a four-backtick fence if it contains code fences).

Keep the headings below; drop lines that don't apply.

## Step brief

```
STEP BRIEF N: TITLE

You are building one small step of a project. Build only this step.

Project: ONE OR TWO SENTENCES

Before writing anything, read docs/HANDOVER.md and then the existing code.

Goal
WHAT WORKS AFTER THIS STEP THAT DIDN'T BEFORE

Required behavior
- EACH BEHAVIOR, WITH EXAMPLE INPUT AND OUTPUT, AND ERROR CASES

Behavior that changes
- ONLY IF EARLIER BEHAVIOR CHANGES ON PURPOSE

Interfaces (the tests depend on these exactly)
- PATHS, NAMES, SIGNATURES, COMMANDS, DATA FORMATS

Constraints
- STACK AND VERSIONS
- DESIGN REQUIREMENTS

Out of scope
- Anything not listed above. No extra features, options or abstractions for later.

The tests in tests/baseline/
- They were written before your work and are read-only. Make them pass by implementing the behavior. Don't edit, skip, delete or special-case them.
- If you think one is wrong, don't work around it. Explain why in your handover note and stop.

Also deliver
1. Your own tests covering everything built so far: unit tests in tests/unit/, integration tests in tests/integration/, end-to-end tests in tests/e2e/.
2. docs/WALKTHROUGH.md: how the whole project works now, file by file, for someone reading it for the first time.
3. docs/HANDOVER.md: the current state for the next session, kept short (what exists, how to run and test it, decisions and why, known problems). Also docs/handovers/step-NN.md: what this step changed.
4. docs/MANUAL_TESTING.md: one cumulative checklist. Each item has exact actions and the expected result. Mark items added now [NEW] (removing older [NEW] marks) and the few most essential items [SMOKE].
5. docs/E2E_TESTING.md: how to run the automated end-to-end tests, what they cover and how to add one.

Before you finish
- Run every test suite, including tests/baseline/, and report the actual results.
- List anything unfinished or uncertain.
- Work only inside this project folder.
- Don't commit.
```

For step 1 in an empty folder, drop the "Before writing anything" line.

## Fix brief

```
FIX BRIEF N.K: TITLE

Step N is not accepted yet. Fix only what is listed.
First read docs/HANDOVER.md if this is a new session.

Problems
1. Did: ...
   Expected: ...
   Got: ...

Same rules as before: don't edit tests/baseline/, and add nothing beyond this step.
For each problem add a test that would have caught it, update the documents, run every suite and report the actual results.
```

Describe what went wrong as behavior. Don't paste holdout tests or their output.
