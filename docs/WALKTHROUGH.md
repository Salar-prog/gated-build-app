# Gated Build Walkthrough

## Overview

This project implements a gated-build CLI tool that validates LLM output against JSON schemas before proceeding. The core module is `lib/provider.js`, which handles all LLM communication with schema validation, retry logic, and error handling.

## Key Modules

### `lib/provider.js`

The single module all LLM access goes through. Exports:

| Export | Description |
|---|---|
| `parseEnv(text)` | Line-based KEY=VALUE parser, skips blank/# lines, splits on first `=`, last wins |
| `resolveKey(providerCfg, env, envFileText)` | Process env wins over .env file fallback |
| `validateAgainstSchema(value, schema)` | JSON-Schema subset validator with path-level error reporting |
| `extractJson(text)` | Trim, drop markdown fences, parse JSON, throw on non-JSON |
| `buildMessages(job, priorFailures)` | Build first-request messages + prior failure corrections |
| `createClient({baseUrl, model, key, fetch?, maxAttempts?})` | Client with bounded retry `run(job)` |

### `bin/gb.js`

CLI entry point that provides `init`, `status`, `save`, and related commands for managing build state.

## How It Works

1. **Client creation**: `createClient({baseUrl, model, key, maxAttempts=3})` creates a client with an async `run(job)` method.

2. **`run(job)` flow**:
   - Rejects immediately with `"no API key"` if `key` is falsy
   - Sends POST to `<baseUrl>/chat/completions` with model + messages
   - On non-OK HTTP: rejects with `"provider request failed with status <code>"`
   - Extracts JSON from response content via `extractJson()`
   - Validates against `job.schema` via `validateAgainstSchema()`
   - On validation failure: records failure, retries up to `maxAttempts`
   - On success: returns the parsed JSON value exactly

3. **Retry logic**: Up to `maxAttempts` (default 3) attempts. Each retry includes the prior failure's output and error text in the messages.

4. **Error messages** (exact strings):
   - `"no API key"` — before any request
   - `"provider request failed with status <n>"` — non-OK HTTP response
   - `"invalid output after <n> attempts"` — after exhausting retries

## Pure Helpers (no side effects)

All functions in `lib/provider.js` are pure:

- No `process.env` reads inside the functions themselves (read by callers)
- No `console` output
- No global state
- All inputs/outputs are explicit parameters/returns

## Live Probe

The baseline test suite includes a live probe that makes one real HTTP call to `http://127.0.0.1:3001/v1`. The endpoint must be running and `GATED_BUILD_API_KEY` must be in `.env` for the probe to pass.

## Tests

- **Baseline**: `tests/baseline/*.test.js` — 56 tests covering CLI skeleton, state store invariants, provider adapter contract, and step 4 baseline requirements.
- **Unit**: `tests/unit/*.test.js` — pure function tests
- **Integration**: `tests/integration/*.test.js` — module import + createClient no-key tests
- **E2E**: `tests/e2e/*.test.js` — live endpoint integration

Run all: `node --test "tests/**/*.test.js"`