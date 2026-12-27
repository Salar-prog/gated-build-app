// STEP 5 BASELINE: state-store specification and CLI command
import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SPEC = await import(join(ROOT, "lib", "state-store-spec.js"));

// CLI script path
const CLI_SCRIPT = join(ROOT, "bin", "gb-init.js");

// ---- stateSchema validation ----
test("stateSchema requires project, step, history", () => {\n  const valid = { project: "/proj", step: 1, history: [] };\n  const invalid = { phase: "gate", prompt: "do it" };\n  const result = SPEC.validateAgainstSchema(invalid, SPEC.stateSchema);\n  assert.equal(result.valid, false);\n  assert.ok(result.errors.some(e => e.includes("project")));\n  assert.ok(result.errors.some(e => e.includes("step")));\n  assert.ok(result.errors.some(e => e.includes("history")));\n});

test("createState(version) throws on unknown version", () => {\n  assert.throws(() => SPEC.createState("3.x"), /unsupported state version/);\n});

// ---- initSpec validation ----
test("validateInit rejects unknown options", () => {\n  const result = SPEC.validateInit({ "--unknown": "value" });\n  assert.equal(result.valid, false);\n  assert.ok(result.errors.includes("unknown option: --unknown"));\n});

// ---- CLI script tests ----
test("CLI script outputs JSON on valid input", async () => {\n  const { exec } = await import("node:child_process");\n  const command = `${process.execPath} ${CLI_SCRIPT} --project /project --state-home /state --phase gate --step 1`;\n  const { stdout, stderr, code } = exec(command);\n  assert.equal(code, 0);\n  assert.equal(stderr, "");\n  assert.ok(stdout.startsWith("{\"message\":\"init successful\"}"));\n});
