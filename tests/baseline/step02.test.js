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
import * as realFs from "node:fs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BIN = join(ROOT, "bin", "gb.js");
const STORE = await import(join(ROOT, "lib", "state-store.js"));
const { saveState, loadState, saveJsonFile, loadJsonFile } = STORE;

function fresh(name) {
  const dir = mkdtempSync(join(tmpdir(), "gb-state-" + name + "-"));
  const sd = join(dir, "state");
  mkdirSync(sd, { recursive: true });
  return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// The module under test is responsible for serialization; the tests pin it.
function serialized(obj) {
  return JSON.stringify(obj, null, 2) + "\n";
}

function digest10(absPath) {
  return createHash("sha256").update(absPath).digest("hex").slice(0, 10);
}

test("saveState writes exact bytes; loadState round-trips; no .tmp left", () => {
  const { sd, cleanup } = fresh("roundtrip");
  try {
    const state = { project: "/p", phase: "build", step: 2, prompt: "do it", history: [] };
    saveState(sd, state);
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(state));
    assert.deepEqual(loadState(sd), state);
    assert.equal(existsSync(join(sd, "state.json.tmp")), false,
      "no .tmp file may remain after a successful save");
  } finally {
    cleanup();
  }
});

test("loadState on a missing state.json throws a missing-file error", () => {
  const { sd, cleanup } = fresh("missing");
  try {
    assert.throws(() => loadState(sd), /state\.json is missing/);
  } finally {
    cleanup();
  }
});

test("loadState on invalid JSON throws a not-valid-JSON error", () => {
  const { sd, cleanup } = fresh("invalid");
  try {
    writeFileSync(join(sd, "state.json"), "{ not json");
    assert.throws(() => loadState(sd), /not valid JSON/);
  } finally {
    cleanup();
  }
});

test("a changed save quarantines the previous version, in ascending vaults", () => {
  const { sd, cleanup } = fresh("vaults");
  try {
    const v1 = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
    const v2 = { project: "/p", phase: "build", step: 1, prompt: null, history: [] };
    const v3 = { project: "/p", phase: "gate", step: 1, prompt: null, history: [] };
    saveState(sd, v1);
    saveState(sd, v2);
    saveState(sd, v3);
    const q = join(sd, "quarantine");
    assert.deepEqual(readdirSync(q).sort(), ["0001", "0002"]);
    assert.equal(readFileSync(join(q, "0001", "state.json"), "utf8"), serialized(v1));
    assert.equal(readFileSync(join(q, "0002", "state.json"), "utf8"), serialized(v2));
  } finally {
    cleanup();
  }
});

test("an identical re-save is a no-op: no new vault, file untouched", () => {
  const { sd, cleanup } = fresh("noop");
  try {
    const state = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
    saveState(sd, state);
    saveState(sd, state);
    assert.deepEqual(readdirSync(join(sd, "quarantine")), [],
      "identical re-saves must not quarantine anything");
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(state));
  } finally {
    cleanup();
  }
});

test("an interrupted write leaves the old version intact; the next save recovers", () => {
  const { sd, cleanup } = fresh("crash");
  const old = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
  const next = { project: "/p", phase: "build", step: 1, prompt: "p1", history: [] };
  saveState(sd, old);
  try {
    // Simulate a crash between the tmp write and the rename.
    const io = {
      writeFileSync: realFs.writeFileSync,
      existsSync: realFs.existsSync,
      mkdirSync: realFs.mkdirSync,
      readdirSync: realFs.readdirSync,
      readFileSync: realFs.readFileSync,
      renameSync: () => { throw new Error("simulated crash"); },
    };
    assert.throws(() => saveState(sd, next, io), /simulated crash/);
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(old),
      "old version must survive the crash");
    assert.equal(readFileSync(join(sd, "state.json.tmp"), "utf8"), serialized(next),
      "the new version must sit in the .tmp file");

    // Recovery: the next successful save finishes the job.
    saveState(sd, next);
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(next));
    assert.equal(existsSync(join(sd, "state.json.tmp")), false);
    assert.deepEqual(readdirSync(join(sd, "quarantine")), ["0001"]);
  } finally {
    cleanup();
  }
});

test("saveJsonFile / loadJsonFile work for other state files and quarantine replacements", () => {
  const { sd, cleanup } = fresh("jsonfile");
  try {
    saveJsonFile(sd, "config.json", { timeout_seconds: 600 });
    assert.deepEqual(loadJsonFile(sd, "config.json"), { timeout_seconds: 600 });
    saveJsonFile(sd, "config.json", { timeout_seconds: 900 });
    assert.deepEqual(loadJsonFile(sd, "config.json"), { timeout_seconds: 900 });
    const old = join(sd, "quarantine", "0001", "config.json");
    assert.equal(readFileSync(old, "utf8"),
      JSON.stringify({ timeout_seconds: 600 }, null, 2) + "\n");
    assert.throws(() => loadJsonFile(sd, "manifest.json"), /manifest\.json is missing/);
  } finally {
    cleanup();
  }
});

test("reopening state resumes the same step and prompt across processes (CLI e2e)", () => {
  const { dir, cleanup } = fresh("resume");
  try {
    const proj = join(dir, "proj");
    const gbh = join(dir, "gbh");
    mkdirSync(proj, { recursive: true });
    const env = { ...process.env, GATED_BUILD_HOME: gbh };
    const out0 = spawnSync(process.execPath, [BIN, "init"], { cwd: proj, env, encoding: "utf8" });
    assert.equal(out0.status, 0, "init: " + out0.stdout + out0.stderr);
    const stateDir = join(gbh, basename(proj) + "-" + digest10(resolve(proj)));
    const state = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
    assert.equal(state.prompt, null, "fresh state carries a prompt field");

    // Simulate a mid-build crash after step 3's prompt was saved.
    const resumed = { ...state, phase: "gate", step: 3, prompt: "release step 4" };
    writeFileSync(join(stateDir, "state.json"), serialized(resumed));

    const out1 = spawnSync(process.execPath, [BIN, "status"], { cwd: proj, env, encoding: "utf8" });
    assert.equal(out1.status, 0, "status: " + out1.stdout + out1.stderr);
    assert.match(out1.stdout, /phase: gate/);
    assert.match(out1.stdout, /step: 3/);
  } finally {
    cleanup();
  }
});
