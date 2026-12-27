import test from "node:test";
import assert from "node:assert/strict";
import { parseEnv, resolveKey, validateAgainstSchema, extractJson, buildMessages, createClient } from "../../lib/provider.js";

test("parseEnv: KEY=VALUE lines, comments and blanks skipped, last wins", () => {
  const text = ["# a comment", "", "A=1", "B=hello world", "A=2", "C=x=y", "NOEQUALSHERE"].join("\n");
  const obj = parseEnv(text);
  assert.equal(obj.A, "2");
  assert.equal(obj.B, "hello world");
  assert.equal(obj.C, "x=y");
  assert.ok(!("NOEQUALSHERE" in obj));
});

test("parseEnv: final line without trailing newline", () => {
  const obj = parseEnv("LAST=1");
  assert.equal(obj.LAST, "1");
});

test("resolveKey: process env wins over .env text", () => {
  assert.equal(resolveKey({ key_env: "K" }, { K: "envval" }, "K=fileval"), "envval");
});

test("resolveKey: falls back to .env text when env is empty", () => {
  assert.equal(resolveKey({ key_env: "K" }, {}, "K=fileval"), "fileval");
});

test("resolveKey: empty env value falls through to file", () => {
  assert.equal(resolveKey({ key_env: "K" }, { K: "" }, "K=fileval"), "fileval");
});

test("resolveKey: nothing available returns undefined", () => {
  assert.equal(resolveKey({ key_env: "K" }, {}, undefined), undefined);
});

test("validateAgainstSchema: matching object passes", () => {
  const schema = { type: "object", properties: { a: { type: "string" }, n: { type: "integer" } }, required: ["a", "n"] };
  assert.deepEqual(validateAgainstSchema({ a: "x", n: 3 }, schema), { ok: true, errors: [] });
});

test("validateAgainstSchema: missing required property", () => {
  const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  const v = validateAgainstSchema({}, schema);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes("a")));
});

test("validateAgainstSchema: wrong value type", () => {
  const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
  assert.equal(validateAgainstSchema({ n: "nope" }, schema).ok, false);
  assert.equal(validateAgainstSchema({ n: 4.5 }, schema).ok, true);
  assert.equal(validateAgainstSchema({ n: 4 }, schema).ok, true);
});

test("validateAgainstSchema: array items check", () => {
  const schema = { type: "object", properties: { ids: { type: "array", items: { type: "integer" } } }, required: ["ids"] };
  assert.equal(validateAgainstSchema({ ids: [1, 2, 3] }, schema).ok, true);
  assert.equal(validateAgainstSchema({ ids: [1, "two"] }, schema).ok, false);
  assert.equal(validateAgainstSchema({ ids: [1.5] }, schema).ok, false);
});

test("validateAgainstSchema: enum", () => {
  const schema = { type: "object", properties: { c: { type: "string", enum: ["red", "green"] } }, required: ["c"] };
  assert.equal(validateAgainstSchema({ c: "red" }, schema).ok, true);
  assert.equal(validateAgainstSchema({ c: "blue" }, schema).ok, false);
});

test("validateAgainstSchema: additionalProperties", () => {
  const strict = { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false };
  assert.equal(validateAgainstSchema({ a: "x", b: 1 }, strict).ok, false);
  assert.equal(validateAgainstSchema({ a: "x" }, strict).ok, true);
  const loose = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  assert.equal(validateAgainstSchema({ a: "x", b: 1 }, loose).ok, true);
});

test("validateAgainstSchema: string minLength/maxLength", () => {
  const schema = { type: "object", properties: { s: { type: "string", minLength: 2, maxLength: 4 } }, required: ["s"] };
  assert.equal(validateAgainstSchema({ s: "ab" }, schema).ok, true);
  assert.equal(validateAgainstSchema({ s: "a" }, schema).ok, false);
  assert.equal(validateAgainstSchema({ s: "abcd" }, schema).ok, true);
  assert.equal(validateAgainstSchema({ s: "abcde" }, schema).ok, false);
});

test("validateAgainstSchema: integer type", () => {
  assert.equal(validateAgainstSchema(5, { type: "integer" }).ok, true);
  assert.equal(validateAgainstSchema(5.5, { type: "integer" }).ok, false);
  assert.equal(validateAgainstSchema("5", { type: "integer" }).ok, false);
});

test("validateAgainstSchema: boolean type", () => {
  const schema = { type: "boolean" };
  assert.equal(validateAgainstSchema(true, schema).ok, true);
  assert.equal(validateAgainstSchema(false, schema).ok, true);
  assert.equal(validateAgainstSchema(1, schema).ok, false);
  assert.equal(validateAgainstSchema(0, schema).ok, false);
});

test("validateAgainstSchema: null type", () => {
  const schema = { type: "null" };
  assert.equal(validateAgainstSchema(null, schema).ok, true);
  assert.equal(validateAgainstSchema(undefined, schema).ok, false);
});

test("extractJson: raw JSON", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
});

test("extractJson: fenced JSON with language tag", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
});

test("extractJson: fenced JSON without language tag", () => {
  assert.deepEqual(extractJson('```\n[1,2]\n```'), [1, 2]);
});

test("extractJson: missing closing fence", () => {
  assert.deepEqual(extractJson('```json\n{"a":1}'), { a: 1 });
});

test("extractJson: non-JSON throws", () => {
  assert.throws(() => extractJson("not json at all"));
  assert.throws(() => extractJson("```json\n{bad}\n```"));
});

test("buildMessages: first request without system has 1 message", () => {
  const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
  const job = { prompt: "Ask for a", schema };
  const msgs = buildMessages(job, []);
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].role, "user");
  assert.ok(msgs[0].content.includes("Ask for a"));
  assert.ok(msgs[0].content.includes(JSON.stringify(schema, null, 2)));
});

test("buildMessages: first request with system has 2 messages", () => {
  const job = { prompt: "p", schema: { type: "object" }, system: "You are terse." };
  const msgs = buildMessages(job, []);
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, "system");
  assert.equal(msgs[0].content, "You are terse.");
  assert.equal(msgs[1].role, "user");
});

test("buildMessages: prior failure appends assistant + user pair", () => {
  const job = { prompt: "p", schema: { type: "object", required: ["a"], properties: { a: { type: "string" } } } };
  const failures = [{ output: "oops not json", error: "$: expected object, got undefined" }];
  const msgs = buildMessages(job, failures);
  assert.deepEqual(msgs.map((m) => m.role), ["user", "assistant", "user"]);
  assert.equal(msgs[1].content, "oops not json");
  assert.ok(msgs[2].content.includes("$: expected object, got undefined"));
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