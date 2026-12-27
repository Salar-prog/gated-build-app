# Brief and plan

Both files live in the state folder, never in the project.

## Polishing the idea

- Restate it so the user can see whether you understood. Fill small gaps with stated assumptions; ask only about choices that change what gets built.
- Don't grow the idea. If something seems missing, list it under "Optional, not included" (two at most) and let the user choose.
- Existing code: survey it first (layout, how it runs, how it is tested). The brief then describes the change. Before altering behavior that has no tests, write baseline tests that capture what it does now, confirm they pass, and seal them with the first step.

## brief.md

```
# Brief: NAME
In one line:
For:
It does:
- ...
It won't:
- ...
Stack: ... (why)
Done means:
1. ...
Assumptions:
- ...
Optional, not included:
- ...
```

"Done means" is what ends the loop, so each item must be checkable by running something. "Easy to use" isn't checkable. "Adding a habit takes one command" is.

## Splitting into steps

Every step must:

1. leave the project runnable;
2. be checkable by at least one automated test and one manual action;
3. depend only on earlier steps;
4. be describable without mentioning later ones.

With `step_size: smallest`, keep splitting while each half still meets all four. With `behavior`, stop at one user-visible behavior.

Step 1 is a walking skeleton: the smallest thing that runs end to end, even a five-line script, because it settles the file layout and the test setup. Put risky unknowns early. A tidy-up step is fine when the code needs it: behavior stays the same and every sealed test stays green.

Example, "a command-line habit tracker", smallest size:

1. Running `habits` with no arguments prints usage and exits 0.
2. `habits add NAME` saves the habit to a data file.
3. `habits list` prints saved habits, or says there are none.
4. An empty or duplicate name is refused with a message and a non-zero exit.
5. `habits done NAME` records a date.
6. `habits list` shows each habit's current streak.

## Constraints without the roadmap

A builder that sees only the current step can design itself into a corner. Turn a future need into a present design requirement, without saying why:

| Future need (stays private) | What the brief says |
|---|---|
| A web interface later | "Keep the logic in functions that don't print or read input; the command-line file only calls them." |
| Multiple users later | "Every stored record has an owner field, set to `default` for now." |
| A real database later | "All reading and writing of data goes through one module." |

Add one only when a later step really depends on it.

## plan.md

```
# Plan (planner only)

## Steps
| # | Step | Afterwards the user can... | Done-means items | Status |

## Constraints to pass to the builder
- ... (needed by step N)

## Changes and lessons
- date: what changed and why
```

After each gate, revisit it: split what proved too big, reorder, drop what is no longer needed. Changing "done means" needs the user's approval.
