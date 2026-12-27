// STEP 1 BASELINE — CLI skeleton: init / status / detection / state location.
// Written before the code exists. Read-only: make these pass by implementing
// the behavior; do not edit, skip, delete or special-case them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const ROOT = join(dirname(resolve(fileURLToPath(import.meta.url))), "..", "..");
const BIN = join(ROOT, "bin", "gb.js");

function digest10(absPath) {
  return createHash("sha256").update(absPath).digest("hex").slice(0, 10);
}

function stateDirFor(projectAbs, gbh) {
  return join(gbh, basename(projectAbs) + "-" + digest10(projectAbs));
}

function run(args, { cwd, env = {} } = {}) {
  const fullEnv = { ...process.env, ...env };
  for (const key of Object.keys(env)) if (env[key] === undefined) delete fullEnv[key];
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, env: fullEnv, encoding: "utf8" });
  return { status: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "gb-test-"));
  return { proj: join(dir, "proj"), gbh: join(dir, "gbh") };
}

function cleanup(dir) {
  rmSync(dir, { recursive: true, force: true });
}

test("init in an empty folder detects new and creates state", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  mkdirSync(s.proj);
  mkdirSync(s.gbh);
  try {
    const projAbs = resolve(s.proj);
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: s.gbh } });
    assert.equal(r.status, 0, "init must exit 0 (output: " + r.out + ")");
    assert.match(r.out, /^detected: new/m, "first output must be 'detected: new'");
    const stateDir = stateDirFor(projAbs, s.gbh);
    assert.ok(existsSync(stateDir), "state dir " + stateDir + " must exist");
    const state = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
    assert.equal(state.project, projAbs);
    assert.equal(state.phase, "brief");
    assert.equal(state.step, 0);
  } finally {
    cleanup(dir);
  }
});

test("init in a folder with a manifest detects existing", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  mkdirSync(s.proj);
  mkdirSync(s.gbh);
  writeFileSync(join(s.proj, "package.json"), "{}");
  try {
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: s.gbh } });
    assert.equal(r.status, 0, "output: " + r.out);
    assert.match(r.out, /^detected: existing/m);
    assert.ok(existsSync(stateDirFor(resolve(s.proj), s.gbh)));
  } finally {
    cleanup(dir);
  }
});

test("init with existing state detects in-progress and leaves state untouched", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  mkdirSync(s.proj);
  mkdirSync(s.gbh);
  writeFileSync(join(s.proj, "main.py"), "");
  try {
    const env = { GATED_BUILD_HOME: s.gbh };
    const first = run(["init"], { cwd: s.proj, env });
    assert.equal(first.status, 0, "first init output: " + first.out);
    const stateFile = join(stateDirFor(resolve(s.proj), s.gbh), "state.json");
    const before = readFileSync(stateFile, "utf8");
    const second = run(["init"], { cwd: s.proj, env });
    assert.equal(second.status, 0, "second init output: " + second.out);
    assert.match(second.out, /^detected: in-progress/m);
    assert.equal(readFileSync(stateFile, "utf8"), before, "in-progress init must not modify state.json");
  } finally {
    cleanup(dir);
  }
});

test("init refuses a state home inside the project", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  mkdirSync(s.proj);
  try {
    const inside = join(s.proj, "inside");
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: inside } });
    assert.notEqual(r.status, 0, "must exit non-zero");
    assert.match(r.out, /refused/i);
    assert.ok(!existsSync(inside), "nothing may be created inside the project");
  } finally {
    cleanup(dir);
  }
});

test("status prints phase and step after init", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  mkdirSync(s.proj);
  mkdirSync(s.gbh);
  try {
    const env = { GATED_BUILD_HOME: s.gbh };
    const init = run(["init"], { cwd: s.proj, env });
    assert.equal(init.status, 0, "init output: " + init.out);
    const r = run(["status"], { cwd: s.proj, env });
    assert.equal(r.status, 0, "status output: " + r.out);
    assert.match(r.out, /^phase: brief$/m);
    assert.match(r.out, /^step: 0$/m);
  } finally {
    cleanup(dir);
  }
});

test("status without state exits non-zero with a clear message", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  mkdirSync(s.proj);
  mkdirSync(s.gbh);
  try {
    const r = run(["status"], { cwd: s.proj, env: { GATED_BUILD_HOME: s.gbh } });
    assert.notEqual(r.status, 0);
    assert.match(r.out, /no build state/i);
  } finally {
    cleanup(dir);
  }
});

test("running with no arguments prints usage and exits 0", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  mkdirSync(s.proj);
  try {
    const r = run([], { cwd: s.proj });
    assert.equal(r.status, 0);
    assert.match(r.out, /init/);
    assert.match(r.out, /status/);
  } finally {
    cleanup(dir);
  }
});

test("state home defaults to $HOME/.gated-build when GATED_BUILD_HOME is unset", () => {
  const s = scratch();
  const dir = join(s.proj, "..");
  const home = join(dir, "home");
  mkdirSync(s.proj);
  mkdirSync(home);
  try {
    const env = { GATED_BUILD_HOME: undefined, HOME: home };
    const r = run(["init"], { cwd: s.proj, env });
    assert.equal(r.status, 0, "output: " + r.out);
    const stateDir = stateDirFor(resolve(s.proj), join(home, ".gated-build"));
    assert.ok(existsSync(stateDir), "state must land under $HOME/.gated-build");
  } finally {
    cleanup(dir);
  }
});
