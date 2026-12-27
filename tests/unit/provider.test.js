import test from "node:test";
import assert from "node:assert/strict";
import { parseEnv, resolveKey, validateAgainstSchema, extractJson, buildMessages, createClient } from "../../lib/provider.js";

// ---- parseEnv ------------------------------------------------------------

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

test("parseEnv: multiple keys on separate lines", () => {
  const obj = parseEnv("FOO=bar\nBAZ=qux\nQUX=boo");
  assert.equal(obj.FOO, "bar");
  assert.equal(obj.BAZ, "qux");
  assert.equal(obj.QUX, "boo");
});

// ---- resolveKey ----------------------------------------------------------

test("resolveKey: the process env wins over the .env text", () => {
  assert.equal(resolveKey({ key_env: "K" }, { K: "envval" }, "K=fileval"), "envval");
});

test("resolveKey: falls back to the .env text when the env is empty or missing", () => {
  assert.equal(resolveKey({ key_env: "K" }, {}, "K=fileval"), "fileval");
  assert.equal(resolveKey({ key_env: "K" }, { K: "" }, "K=fileval"), "fileval", "an empty env value falls through to the file");
  assert.equal(resolveKey({ key_env: "K" }, {}, undefined), undefined, "nothing available: undefined");
});

test("resolveKey: undefined key_env returns undefined", () => {
  assert.equal(resolveKey({}, {}, undefined), undefined);
});

// ---- validateAgainstSchema -----------------------------------------------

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
  assert.ok(v.errors.some((e) => e.includes("a")), "error should mention the property");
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

test("validator: integer type with non-integer number", () => {
  const schema = { type: "integer" };
  assert.equal(validateAgainstSchema(5, schema).ok, true);
  assert.equal(validateAgainstSchema(5.5, schema).ok, false);
  assert.equal(validateAgainstSchema("5", schema).ok, false);
});

test("validator: boolean type accepts only true/false", () => {
  const schema = { type: "boolean" };
  assert.equal(validateAgainstSchema(true, schema).ok, true);
  assert.equal(validateAgainstSchema(false, schema).ok, true);
  assert.equal(validateAgainstSchema(1, schema).ok, false, "1 is not a boolean");
  assert.equal(validateAgainstSchema(0, schema).ok, false, "0 is not a boolean");
});

test("validator: null type accepts only JSON null", () => {
  const schema = { type: "null" };
  assert.equal(validateAgainstSchema(null, schema).ok, true);
  assert.equal(validateAgainstSchema(undefined, schema).ok, false);
  assert.equal(validateAgainstSchema({} , schema).ok, false);
});

// ---- extractJson ---------------------------------------------------------

test("extractJson: raw JSON", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
});

test("extractJson: fenced JSON with language tag", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
});

test("extractJson: fenced JSON without language tag", () => {
  assert.deepEqual(extractJson('```\n[1,2]\n```'), [1, 2]);
});

test("extractJson: missing closing fence still parses", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}'), { a: 1 }, "a missing closing fence still parses");
});

test("extractJson: non-JSON content throws", () => {
  assert.throws(() => extractJson("not json at all"));
  assert.throws(() => extractJson("```json\n{bad}\n```"));
});

// ---- buildMessages -------------------------------------------------------

test("buildMessages: first request without system has 1 message with prompt+schema", () => {
  const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  const job = { prompt: "Ask for a", schema };
  const msgs = buildMessages(job, []);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].role, "user");
  assert.ok(msgs[0].content.includes("Ask for a"), "the prompt must be carried through");
  assert.ok(msgs[0].content.includes(JSON.stringify(schema, null, 2)), "the schema must be embedded, pretty-printed with 2 spaces");
});

test("buildMessages: first request with system has 2 messages (system + user)", () => {
  const job = { prompt: "p", schema: { type: "object" }, system: "You are terse." };
  const msgs = buildMessages(job, []);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[0].content, "You are terse.");
  assert.equal(msgs[1].role, "user");
});

test("buildMessages: each prior failure appends assistant + user correction pairs", () => {
  const job = { prompt: "p", schema: { type: "object", required: ["a"], properties: { a: { type: "string" } } } };
  const failures = [{ output: "oops not json", error: "$: expected object, got undefined" }];
  const msgs = buildMessages(job, failures);
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(msgs[1].content, "oops not json", "the failed output is echoed back to the model");
  assert.ok(msgs[2].content.includes("$: expected object, got undefined"), "the correction carries the validator error");
});

test("buildMessages: two prior failures append 4 messages (2 pairs)", () => {
  const job = { prompt: "p", schema: { type: "object" } };
  const failures = [
    { output: "bad output", error: "$: some error" },
    { output: "also bad", error: "$: another error" },
  ];
  const msgs = buildMessages(job, failures);
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant", "user", "assistant", "user"]);
  assert.equal(msgs[1].content, "bad output");
  assert.equal(msgs[3].content, "also bad");
});