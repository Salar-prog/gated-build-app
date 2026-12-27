# Manual Testing Guide

## Running the Test Suites

### All tests

```bash
node --test "tests/**/*.test.js"
```

This runs all 83 tests across baseline, unit, integration, and e2e suites.

### Baseline tests only

```bash
node --test "tests/baseline/*.test.js"
```

56 tests across step01, step02, step03, and step04 baseline files (deterministic core + live probes).

### Unit tests only

```bash
node --test "tests/unit/*.test.js"
```

Tests all pure helpers in `lib/provider.js`: parseEnv, resolveKey, validateAgainstSchema, extractJson, buildMessages.

### Integration tests only

```bash
node --test "tests/integration/*.test.js"
```

Tests module imports and createClient no-key precondition.

### E2E tests only

```bash
node --test "tests/e2e/*.test.js"
```

Requires a running endpoint at `http://127.0.0.1:3001/v1` and `.env` with `GATED_BUILD_API_KEY`.

## Live Probe Requirements

For the E2E live probe test to pass:

1. **Endpoint running**: `http://127.0.0.1:3001/v1` must be up and responding
2. **API key**: `GATED_BUILD_API_KEY` must be in the project `.env` file
3 The live probe makes one real HTTP POST to the endpoint and validates the response against the schema.

## Verifying the Provider Module Functions Individually

### `parseEnv`

No special setup needed — it's a pure function.

```js
import { parseEnv } from "../lib/provider.js";
parseEnv("A=1\\nB=2"); // { A: "1", B: "2" }
```

### `resolveKey`

Needs provider config, env object, and optional env file text.

```js
import { resolveKey } from "../lib/provider.js";
resolveKey({ key_env: "K" }, { K: "envval" }, "K=fileval"); // "envval"
```

### `validateAgainstSchema`

Pure function, no setup needed.

```js
import { validateAgainstSchema } from "../lib/provider.js";
validateAgainstSchema({ a: "x", n: 3 }, { type: "object", properties: { a: { type: "string" }, n: { type: "integer" } }, required: ["a", "n"] }); // { ok: true, errors: [] }
```

### `extractJson`

Pure function, no setup needed.

```js
import { extractJson } from "../lib/provider.js";
extractJson('```json\n{"a":1}\n```'); // { a: 1 }
```

### `createClient.run(job)`

Requires a running LLM endpoint. Defaults: `baseUrl: "http://127.0.0.1:3001/v1"`, `model: "auto"`, `key` from `.env`, `maxAttempts: 3`.

```js
import { createClient } from "../lib/provider.js";
const client = createClient({ baseUrl: "http://127.0.0.1:3001/v1", model: "auto", key: myKey });
const result = await client.run({ prompt: "Hello", schema: { type: "string" } });
```

## Error Message Verification

The exact error strings from `createClient.run(job)` are:

| Situation | Error String |
|---|---|
| No key (falsy) | `"no API key"` |
| Non-OK HTTP response | `"provider request failed with status <code>"` |
| Invalid output after all attempts | `"invalid output after <n> attempts"` |

These are hardcoded in `lib/provider.js` and can be verified by running the integration tests that check the no-key rejection.

## Debugging Failed Tests

If a test fails:

1. Run the specific test file with `node --test "path/to/test.test.js" 2>&1`
2. Look at the output for the failing test name and error
3. Check that the live endpoint is running for e2e tests
4. For unit/integration tests, no external dependencies are needed

## Common Issues

- **E2E tests failing**: Ensure the endpoint at `127.0.0.1:3001/v1` is running
- **No key error**: Ensure `GATED_BUILD_API_KEY` is in `.env` and accessible via `resolveKey`
- **Import errors**: Use `import` dynamic or proper ESM paths — all test files use `import` syntax compatible with Node v24