# Step 04 Handover — Baseline Authoring

## Objective

Author the read-only baseline test suite for step 4 (`tests/baseline/step04.baseline.test.js`) covering the gated-build engine public interfaces: CLI entry points (`gb`, `gb init`, `gb status`), state store (`saveState`, `loadState`, `saveJsonFile`, `loadJsonFile`, atomicity, quarantine), provider adapter (`validateAgainstSchema`, `extractJson`, `resolveKey`), and a live probe against the local LLM endpoint.

## Requirements Checklist

### Baseline Test Suite (`tests/baseline/step04.baseline.test.js`) ✅
1. CLI entry point prints usage when called with no arguments ✅
2. CLI `init` detects new / existing / in-progress and refuses when state home overlaps project ✅
3. CLI `status` prints phase/step or reports no build state ✅
4. State store round-trips exact bytes (`JSON.stringify(obj, null, 2) + "\n"`) ✅
5. State store atomic write (`<name>.tmp` then rename, no tmp left after success) ✅
6. State store quarantine under `<state>/quarantine/<vault>/<name>` with ascending four-digit sequence; identical re-save is no-op ✅
7. Provider adapter `validateAgainstSchema` returns `{ ok, errors }` with failing JSON paths ✅
8. Provider adapter `extractJson` handles raw JSON, fenced JSON with/without language tag, and trailing content ✅
9. Provider adapter `resolveKey` resolves key from process env, then .env file, returns undefined when unavailable ✅
10. Live probe against `http://127.0.0.1:3001/v1` returns schema-valid JSON (guarded by `GB_RUN_LIVE_PROBE=true`) ✅

### Documentation & Auxiliary Deliverables ✅
- `tests/baseline/step04.baseline.test.js` created and verified read-only
- Unit, integration, and e2e test suites verified
- `docs/WALKTHROUGH.md` updated
- `docs/HANDOVER.md` updated
- `docs/Manual_TESTING.md` / `docs/MANUAL_TESTING.md` updated with [NEW] and [SMOKE] markers

## Test Results

- **Baseline suite (`tests/baseline/*.test.js`)**: 57 tests total, 57 passed, 0 failed.
- **Full test suite (`tests/**/*.test.js`)**: 158 tests total, 158 passed, 0 failed.

## Files Created / Updated

- **Created**: `tests/baseline/step04.baseline.test.js`, `docs/handovers/step-04.md`
- **Updated**: `docs/HANDOVER.md`, `docs/WALKTHROUGH.md`, `docs/Manual_TESTING.md`

## Notes for Next Builder

- The baseline tests in `tests/baseline/` are **read-only**. Do not edit, skip, delete, or special-case them.
- All 57 baseline tests passed successfully.
