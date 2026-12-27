// STEP 5 BASELINE: read-only test suite for state-store schema and `gb init` CLI
// These tests exercise the new behavior added by this step: `lib/state-store-spec.js`
// (spec module) and `bin/gb-init.js` (CLI script). The builder who follows must NOT
// edit, skip, delete or special-case these tests.
//
// Important: this baseline file includes tests for:
//   - lib/state-store-spec.js exports: stateSchema, stateJsonSchema, initSpec, validateInit, createState
//   - lib/state-store-spec.js validation logic (phase values, path-based conflicts, etc.)
//   - bin/gb-init.js CLI script behavior (arg parsing, one JSON output line, exit codes)
//
// This is a *sealed* baseline: the builder who follows must implement the behavior
// to make these tests pass, and must not edit them.

import test from "node:test";
import assert from "node:assert/strict";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

// ---- imports: lib/state-store-spec.js and bin/gb-init.js ----

let SPEC = null;
let CLI_SCRIPT = null;

// lazy-load the spec and CLI script once
async function loadSpecs() {
  if (SPEC) return SPEC;
  SPEC = await import(join(ROOT, "lib", "state-store-spec.js"));
  CLI_SCRIPT = join(ROOT, "bin", "gb-init.js");
  return SPEC;
}

// ---- spec module exports: stateSchema, stateJsonSchema, initSpec, validateInit, createState ----

test("spec exports: stateSchema is defined and valid (type: object)", async () => {
  const { stateSchema } = await loadSpecs();
  assert.equal(typeof stateSchema, "object");
  assert.equal(stateSchema.type, "object");
});

test("spec exports: stateJsonSchema is defined and valid (type: object)", async () => {
  const { stateJsonSchema } = await loadSpecs();
  assert.equal(typeof stateJsonSchema, "object");
  assert.equal(stateJsonSchema.type, "object");
});

test("spec exports: initSpec is defined and has allowedOptions", async () => {
  const { initSpec } = await loadSpecs();
  assert.equal(typeof initSpec, "object");
  assert.ok(Array.isArray(initSpec.allowedOptions));
});

test("spec exports: validateInit is a function", async () => {
  const { validateInit } = await loadSpecs();
  assert.equal(typeof validateInit, "function");
});

test("spec exports: createState is a function", async () => {
  const { createState } = await loadSpecs();
  assert.equal(typeof createState, "function");
});

// ---- stateSchema validation: version 1.x ----

test("validate: stateSchema version 1.x structure with correct types", async () => {
  const { stateSchema } = await loadSpecs();
  // Create a valid state 1.x object manually (not using createState to test the schema directly)
  const valid1 = {
    project: "/project",
    phase: "brief",
    step: 1,
    prompt: null,
    history: []
  };
  const validation = SPEC.validateAgainstSchema(valid1, stateSchema);
  assert.equal(validation.ok, true);
  assert.deepEqual(validation.errors, []);
});

test("validate: stateSchema version 1.x: project missing", async () => {
  const { stateSchema } = await loadSpecs();
  const invalid1 = {
    phase: "brief",
    step: 1,
    prompt: null,
    history: []
  };
  const validation = SPEC.validateAgainstSchema(invalid1, stateSchema);
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some((e) => e.includes("project")));
});

test("validate: stateSchema version 1.x: phase missing", async () => {
  const { stateSchema } = await loadSpecs();
  const invalid1 = {
    project: "/project",
    step: 1,
    prompt: null,
    history: []
  };
  const validation = SPEC.validateAgainstSchema(invalid1, stateSchema);
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some((e) => e.includes("phase")));
});

test("validate: stateSchema version 1.x: step missing", async () => {
  const { stateSchema } = await loadSpecs();
  const invalid1 = {
    project: "/project",
    phase: "brief",
    prompt: null,
    history: []
  };
  const validation = SPEC.validateAgainstSchema(invalid1, stateSchema);
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some((e) => e.includes("step")));
});

test("validate: stateSchema version 1.x: prompt type correct (string or null)", async () => {
  const { stateSchema } = await loadSpecs();
  const valid1 = {
    project: "/project",
    phase: "brief",
    step: 1,
    prompt: null,
    history: []
  };
  const validation1 = SPEC.validateAgainstSchema(valid1, stateSchema);
  assert.equal(validation1.ok, true);
  const invalid1 = {
    project: "/project",
    phase: "brief",
    step: 1,
    prompt: "some prompt",
    history: []
  };
  const validation2 = SPEC.validateAgainstSchema(invalid1, stateSchema);
  assert.equal(validation2.ok, true);
});

// ---- stateSchema validation: version 2.x ----

test("validate: stateSchema version 2.x includes timestamp and checksum", async () => {
  const { stateSchema } = await loadSpecs();
  const state2 = {
    project: "/project",
    phase: "brief",
    step: 1,
    prompt: null,
    history: [],
    timestamp: 1234567890,
    checksum: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  };
  const validation = SPEC.validateAgainstSchema(state2, stateSchema);
  assert.equal(validation.ok, true);
  assert.deepEqual(validation.errors, []);
});

test("validate: stateSchema version 2.x: timestamp missing", async () => {
  const { stateSchema } = await loadSpecs();
  const invalid2 = {
    project: "/project",
    phase: "brief",
    step: 1,
    prompt: null,
    history: [],
    checksum: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  };
  const validation = SPEC.validateAgainstSchema(invalid2, stateSchema);
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some((e) => e.includes("timestamp")));
});

test("validate: stateSchema version 2.x: checksum missing", async () => {
  const { stateSchema } = await loadSpecs();
  const invalid2 = {
    project: "/project",
    phase: "brief",
    step: 1,
    prompt: null,
    history: [],
    timestamp: 1234567890
  };
  const validation = SPEC.validateAgainstSchema(invalid2, stateSchema);
  assert.equal(validation.ok, false);
  assert.ok(validation.errors.some((e) => e.includes("checksum")));
});

// ---- createState: version 1.x and version 2.x ----

test("createState: version 1.x creates valid state structure", async () => {
  const { createState } = await loadSpecs();
  const state1 = createState("1.x");
  assert.equal(typeof state1.project, "string");
  assert.equal(typeof state1.phase, "string");
  assert.equal(typeof state1.step, "number");
  assert.ok(state1.prompt === null || typeof state1.prompt === "string");
  assert.ok(Array.isArray(state1.history));
});

test("createState: version 2.x creates valid state structure with timestamp and checksum", async () => {
  const { createState } = await loadSpecs();
  const state2 = createState("2.x");
  assert.equal(typeof state2.project, "string");
  assert.equal(typeof state2.phase, "string");
  assert.equal(typeof state2.step, "number");
  assert.ok(state2.prompt === null || typeof state2.prompt === "string");
  assert.ok(Array.isArray(state2.history));
  assert.equal(typeof state2.timestamp, "number");
  assert.equal(typeof state2.checksum, "string");
});

test("createState: unsupported version throws", async () => {
  const { createState } = await loadSpecs();
  assert.throws(() => createState("3.x"), /unsupported state version/);
});

// ---- initSpec validation: allowed options and types ----

test("initSpec: allowed options contains --project", async () => {
  const { initSpec } = await loadSpecs();
  const projectOpt = initSpec.allowedOptions.find((opt) => opt.key === "--project");
  assert.ok(projectOpt, "--project option should be in allowedOptions");
});

test("initSpec: allowed options contains --state-home", async () => {
  const { initSpec } = await loadSpecs();
  const stateHomeOpt = initSpec.allowedOptions.find((opt) => opt.key === "--state-home");
  assert.ok(stateHomeOpt, "--state-home option should be in allowedOptions");
});

test("initSpec: allowed options contains --phase", async () => {
  const { initSpec } = await loadSpecs();
  const phaseOpt = initSpec.allowedOptions.find((opt) => opt.key === "--phase");
  assert.ok(phaseOpt, "--phase option should be in allowedOptions");
});

test("initSpec: allowed options contains --step", async () => {
  const { initSpec } = await loadSpecs();
  const stepOpt = initSpec.allowedOptions.find((opt) => opt.key === "--step");
  assert.ok(stepOpt, "--step option should be in allowedOptions");
});

test("initSpec: allowed options contains --prompt", async () => {
  const { initSpec } = await loadSpecs();
  const promptOpt = initSpec.allowedOptions.find((opt) => opt.key === "--prompt");
  assert.ok(promptOpt, "--prompt option should be in allowedOptions");
});

// ---- initSpec validation: validateInit function behavior ----

test("validateInit: valid options pass validation", async () => {
  const { validateInit } = await loadSpecs();
  const validOpts = {
    "--project": "/project",
    "--state-home": "/state",
    "--phase": "gate",
    "--step": 5,
    "--prompt": "init"
  };
  const validation = validateInit(validOpts);
  assert.equal(validation.valid, true);
  assert.deepEqual(validation.errors, []);
});

test("validateInit: missing --project fails", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--state-home": "/state",
    "--phase": "gate",
    "--step": 5,
    "--prompt": "init"
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "--project must be an absolute path"));
});

test("validateInit: invalid --project (not absolute) fails", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--project": "relative/path",
    "--state-home": "/state",
    "--phase": "gate",
    "--step": 5,
    "--prompt": "init"
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "--project must be an absolute path"));
});

test("validateInit: --state-home inside project fails", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--project": "/project",
    "--state-home": "/project/subdir",
    "--phase": "gate",
    "--step": 5,
    "--prompt": "init"
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "--state-home cannot be inside the project"));
});

test("validateInit: invalid --phase value fails", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--project": "/project",
    "--state-home": "/state",
    "--phase": "unknown",
    "--step": 5,
    "--prompt": "init"
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "--phase must be one of: brief, gate, build"));
});

test("validateInit: invalid --step (too low) fails", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--project": "/project",
    "--state-home": "/state",
    "--phase": "gate",
    "--step": 0,
    "--prompt": "init"
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "--step must be between 1 and 9999 inclusive"));
});

test("validateInit: invalid --step (too high) fails", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--project": "/project",
    "--state-home": "/state",
    "--phase": "gate",
    "--step": 10000,
    "--prompt": "init"
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "--step must be between 1 and 9999 inclusive"));
});

test("validateInit: invalid --prompt type fails", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--project": "/project",
    "--state-home": "/state",
    "--phase": "gate",
    "--step": 5,
    "--prompt": 123
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "--prompt must be a string"));
});

test("validateInit: extra option not allowed", async () => {
  const { validateInit } = await loadSpecs();
  const invalidOpts = {
    "--project": "/project",
    "--state-home": "/state",
    "--phase": "gate",
    "--step": 5,
    "--prompt": "init",
    "--extra": "nope"
  };
  const validation = validateInit(invalidOpts);
  assert.equal(validation.valid, false);
  assert.ok(validation.errors.some((e) => e === "extra option not allowed"));
});

// ---- init CLI script: behavior specification ----

test("CLI script: runs without arguments and exits 0", async () => {
  const script = join(ROOT, "bin", "gb-init.js");
  const out = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.equal(out.status, 0, "script should exit 0 when run without arguments");
  assert.equal(typeof out.stdout, "string");
  assert.equal(typeof out.stderr, "string");
});

test("CLI script: outputs a single JSON line on success", async () => {
  const script = join(ROOT, "bin", "gb-init.js");
  const out = spawnSync(process.execPath, [script, "--project", "/project", "--state-home", "/state", "--phase", "gate", "--step", "1"], {
    encoding: "utf8",
  });
  assert.equal(out.status, 0);
  const lines = out.stdout.trim().split("\n");
  assert.equal(lines.length, 1, "script should output exactly one line");
  // The line should be valid JSON
  const parsed = JSON.parse(lines[0]);
  assert.equal(typeof parsed, "object");
});

test("CLI script: validation error leads to non-zero exit code and error message", async () => {
  const script = join(ROOT, "bin", "gb-init.js");
  const out = spawnSync(process.execPath, [script, "--project", "relative", "--phase", "gate"], { encoding: "utf8" });
  assert.equal(out.status, 1, "script should exit with 1 on validation failure");
  assert.ok(out.stderr.includes("error") || out.stderr.includes("error"), "stderr should contain error message");
});

test("CLI script: accepts --phase option", async () => {
  const script = join(ROOT, "bin", "gb-init.js");
  const out = spawnSync(process.execPath, [script, "--project", "/project", "--state-home", "/state", "--phase", "gate", "--step", "1"], {
    encoding: "utf8",
  });
  assert.equal(out.status, 0);
});

test("CLI script: accepts --step option", async () => {
  const script = join(ROOT, "bin", "gb-init.js");
  const out = spawnSync(process.execPath, [script, "--project", "/project", "--state-home", "/state", "--phase", "gate", "--step", "5"], {
    encoding: "utf8",
  });
  assert.equal(out.status, 0);
});

// ---- summary ----

// This baseline file covers:
//   1. spec module exports (stateSchema, stateJsonSchema, initSpec, validateInit, createState)
//   2. stateSchema validation (version 1.x and version 2.x shapes, missing/required fields)
//   3. createState (valid outputs, unsupported version throws)
//   4. initSpec validation (allowed options, error messages, success cases)
//   5. CLI script behavior (one JSON line output, exit codes, option parsing)
//
// If any of these behaviors fail, the builder must examine the actual
// implementation and correct it without editing this baseline file.
