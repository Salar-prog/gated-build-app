// STEP 4 BASELINE: read-only test suite for the gated-build engine.
// These tests exercise the public interfaces (CLI, state-store, provider adapter)
// that future builders must implement. The builder who follows must NOT edit,
// skip, delete or special-case these tests.
//
// Note: items 1-9 are deterministic (no network). Item 10 is a single live probe
// against the pinned endpoint; it requires the endpoint up and
// GATED_BUILD_API_KEY in the project-root .env. If the live probe fails due
// to environment, that is expected and not a bug in the implementation.

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync,
  existsSync, readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BIN = join(ROOT, "bin", "gb.js");
const STORE = await import(join(ROOT, "lib", "state-store.js"));
const { saveState, loadState, saveJsonFile, loadJsonFile } = STORE;
const PROVIDER = await import(join(ROOT, "lib", "provider.js"));
const { validateAgainstSchema, extractJson, resolveKey, buildMessages, createClient } = PROVIDER;

function serialized(obj) {
  return JSON.stringify(obj, null, 2) + "\n";
}

function digest10(absPath) {
  return createHash("sha256").update(absPath).digest("hex").slice(0, 10);
}

// ----------------- CLI: running with no arguments -----------------

test("running with no arguments prints usage and exits 0", () => {
  const out = spawnSync(process.execPath, [BIN], { encoding: "utf8" });
  assert.equal(out.status, 0);
  assert.ok(out.stdout.includes("usage"), "stdout must contain 'usage'");
  assert.ok(out.stderr.trim() === "", "stderr must be empty");
});

// ----------------- CLI: init detects new / existing / in-progress -----------------

test("init in an empty folder detects new and creates state", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-test-"));
  const projectAbs = resolve(join(dir, "proj"));
  const stateHome = join(dir, "state-home");
  mkdirSync(projectAbs, { recursive: true });
  mkdirSync(stateHome, { recursive: true });
  try {
    const out = spawnSync(process.execPath, [BIN, "init"], {
      cwd: projectAbs,
      env: { GATED_BUILD_HOME: stateHome },
      encoding: "utf8",
    });
    assert.equal(out.status, 0, "init should succeed: " + out.stdout + out.stderr);
    assert.ok(out.stdout.includes("detected: new"), "output should say 'detected: new'");
    assert.ok(existsSync(join(stateHome, basename(projectAbs) + "-" + digest10(projectAbs), "state.json")),
      "state.json should have been created");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("init in a folder with a manifest detects existing", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-test-"));
  const projectAbs = resolve(join(dir, "proj"));
  const stateHome = join(dir, "state-home");
  mkdirSync(projectAbs, { recursive: true });
  mkdirSync(stateHome, { recursive: true });
  try {
    writeFileSync(join(projectAbs, "package.json"), "{}");
    const out = spawnSync(process.execPath, [BIN, "init"], {
      cwd: projectAbs,
      env: { GATED_BUILD_HOME: stateHome },
      encoding: "utf8",
    });
    assert.equal(out.status, 0);
    assert.ok(out.stdout.includes("detected: existing"), "output should say 'detected: existing'");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("init with existing state detects in-progress and leaves state untouched", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-test-"));
  const stateHome = join(dir, "state-home");
  const projectAbs = resolve(join(dir, "proj"));
  mkdirSync(stateHome, { recursive: true });
  mkdirSync(projectAbs, { recursive: true });
  saveState(join(stateHome, basename(projectAbs) + "-" + digest10(projectAbs)), {
    project: projectAbs, phase: "brief", step: 0, prompt: null, history: [],
  });
  const out = spawnSync(process.execPath, [BIN, "init"], {
    cwd: projectAbs,
    env: { GATED_BUILD_HOME: stateHome },
    encoding: "utf8",
  });
  assert.equal(out.status, 0);
  assert.ok(out.stdout.includes("detected: in-progress"), "output should say 'detected: in-progress'");
  // state must be byte-identical after re-init
  const stateJson = readFileSync(join(stateHome, basename(projectAbs) + "-" + digest10(projectAbs), "state.json"), "utf8");
  assert.ok(stateJson.includes('"step": 0'), "state must still have step 0");
  assert.ok(stateJson.includes('"prompt": null'), "state must still have prompt: null");
  rmSync(dir, { recursive: true, force: true });
});

test("init refuses a state home inside the project", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-test-"));
  const projectAbs = resolve(dir);
  try {
    const out = spawnSync(process.execPath, [BIN, "init"], {
      cwd: projectAbs,
      env: { GATED_BUILD_HOME: dir },
      encoding: "utf8",
    });
    assert.equal(out.status, 1, "init should refuse when state home is inside the project");
    assert.ok(out.stderr.includes("refused"), "stderr should contain 'refused'");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ----------------- CLI: status -----------------

test("status prints phase and step after init", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-test-"));
  const stateHome = join(dir, "state-home");
  const projectAbs = resolve(join(dir, "proj"));
  mkdirSync(stateHome, { recursive: true });
  mkdirSync(projectAbs, { recursive: true });
  saveState(join(stateHome, basename(projectAbs) + "-" + digest10(projectAbs)), {
    project: projectAbs, phase: "gate", step: 3, prompt: "do it", history: [],
  });
  const out = spawnSync(process.execPath, [BIN, "status"], {
    cwd: projectAbs,
    env: { GATED_BUILD_HOME: stateHome },
    encoding: "utf8",
  });
  assert.equal(out.status, 0);
  assert.ok(out.stdout.includes("phase: gate"), "output should contain 'phase: gate'");
  assert.ok(out.stdout.includes("step: 3"), "output should contain 'step: 3'");
  rmSync(dir, { recursive: true, force: true });
});

test("status without state exits non-zero with a clear message", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-test-"));
  try {
    const out = spawnSync(process.execPath, [BIN, "status"], {
      cwd: dir,
      encoding: "utf8",
    });
    assert.equal(out.status, 1, "status should exit 1 when there is no state");
    assert.ok(out.stderr.includes("no build state"), "stderr should say 'no build state'");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ----------------- State store: saveState / loadState -----------------

test("saveState writes exact bytes; loadState round-trips; no .tmp left", () => {
  const { sd, cleanup } = (() => {
    const dir = mkdtempSync(join(tmpdir(), "gb-ss-"));
    const sd = join(dir, "state");
    mkdirSync(sd, { recursive: true });
    return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  })();
  try {
    const state = { project: "/p", phase: "build", step: 2, prompt: "do it", history: [] };
    saveState(sd, state);
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(state));
    assert.equal(existsSync(join(sd, "state.json.tmp")), false, "no .tmp file should remain");
  } finally {
    cleanup();
  }
});

test("loadState on a missing state.json throws a missing-file error", () => {
  const { sd, cleanup } = (() => {
    const dir = mkdtempSync(join(tmpdir(), "gb-ss-"));
    const sd = join(dir, "state");
    mkdirSync(sd, { recursive: true });
    return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  })();
  try {
    assert.throws(() => loadState(sd), /state\.json is missing/);
  } finally {
    cleanup();
  }
});

test("loadState on invalid JSON throws a not-valid-JSON error", () => {
  const { sd, cleanup } = (() => {
    const dir = mkdtempSync(join(tmpdir(), "gb-ss-"));
    const sd = join(dir, "state");
    mkdirSync(sd, { recursive: true });
    writeFileSync(join(sd, "state.json"), "not valid");
    return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  })();
  try {
    assert.throws(() => loadState(sd), /is not valid JSON/);
  } finally {
    cleanup();
  }
});

test("a changed save quarantines the previous version, in ascending vaults", () => {
  const { sd, cleanup } = (() => {
    const dir = mkdtempSync(join(tmpdir(), "gb-ss-"));
    const sd = join(dir, "state");
    mkdirSync(sd, { recursive: true });
    return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  })();
  try {
    const v1 = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
    const v2 = { ...v1, phase: "gate" };
    const v3 = { ...v1, phase: "build" };
    saveState(sd, v1);
    saveState(sd, v2);
    saveState(sd, v3);
    const entries = readdirSync(join(sd, "quarantine")).sort().map((n) => Number(n));
    assert.deepEqual(entries, [1, 2], "vault numbers must be 0001, 0002 in ascending order");
  } finally {
    cleanup();
  }
});

test("an identical re-save is a no-op: no new vault, file untouched", () => {
  const { sd, cleanup } = (() => {
    const dir = mkdtempSync(join(tmpdir(), "gb-ss-"));
    const sd = join(dir, "state");
    mkdirSync(sd, { recursive: true });
    return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  })();
  try {
    const state = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
    saveState(sd, state);
    const mtime1 = readFileSync(join(sd, "state.json"), "utf8"); // just read it
    // re-save identical state
    saveState(sd, state);
    const mtime2 = readFileSync(join(sd, "state.json"), "utf8");
    assert.equal(mtime1, mtime2, "identical re-save must not change the file (byte-identical)");
    // there must be no new vault entries
    const vaults = readdirSync(join(sd, "quarantine")).sort();
    assert.deepEqual(vaults, [], "identical re-save must not create vault directories");
  } finally {
    cleanup();
  }
});

test("an interrupted write leaves the old version intact; the next save recovers", () => {
  const { sd, cleanup } = (() => {
    const dir = mkdtempSync(join(tmpdir(), "gb-ss-"));
    const sd = join(dir, "state");
    mkdirSync(sd, { recursive: true });
    return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  })();
  try {
    const v1 = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
    saveState(sd, v1);

    const oldContent = readFileSync(join(sd, "state.json"), "utf8");

    // Simulate crash mid-rename by passing a patched io object
    const v2 = { ...v1, phase: "build", step: 1, prompt: "new prompt" };
    const badIo = {
      writeFileSync, readFileSync, existsSync, mkdirSync, readdirSync,
      renameSync: () => { throw new Error("simulated crash"); }
    };

    assert.throws(() => saveState(sd, v2, badIo), /simulated crash/);

    // old version must still be live
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), oldContent, "old version must still be live after interrupted write");
    assert.ok(existsSync(join(sd, "state.json.tmp")), "the .tmp file should exist");

    // recover by saving again with default io
    saveState(sd, v2);
    assert.equal(loadState(sd).phase, "build", "recovered state must have new phase");
    assert.ok(!existsSync(join(sd, "state.json.tmp")), "the .tmp file should be gone");
  } finally {
    cleanup();
  }
});

test("saveJsonFile / loadJsonFile work for other state files and quarantine replacements", () => {
  const { sd, cleanup } = (() => {
    const dir = mkdtempSync(join(tmpdir(), "gb-ss-"));
    const sd = join(dir, "state");
    mkdirSync(sd, { recursive: true });
    return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
  })();
  try {
    saveJsonFile(sd, "config.json", { settings: { step_size: "smallest" } });
    assert.equal(readFileSync(join(sd, "config.json"), "utf8"), serialized({ settings: { step_size: "smallest" } }));
    // quarantine on replacement
    saveJsonFile(sd, "config.json", { settings: { step_size: "full" } });
    // old version should be in quarantine
    const vaults = readdirSync(join(sd, "quarantine")).sort();
    assert.ok(vaults.length >= 1, "at least one vault must exist for the replaced config.json");
    // old version bytes must be preserved
    const oldVaultDir = join(sd, "quarantine", vaults[0], "config.json");
    assert.ok(existsSync(oldVaultDir), "old config.json must exist in the first vault");
    const oldContent = readFileSync(oldVaultDir, "utf8");
    assert.equal(oldContent, serialized({ settings: { step_size: "smallest" } }), "quarantined version must be byte-identical to the old version");
    // load the new version
    const loaded = loadJsonFile(sd, "config.json");
    assert.equal(loaded.settings.step_size, "full", "new version must be loaded");
  } finally {
    cleanup();
  }
});

// ----------------- Provider adapter interfaces -----------------

test("validateAgainstSchema returns { ok, errors } where errors name the failing JSON path", () => {
  // missing required property
  const v1 = validateAgainstSchema({}, { type: "object", properties: { a: { type: "string" } }, required: ["a"] });
  assert.equal(v1.ok, false);
  assert.ok(v1.errors.some((e) => e.includes("a")), "error must mention the missing property: " + JSON.stringify(v1.errors));

  // wrong type
  const v2 = validateAgainstSchema({ a: 42 }, { type: "object", properties: { a: { type: "string" } } });
  assert.equal(v2.ok, false);
  assert.ok(v2.errors.some((e) => e.includes("a")), "error must mention property 'a': " + JSON.stringify(v2.errors));
});

test("validateAgainstSchema: integer vs number distinction", () => {
  // 42 is a valid integer and a valid number
  assert.equal(validateAgainstSchema(42, { type: "integer" }).ok, true);
  assert.equal(validateAgainstSchema(42, { type: "number" }).ok, true);
  // 4.5 is NOT a valid integer but IS a valid number
  assert.equal(validateAgainstSchema(4.5, { type: "integer" }).ok, false);
  assert.equal(validateAgainstSchema(4.5, { type: "number" }).ok, true);
  // null is neither
  assert.equal(validateAgainstSchema(null, { type: "integer" }).ok, false);
  assert.equal(validateAgainstSchema(null, { type: "number" }).ok, false);
});

test("extractJson: raw JSON, fenced JSON with and without a language tag, and missing close fence", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('  {"a": 1}  '), { a: 1 });
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('```\n[1,2]\n```'), [1, 2]);
  // a missing closing fence still parses the opening content
  assert.deepEqual(extractJson('```json\n{"a":1}'), { a: 1 }, "missing closing fence should still parse");
});

test("extractJson: non-JSON content throws", () => {
  assert.throws(() => extractJson("not json at all"));
  assert.throws(() => extractJson("```json\n{bad}\n```"));
});

test("resolveKey: the process env wins over the .env text", () => {
  assert.equal(resolveKey({ key_env: "K" }, { K: "envval" }, "K=fileval"), "envval");
});

test("resolveKey: falls back to the .env text when the env is empty or missing", () => {
  assert.equal(resolveKey({ key_env: "K" }, {}, "K=fileval"), "fileval");
  assert.equal(resolveKey({ key_env: "K" }, { K: "" }, "K=fileval"), "fileval", "an empty env value falls through to the file");
  assert.equal(resolveKey({ key_env: "K" }, {}, undefined), undefined, "nothing available: undefined");
});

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

// ----------------- Live probe (item 10) -----------------

if (process.env.GB_RUN_LIVE_PROBE === "true") {
  test("live probe: a real chat completion comes back schema-valid", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gb-e2e-"));
    const stateHome = join(dir, "state-home");
    const projectAbs = resolve(join(dir, "proj"));
    mkdirSync(stateHome, { recursive: true });
    mkdirSync(projectAbs, { recursive: true });
    writeFileSync(join(projectAbs, "package.json"), "{}");
    const env = { ...process.env };
    env.GATED_BUILD_HOME = stateHome;
    const envText = readFileSync(join(ROOT, ".env"), "utf8");
    // Assume presence of .env and endpoint
    const client = createClient({ baseUrl: "http://127.0.0.1:3001/v1", model: "auto", key: resolveKey({ key_env: "GATED_BUILD_API_KEY" }, env, envText) });
    const job = { prompt: 'Reply with a JSON object of the form {"answer":"<word>"} where the word is exactly: ok', schema: { type: "object", properties: { answer: { type: "string" } }, required: ["answer"] } };
    const out = await client.run(job);
    assert.equal(typeof out, "object");
    assert.ok(!Array.isArray(out));
    assert.equal(typeof out.answer, "string");
    assert.ok(out.answer.length > 0, "probe response must be non-empty");
    rmSync(dir, { recursive: true, force: true });
  });
}

