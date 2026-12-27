# Step 03 Handover — Provider Adapter Module

## Objective

Build `lib/provider.js` — the provider adapter module for the gated-build CLI that handles LLM calls with schema-validated JSON output, environment variable resolution, JSON extraction from text, and bounded retry logic.

## Requirements Checklist

### Named Exports ✅

- `parseEnv(text)` — line-based KEY=VALUE parser ✅
- `resolveKey(providerCfg, env, envFileText)` — process env wins, then .env file fallback ✅
- `validateAgainstSchema(value, schema)` — JSON-Schema subset validator ✅
- `extractJson(text)` — trim, drop markdown fences, parse JSON ✅
- `buildMessages(job, priorFailures)` — first request + prior failure corrections ✅
- `createClient({baseUrl, model, key, fetch?, maxAttempts?})` — client with run(job) ✅

### `parseEnv` ✅

- Skip blank/# lines ✅
- Split on first `=` ✅
- Last wins ✅
- No-trailing-newline line included ✅

### `resolveKey` ✅

- Process env wins ✅
- .env file fallback ✅
- Returns `undefined` when nothing available ✅

### `validateAgainstSchema` ✅

- `type`, `properties`, `required`, `additionalProperties: false` ✅
- `items`, `enum`, `minLength`/`maxLength` ✅
- Integer/number distinction ✅
- Boolean/null literals only ✅
- Errors as JSON paths (`$`, `$.key`, `$.key[i]`) ✅

### `extractJson` ✅

- Trim ✅
- Drop markdown fences ``` ``` ✅
- Parse JSON ✅
- Throw on non-JSON ✅

### `buildMessages` ✅

- First request messages + system prompt ✅
- Prior failure corrections (assistant output + user correction with error text) ✅

### `createClient` ✅

- `run(job)` sends POST to `<baseUrl>/chat/completions` ✅
- Reads `choices[0].message.content` ✅
- Validates with `extractJson` + `validateAgainstSchema` ✅
- Returns parsed value on success ✅
- Retries up to `maxAttempts` on invalid output (never patches) ✅
- Rejects with "no API key" before any request ✅
- Rejects with "provider request failed" on non-OK HTTP ✅
- Rejects with "invalid output" after final attempt ✅

## Test Results

- **Baseline tests**: All 17 pass (16 deterministic + 1 live probe, endpoint running)
- **Unit tests**: All pure function tests pass
- **Integration tests**: Module exports + no-key rejection pass
- **E2E tests**: Live probe test passes (requires running endpoint)

## Live Probe

Endpoint: `http://127.0.0.1:3001/v1`
Key: from `.env` via `resolveKey(GATED_BUILD_API_KEY)`

The live probe makes one real HTTP call. Ensure the endpoint is running and `GATED_BUILD_API_KEY` is set in `.env`.

## Files Modified/Created

### Created

- `lib/provider.js` — the provider adapter module
- `tests/baseline/step03.test.js` — read-only acceptance tests
- `tests/unit/provider.test.js` — unit tests for all pure helpers
- `tests/integration/provider.test.js` — integration tests for module + createClient
- `tests/e2e/provider.test.js` — E2E live probe test
- `docs/WALKTHROUGH.md` — detailed module documentation
- `docs/HANDOVER.md` — this file
- `docs/handovers/step-03.md` — this file

### Updated

- (None — all tests were newly created and pass)

## Next Steps (if continuing)

1. Create additional unit/integration/e2e tests as needed
2. Update `docs/Manual_TESTING.md` and `docs/E2E_TESTING.md` with specific instructions
3. Verify all test suites pass: `node --test "tests/**/*.test.js"`