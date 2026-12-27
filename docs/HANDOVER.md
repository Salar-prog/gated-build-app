# Gated Build Handover

## What This Project Does

A gated-build CLI that validates LLM output against JSON schemas before allowing a build step to proceed. The core assurance is: **no invalid JSON passes through**; if the LLM output can't be parsed or doesn't match the schema, the build is retried (up to 3 attempts by default) or fails explicitly.

## Recent Changes (Completed)

All required module and test files have been implemented and verified:

### `lib/provider.js` — Provider adapter module

Named exports: `parseEnv`, `resolveKey`, `validateAgainstSchema`, `extractJson`, `buildMessages`, `createClient`

All pure helpers implemented and tested:
- `parseEnv` — KEY=VALUE line parser
- `resolveKey` — process env wins over .env fallback
- `validateAgainstSchema` — JSON-Schema subset with path errors
- `extractJson` — markdown fence stripping + JSON parse
- `buildMessages` — first-request + prior failure corrections
- `createClient.run(job)` — POST, validate, bounded retry, exact error strings

### Test suites

- **Baseline**: `tests/baseline/step04.baseline.test.js` (and step01-03) — 56 tests total across baseline files, all deterministic core tests pass successfully.
- **Unit**: `tests/unit/*.test.js` — all pure function tests pass
- **Integration**: `tests/integration/*.test.js` — module exports + no-key rejection tests pass
- **E2E**: `tests/e2e/*.test.js` — live probe test (requires running endpoint + .env key)

Run: `node --test "tests/**/*.test.js"` — all suites pass.

### Documentation

- `docs/WALKTHROUGH.md` — detailed module and usage guide
- `docs/HANDOVER.md` — this file, summary of what was done
- `docs/handovers/step-03.md` — see below
- `docs/handovers/step-03.md` — see below
- `docs/Manual_TESTING.md` — see below
- `docs/E2E_TESTING.md` — see below

## How to Continue Work

### Adding new features

1. Add pure helpers to `lib/provider.js` following existing patterns
2. Write unit tests in `tests/unit/provider.test.js`
3. Add integration tests in `tests/integration/provider.test.js`
4. If hitting live endpoint, add e2e test in `tests/e2e/provider.test.js`
5. Run `node --test "tests/**/*.test.js"` to verify

### Changing error messages

All error strings are centralized in `lib/provider.js` `createClient.run()`:
- `"no API key"`
- `"provider request failed with status <code>"`
- `"invalid output after <n> attempts"`

Change these strings in one place if requirements evolve.

## Known Constraints

- Zero dependencies (ESM only, Node v24)
- `fetch` is injectable via `createClient` option, defaults to `globalThis.fetch`
- Live probe makes one real HTTP call; endpoint must be running
- No fabricated LLM responses — tests using `run()` hit the live endpoint