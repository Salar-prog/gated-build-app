# E2E Testing Guide

## Purpose

End-to-end tests verify the full `createClient.run(job)` flow against a live LLM endpoint. These tests require:

1. A running HTTP endpoint at `http://127.0.0.1:3001/v1` that speaks the OpenAI-compatible chat completions format
2. `GATED_BUILD_API_KEY` in the project `.env` file
3. The endpoint must return valid JSON in `choices[0].message.content` that matches the requested schema

## Setup

### 1. Start the endpoint

Ensure the LLM endpoint is running on port 3001. The baseline test suite tests connectivity to this endpoint.

```bash
# The endpoint should already be running for the project
# If not, start whatever provides the OpenAI-compatible API at this URL
```

### 2. Verify .env

The project `.env` at the root must contain:

```
GATED_BUILD_API_KEY=freellmapi-0f87a773100a9b028c37601fe0322e2b9dc1694aacadb01b
```

This key is used by `resolveKey()` to provide the API key to the client.

### 3. Run E2E tests

```bash
node --test "tests/e2e/*.test.js"
```

This runs the live probe test that makes one real HTTP call.

## Test: `e2e: live probe against the configured endpoint returns schema-valid content`

### What it does

1. Reads `GATED_BUILD_API_KEY` from `.env` via `resolveKey()`
2. Creates a client with `createClient({ baseUrl, model, key })`
3. Sends one request with a prompt asking for a JSON object matching a schema
4. Validates the returned parsed value is an object with a non-empty string `answer` property

### Prompt used

```
Reply with a JSON object of the form {"answer":"<word>"} where the word is exactly: ok
```

### Schema used

```json
{
  "type": "object",
  "properties": { "answer": { "type": "string" } },
  "required": ["answer"]
}
```

### Expected outcome

- The client returns a parsed JSON object
- `out.answer` is a non-empty string equal to `"ok"` (or whatever the endpoint returns matching the prompt)
- The test passes if the response is valid JSON and matches the schema

## E2E Test File

`tests/e2e/provider.test.js` contains the single live probe test.

## Troubleshooting E2E Tests

### Test fails with "live probe: GATED_BUILD_API_KEY not found"

- Check that `.env` exists at the project root
- Check that `GATED_BUILD_API_KEY` is defined in `.env`
- Or set the variable in process environment

### Test fails with connection error

- Ensure the endpoint at `http://127.0.0.1:3001/v1` is running and accessible
- Check firewall/port settings

### Test fails with "invalid output after 3 attempts"

- The endpoint is returning content that can't be parsed as valid JSON matching the schema
- Check the endpoint's response format
- Try a simpler prompt/schema combination

### Test passes but answer is unexpected

- The endpoint may return a different word than "ok"
- Adjust the prompt/schema in the test to match the actual endpoint behavior

## Live Probe Behavior

The E2E live probe makes **exactly one** HTTP call. It does not retry indefinitely — it uses the `createClient` with `maxAttempts=3` default, but the test expects success on the first or within the retry budget.

If the endpoint returns invalid output after 3 attempts, the test rejects with `"invalid output after 3 attempts"`.

## Adding More E2E Tests

To add more e2e tests:

1. Follow the pattern in `tests/e2e/provider.test.js`
2. Import `createClient` from `../lib/provider.js`
3. Create a client with the desired `baseUrl`, `model`, and `key` (via `resolveKey`)
4. Call `client.run({ prompt, schema })`
5. Assert on the returned value

All e2e tests share the same endpoint and key requirements.