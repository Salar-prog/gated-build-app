# Gated Build App — Product Requirements

Draft v0.1 · 24 December 2026 · For review

## Summary

Gated Build is a local app that turns an idea into a working project one small, verified step at a time. The app acts as planner and examiner, and your coding agent does the building. It keeps the roadmap outside the project, writes acceptance tests before each step, and releases the next step only after the current one passes.

## Problem

- An agent asked to build a whole project does too much at once, so mistakes pile up and are hard to trace.
- The agent that writes the code also judges it. Tests can end up fitted to the code, and “done” is self-reported.
- Each new session starts cold, and documents drift from the code.
- There is no structured way to check one piece before the next is built on top of it.

These are assumptions to test in the first milestone, not research findings.

## Goals and non-goals

Goals:

1. No step starts until the previous one passes automated checks and a manual walkthrough.
2. The coding agent doesn’t see the roadmap or hidden tests, as far as the chosen isolation level allows.
3. Any coding agent works, through copy and paste.
4. A build can be closed at any moment and resumed where it stopped.

Not in the first version:

- Writing implementation code.
- Running or replacing the coding agent.
- Team features, cloud sync or a hosted service.
- Deploying what gets built.

## Users

**Primary:** a developer who already uses an AI coding agent and wants control over quality on a new or small existing project.

**Secondary:** someone who can run commands and follow a checklist but can’t closely review code.

Main jobs: start a project from an idea, add a feature to existing code safely, and resume a paused build.

## Principles

- The builder never grades itself.
- Passed means the app saw it pass. Reports and documents are claims.
- Each step is the smallest piece that runs and can be tested on its own.
- Anything that must be true is enforced by code, not by asking a model.
- You approve the brief, test changes, commits and anything destructive.

## The loop

| Stage | The app | You | Ends when |
| --- | --- | --- | --- |
| Brief | Turns the idea into a one-screen brief | Answer, edit, approve | Brief approved |
| Plan | Splits it into steps, stored outside the project | Review the outline | Plan saved |
| Prepare | Writes and seals tests, confirms they fail | Wait | Prompt ready |
| Build | Shows the step prompt | Paste it into your agent, run tests, walk through the checklist | You come back |
| Gate | Runs checks, reads changes and documents, asks questions | Answer | Pass, fix or replan |
| Fix | Writes a fix prompt for the same step | Paste it into your agent | Back to Gate |
| Complete | Verifies the whole project | Do a final walkthrough | Every done-criterion is met |

After a pass, the loop returns to Prepare for the next step.

## Requirements

P0 is needed for the first release, P1 follows soon after, P2 is later.

### Setup and brief

| ID | Requirement | Priority |
| --- | --- | --- |
| R1 | Run from a project folder and detect a new project, existing code or a build in progress | P0 |
| R2 | Keep planning state in a folder outside the project, and refuse a location inside it | P0 |
| R3 | For existing code, survey the stack, layout and test runner before writing the brief | P0 |
| R4 | Turn a free-form idea into a brief: users, behaviors, non-goals, stack, numbered done-criteria and assumptions | P0 |
| R5 | Ask at most three questions at a time, and plan nothing until the brief is approved | P0 |

### Planning

| ID | Requirement | Priority |
| --- | --- | --- |
| R6 | Split the brief into steps that each leave the project runnable, can be tested and depend only on earlier steps | P0 |
| R7 | Offer two step sizes: smallest possible (default) or one user-visible behavior | P0 |
| R8 | Revise the plan after every gate. Changing a done-criterion needs approval | P0 |
| R9 | Turn future needs into present design constraints without revealing why | P1 |

### Tests

| ID | Requirement | Priority |
| --- | --- | --- |
| R10 | Write baseline tests for the current step in `tests/baseline/`, using the project’s test runner | P0 |
| R11 | Release a prompt only after the new tests fail because the feature is missing | P0 |
| R12 | Seal baseline tests with hashes and master copies. Detect edits, additions and deletions, then restore | P0 |
| R13 | Require a recorded reason to change a sealed test, and your approval to make one easier to pass | P0 |
| R14 | Write hidden holdout tests that enter the project only while they run, and are removed even after an interrupted run | P1 |

### Step prompt

| ID | Requirement | Priority |
| --- | --- | --- |
| R15 | Generate a self-contained prompt: goal, behaviors with examples, exact interfaces, constraints, out of scope and test rules | P0 |
| R16 | Require unit (modular), integration and end-to-end tests, plus WALKTHROUGH, HANDOVER, MANUAL\_TESTING and E2E\_TESTING documents | P0 |
| R17 | From step 2, tell the agent to read the handover and codebase first | P0 |
| R18 | Block any prompt that contains text from later steps, holdout tests or the state folder path | P1 |

### Gate

| ID | Requirement | Priority |
| --- | --- | --- |
| R19 | In one action, run the seal check and then every test suite, keeping logs and test counts | P0 |
| R20 | Show the manual checklist and record each item: the full list by default, or new items plus a smoke set | P0 |
| R21 | Review changes for extra scope, hardcoded expected values, weakened tests, altered test settings and secrets | P0 |
| R22 | Read the handover and other documents and check their claims against the code | P0 |
| R23 | Ask two to five questions about what you observed | P0 |
| R24 | Return pass, fix or replan with evidence. A model can add findings but can’t turn a failed check into a pass | P0 |
| R25 | After two failed fix rounds, propose correcting the test or splitting the step | P0 |

### Progress and completion

| ID | Requirement | Priority |
| --- | --- | --- |
| R26 | Resume from any stage after a restart or crash | P0 |
| R27 | Offer a git checkpoint after each pass. Never commit or discard without approval | P0 |
| R28 | Call the project complete only when every done-criterion has a passing test and a confirmed manual check | P0 |
| R29 | Show progress, past gate reports and model cost per step | P1 |
| R30 | Optionally launch a coding agent’s command line with the prompt, inside a container | P2 |

## Acceptance scenarios

- A coding agent weakens a baseline test: the gate restores it, reports the change and fails the step.
- The app is closed during Build: reopening it shows the same step and prompt.
- A test run is killed while holdout tests are in the project: they are gone after the next command.
- All automated tests pass but one manual item fails: the verdict is fix, not pass.
- A new step changes earlier behavior on purpose: the old test changes only with a recorded reason.

## Design

**Form (proposed).** A command-line app with an interactive terminal interface, started inside the project folder. A local web interface can follow.

**Screens.** Brief (read and edit), Plan (steps with status), Step (the prompt, one key to copy), Verify (test results and manual checklist) and Report (verdict with evidence). Each ends with one clear next action.

**Engine.** Plain code that owns the stages, sealing, test runs, leak check and reports. The `gate.py` script in the gated-build skill already covers much of the sealing and test running, so it can be the starting point.

**Planner.** A language model reached through one provider adapter, using your API key. Each job (brief, plan, tests, review, prompt) is a separate call that gets only the context it needs and returns structured output for the engine to validate.

**Builder.** Your own coding agent, connected by copy and paste.

```
~/.gated-build/<project>-<hash>/   planner only
  brief.md  plan.md  state.json  config.json
  prompts/  reports/  runs/
  sealed/  holdout/  quarantine/

<project>/                         the builder sees this
  tests/baseline/                  written by the app, sealed
  tests/unit/                      written by the builder
  tests/integration/               written by the builder
  tests/e2e/                       written by the builder
  docs/
```

## Safety and privacy

- A folder outside the project isn’t locked: an agent running under your account can usually read it. The app states which isolation level is in use: instructions only, the agent’s own permission settings, or a container that holds only the project (recommended).
- Running tests runs code the builder wrote, which is another reason to use a container.
- Your idea and code go to the model provider you choose. The app shows what is sent, skips secret files by default and sends no telemetry unless you opt in.
- API keys come from the environment or the system keychain, never from project files.
- State changes are written atomically, and files replaced during a restore are kept, not deleted.
- Target systems are macOS, Linux and Windows. Agent sandbox options differ by tool and system.

## Success measures

Proposed targets, to be reset after the first milestone.

| Measure | Target |
| --- | --- |
| Steps that pass the gate the first time | 60% or more |
| Median fix rounds per step | 1 or fewer |
| Your time per step outside the coding agent | Under 10 minutes |
| Builds past step 3 that reach completion | 50% or more |
| Roadmap text found in the builder’s view | Zero |

## Risks

| Risk | Response |
| --- | --- |
| Ceremony for tiny steps drives people away | Step-size setting, and time per step measured from the start |
| The manual checklist snowballs: at 3 new checks per step, full reruns total about 1,400 checks by step 30 | Offer new-plus-smoke once the list passes about 20 items, and automate the rest |
| Tests written before the code are wrong | Failing-first check, recorded amendments, two-round rule |
| The builder fits code to the visible tests | Holdout tests and change review |
| Model cost grows with the codebase | Send changes and summaries, not the whole repository |
| Similar tools already exist | Lead with the independent examiner, not with planning |

## Landscape

Spec-driven tools such as GitHub Spec Kit, Task Master, Kiro and OpenSpec already take ideas or specs to task lists. The intended difference here is a separate examiner, a roadmap the builder doesn’t see and a gate it can’t talk its way through. This rests on a quick review, so check it again before committing to the product.

## Milestones

| Milestone | Scope | Exit test |
| --- | --- | --- |
| M0 | Use the gated-build skill on two or three real projects | Time per step and fix rounds are recorded |
| M1 | All P0 requirements | A new project reaches completion, including one resume and one caught failure |
| M2 | P1 requirements and a local web interface | Holdout and leak checks pass their scenarios |
| M3 | P2: launching agents in containers | One step runs from prompt to gate without copy and paste |

## Open questions

1. Terminal app, local web app or desktop app first?
2. Should the planner use your API key, or drive an installed coding agent’s command line?
3. Is the first user a developer, or someone who can’t review code?
4. Personal tool, open source or paid product?
5. Which stacks must the first release support? Python and Node are the proposed start.
