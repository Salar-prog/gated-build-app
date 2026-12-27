// End-to-end tests for step 2: the CLI against state created and
// mutated by the store. The e2e rules apply: spawn bin/gb.js only,
// never import lib/gb.js; the byte format is quoted inline because
// the store pins it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const ROOT = join(dirname(resolve(fileURLToPath(import.meta.url))), "..", "..");
const BIN = join(ROOT, "bin", "gb.js");

function digest10(absPath) {
  return createHash("sha256").update(absPath).digest("hex").slice(0, 10);
}

function stateDirFor(projectAbs, home) {
  return join(home, basename(projectAbs) + "-" + digest10(projectAbs));
}

// The store's pinned byte format, quoted (no lib import in e2e).
function serialized(obj) {
  return JSON.stringify(obj, null, 2) + "\n";
}

function run(args, { cwd, env = {} } = {}) {
  const fullEnv = { ...process.env, ...env };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete fullEnv[key];
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, env: fullEnv, encoding: "utf8" });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "gb-e2e-"));
  return { dir, proj: join(dir, "proj"), gbh: join(dir, "gbh") };
}

test("[SMOKE] fresh init: state.json carries prompt: null, pinned bytes, empty quarantine", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: s.gbh } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const stateDir = stateDirFor(resolve(s.proj), s.gbh);
    const state = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
    assert.equal(state.prompt, null);
    // Pinned byte format: the file is exactly the serialized state.
    assert.equal(
      readFileSync(join(stateDir, "state.json"), "utf8"),
      serialized(state),
      "state.json must be JSON.stringify(x, null, 2) + newline",
    );
    assert.ok(existsSync(join(stateDir, "quarantine")), "quarantine dir exists after init");
    assert.deepEqual(readdirSync(join(stateDir, "quarantine")), [],
      "no vaults after a fresh init");
    assert.equal(existsSync(join(stateDir, "state.json.tmp")), false);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("an in-progress re-init quarantines nothing (write-only-when-missing kept)", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const env = { GATED_BUILD_HOME: s.gbh };
    assert.equal(run(["init"], { cwd: s.proj, env }).status, 0);
    const r = run(["init"], { cwd: s.proj, env });
    assert.equal(r.stdout.trim().split("\n")[0], "detected: in-progress");
    assert.deepEqual(
      readdirSync(join(stateDirFor(resolve(s.proj), s.gbh), "quarantine")),
      [],
      "an in-progress init writes nothing, so nothing is quarantined",
    );
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("[SMOKE] resume: after a saved state change, status reports the same phase/step", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const env = { GATED_BUILD_HOME: s.gbh };
    assert.equal(run(["init"], { cwd: s.proj, env }).status, 0);
    const stateDir = stateDirFor(resolve(s.proj), s.gbh);
    // Simulate the engine saving a mid-build state (a later step will
    // do this through the store; the bytes are what the store writes).
    const before = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
    writeFileSync(join(stateDir, "state.json"),
      serialized({ ...before, phase: "gate", step: 3, prompt: "release step 4" }));

    const r = run(["status"], { cwd: s.proj, env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const lines = r.stdout.trim().split("\n");
    assert.deepEqual(lines, ["phase: gate", "step: 3"]);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("status with a corrupt state.json exits 1 with a not-valid-JSON message", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const env = { GATED_BUILD_HOME: s.gbh };
    assert.equal(run(["init"], { cwd: s.proj, env }).status, 0);
    writeFileSync(join(stateDirFor(resolve(s.proj), s.gbh), "state.json"), "{ torn");
    const r = run(["status"], { cwd: s.proj, env });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /state\.json is not valid JSON/);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});
