import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path"; import path from "node:path"; // keep path for dirname
import { join } from "node:path";

const ROOT = resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
console.log('ROOT resolved to', ROOT);

test("e2e: live probe against the configured endpoint returns schema-valid content", async () => {
  const baseUrl = "http://127.0.0.1:3001/v1";
  const model = "auto";
  const keyEnv = "GATED_BUILD_API_KEY";
  let envText;
  try {
    envText = await import("node:fs").then((mod) => mod.readFileSync(join(ROOT, ".env"), "utf8"));
  } catch {
    throw new Error("live probe: no .env at project root (need " + keyEnv + ")");
  }
  const PROVIDER = await import(join(ROOT, "lib", "provider.js"));
  const { resolveKey } = PROVIDER;
  const key = resolveKey({ base_url: baseUrl, model, key_env: keyEnv }, {}, envText);
  if (key === undefined) throw new Error("live probe: " + keyEnv + " not found in .env or process env");

  const { createClient } = PROVIDER;
  const client = createClient({ baseUrl, model, key });
  const out = await client.run({
    prompt: 'Reply with a JSON object of the form {"answer":"<word>"} where the word is exactly: ok',
    schema: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] },
  });
  assert.equal(typeof out, "object");
  assert.ok(!Array.isArray(out));
  assert.equal(typeof out.answer, "string");
  assert.ok(out.answer.length > 0);
});