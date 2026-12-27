# The gate

Start only when the builder has finished, because holdout tests are copied into the project while they run.

## 1. Automated checks

Run `gate run --holdout`. It checks the sealed tests, then runs baseline, unit, integration, end-to-end and holdout tests. Read the result and the logs of anything that didn't pass.

- **Sealed tests CHANGED:** the script puts the originals back and keeps the builder's versions in `quarantine/`. Tell the user, look at what was changed, and count it as a failed gate.
- **INCOMPLETE**, "NOT CONFIGURED" or a suite that ran no tests is not a pass.
- Check test counts and skips (`testing.md`).
- If you can't run a suite yourself, ask the user to run it and paste the full output, and record that the result is as they reported it.

## 2. The changes

Look at `git status` and `git diff` since the last checkpoint (without git, read every file the handover names and look for others changed). Watch for:

- work beyond the step
- code that special-cases test inputs or hardcodes expected outputs
- empty or weakened tests, new skips, runner settings that leave files out
- new dependencies, secrets, anything reaching outside the project

## 3. The documents

Read `docs/HANDOVER.md`, `docs/handovers/step-NN.md`, `WALKTHROUGH.md`, `MANUAL_TESTING.md` and `E2E_TESTING.md`. Treat them as claims and verify the ones that matter against the code. Every new behavior needs a manual item with exact actions and an expected result, and the run instructions must work.

## 4. Questions for the user

Ask two to five, specific to this step, about what they saw rather than whether it worked:

- "What did `habits list` print right after you added two habits?"
- "Did anything behave differently from what you expected, even where tests passed?"
- "The builder stores names in lowercase. Is that what you want?"
- "Anything you'd change before we build on this?"

Wait for the answers. New wishes go into the plan (or the brief, with approval, if they change "done means"), not silently into this step.

If `manual_scope` is `full` and the checklist has passed about 20 items, offer `new-plus-smoke` once.

## 5. Verdict

Save a short report as `reports/step-NN.md`: each check, its result, findings, verdict.

- **PASS** only if all of these hold: sealed tests untouched; every suite and holdout passed with the expected counts; nothing in the changes you'd object to; documents match the code; the user confirmed the manual checks.
- **FIX** if something concrete is broken or missing. Set phase `fix` and write a fix brief.
- **REPLAN** if the step or a requirement was wrong, or the step too big. Change the plan, and amend tests with a reason.

After two fix rounds on one step, stop and diagnose before a third: a wrong test, an ambiguous brief or a step that is too big. If starting the step over is cleaner, ask before discarding any work.

## After a PASS

1. Offer a commit as the checkpoint. Check `git status` first for files that shouldn't be committed. Describe this step only in the message.
2. Update `plan.md`.
3. Prepare step N+1.

## Final verification

When every "done means" item has a passing test and a confirmed manual check:

1. Show the table: item, test, manual check.
2. Run `gate run --holdout` once more and ask the user for the complete manual walkthrough, whatever `manual_scope` says.
3. If anything fails, it becomes a fix step. If it all holds, set phase `done` and summarize what was built, how to run it and its known limits.
