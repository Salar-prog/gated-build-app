// STEP 3 CONTRACT: the provider adapter (lib/provider.js).
//
// Pure helpers (schema gate, JSON extraction, message building, env/key
// resolution) are tested deterministically below. The single live probe at
// the end calls the configured endpoint for real -- this project uses no
// mocks: LLM-touching tests hit the live endpoint. If the endpoint or the
// key is unavailable this file FAILS on purpose; that is a real signal,
// not a flake to hide.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PROVIDER = await import(join(ROOT, "lib", "provider.js"));
const {
  parseEnv, resolveKey, validateAgainstSchema, extractJson,
  buildMessages, createClient,
} = PROVIDER;

// ---- the schema gate -------------------------------------------------

test("validator: a matching object passes with ok:true and no errors", () => {
  const schema = {
    type: "object",
    properties: { a: { type: "string" }, n: { type: "integer" } },
    required: ["a", "n"],
  };
  const v = validateAgainstSchema({ a: "x", n: 3 }, schema);
  assert.deepEqual(v, { ok: true, errors: [] });
});

test("validator: a missing required property fails and names it", () => {
  const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  const v = validateAgainstSchema({}, schema);
  assert.equal(v.ok, false);
  assert.ok(Array.isArray(v.errors) && v.errors.length > 0);
  assert.ok(v.errors.some((e) => e.includes("a")), "error should mention the property: " + JSON.stringify(v.errors));
});

test("validator: a wrong value type fails", () => {
  const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
  assert.equal(validateAgainstSchema({ n: "nope" }, schema).ok, false);
  assert.equal(validateAgainstSchema({ n: 4.5 }, schema).ok, true);
  assert.equal(validateAgainstSchema({ n: 4 }, schema).ok, true, "an integer is also a number");
});

test("validator: array items are each checked against the items schema", () => {
  const schema = { type: "object", properties: { ids: { type: "array", items: { type: "integer" } } }, required: ["ids"] };
  assert.equal(validateAgainstSchema({ ids: [1, 2, 3] }, schema).ok, true);
  assert.equal(validateAgainstSchema({ ids: [1, "two"] }, schema).ok, false);
  assert.equal(validateAgainstSchema({ ids: [1.5] }, schema).ok, false, "5.5 is not an integer");
});

test("validator: enum allows listed values and nothing else", () => {
  const schema = { type: "object", properties: { c: { type: "string", enum: ["red", "green"] } }, required: ["c"] };
  assert.equal(validateAgainstSchema({ c: "red" }, schema).ok, true);
  assert.equal(validateAgainstSchema({ c: "blue" }, schema).ok, false);
});

test("validator: additionalProperties:false forbids extras; default allows them", () => {
  const strict = { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false };
  assert.equal(validateAgainstSchema({ a: "x", b: 1 }, strict).ok, false);
  assert.equal(validateAgainstSchema({ a: "x" }, strict).ok, true);
  const loose = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  assert.equal(validateAgainstSchema({ a: "x", b: 1 }, loose).ok, true, "without additionalProperties:false extras are allowed");
});

test("validator: string minLength and maxLength", () => {
  const schema = { type: "object", properties: { s: { type: "string", minLength: 2, maxLength: 4 } }, required: ["s"] };
  assert.equal(validateAgainstSchema({ s: "ab" }, schema).ok, true);
  assert.equal(validateAgainstSchema({ s: "a" }, schema).ok, false);
  assert.equal(validateAgainstSchema({ s: "abcd" }, schema).ok, true);
  assert.equal(validateAgainstSchema({ s: "abcde" }, schema).ok, false);
});

// ---- JSON extraction --------------------------------------------------

test("extractJson: raw JSON, fenced JSON (with and without a language tag), and missing close fence", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('  {"a": 1}  '), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('```\n[1,2]\n```'), [1, 2]);
  assert.deepEqual(extractJson('```json\n{"a":1}'), { a: 1 }, "a missing closing fence still parses");
});

test("extractJson: non-JSON content throws", () => {
  assert.throws(() => extractJson("not json at all"));
  assert.throws(() => extractJson("```json\n{bad}\n```"));
});

// ---- request / re-ask message building --------------------------------

test("buildMessages: first request is a user message embedding the pretty-printed schema", () => {
  const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  const job = { prompt: "Ask for a", schema };
  const msgs = buildMessages(job, []);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].role, "user");
  assert.ok(msgs[0].content.includes("Ask for a"), "the prompt must be carried through");
  assert.ok(msgs[0].content.includes(JSON.stringify(schema, null, 2)), "the schema must be embedded, pretty-printed with 2 spaces");
});

test("buildMessages: a system message leads when the job supplies one", () => {
  const job = { prompt: "p", schema: { type: "object" }, system: "You are terse." };
  const msgs = buildMessages(job, []);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[0].content, "You are terse.");
  assert.equal(msgs[1].role, "user");
});

test("buildMessages: each prior failure appends an assistant turn and a correction", () => {
  const job = { prompt: "p", schema: { type: "object", required: ["a"], properties: { a: { type: "string" } } } };
  const failures = [{ output: "oops not json", error: "$: expected object, got undefined" }];
  const msgs = buildMessages(job, failures);
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(msgs[1].content, "oops not json", "the failed output is echoed back to the model");
  assert.ok(msgs[2].content.includes("$: expected object, got undefined"), "the correction carries the validator error");
});

// ---- env / key resolution ---------------------------------------------

test("parseEnv: KEY=VALUE lines, comments and blanks skipped, last wins, '=' inside a value", () => {
  const text = ["# a comment", "", "A=1", "B=hello world", "A=2", "C=x=y", "NOEQUALSHERE"].join("\n");
  const obj = parseEnv(text);
  assert.equal(obj.A, "2", "last occurrence wins");
  assert.equal(obj.B, "hello world");
  assert.equal(obj.C, "x=y", "only the first '=' splits");
  assert.ok(!("NOEQUALSHERE" in obj), "lines without '=' are ignored");
});

test("parseEnv: a final line without a trailing newline is still parsed", () => {
  const obj = parseEnv("LAST=1");
  assert.equal(obj.LAST, "1");
});

test("resolveKey: the process env wins over the .env text", () => {
  assert.equal(resolveKey({ key_env: "K" }, { K: "envval" }, "K=fileval"), "envval");
});

test("resolveKey: falls back to the .env text when the env is empty or missing", () => {
  assert.equal(resolveKey({ key_env: "K" }, {}, "K=fileval"), "fileval");
  assert.equal(resolveKey({ key_env: "K" }, { K: "" }, "K=fileval"), "fileval", "an empty env value falls through to the file");
  assert.equal(resolveKey({ key_env: "K" }, {}, undefined), undefined, "nothing available: undefined");
});

// ---- live probe ---------------------------------------------------------
// One real call against the configured endpoint. No mocks: this project
// runs its LLM-touching tests live. Requires the endpoint up and
// GATED_BUILD_API_KEY in the project-root .env; failing either is a
// genuine environment signal this test is meant to surface.

test("live probe: a real chat completion comes back schema-valid", async () => {
  const baseUrl = "http://127.0.0.1:3001/v1";
  const model = "auto";
  const keyEnv = "GATED_BUILD_API_KEY";
  let envText;
  try {
    envText = readFileSync(join(ROOT, ".env"), "utf8");
  } catch {
    throw new Error("live probe: no .env at project root (need " + keyEnv + ")");
  }
  const key = resolveKey({ base_url: baseUrl, model, key_env: keyEnv }, {}, envText);
  if (key === undefined) throw new Error("live probe: " + keyEnv + " not found in .env or process env");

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
