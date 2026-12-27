// End-to-end tests: spawn the real CLI (bin/gb.js) and check exit codes,
// stdout/stderr and filesystem effects. One process per scenario, in a
// temp project folder, with GATED_BUILD_HOME (or HOME) pointed at temp.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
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

test("[SMOKE] no arguments prints usage for every command and exits 0", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const r = run([], { cwd: s.proj });
    assert.equal(r.status, 0);
    assert.match(r.stdout, /init/);
    assert.match(r.stdout, /status/);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("unknown command prints usage to stderr and exits 1", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const r = run(["frob"], { cwd: s.proj });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /usage/);
    assert.match(r.stderr, /init/);
    assert.match(r.stderr, /status/);
    assert.equal(r.stdout, "");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("[SMOKE] init in an empty folder: detected new, layout created", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: s.gbh } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const lines = r.stdout.trim().split("\n");
    assert.equal(lines[0], "detected: new");
    const stateDir = stateDirFor(resolve(s.proj), s.gbh);
    for (const sub of ["briefs", "reports", "holdout", "sealed", "runs", "quarantine"]) {
      assert.ok(existsSync(join(stateDir, sub)), "missing " + sub);
    }
    for (const f of ["state.json", "config.json", "manifest.json"]) {
      assert.ok(existsSync(join(stateDir, f)), "missing " + f);
    }
    assert.equal(JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8")).phase, "brief");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("init with a manifest prints detected: existing", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    writeFileSync(join(s.proj, "package.json"), "{}");
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: s.gbh } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.stdout.trim().split("\n")[0], "detected: existing");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("second init prints detected: in-progress and rewrites nothing", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const env = { GATED_BUILD_HOME: s.gbh };
    assert.equal(run(["init"], { cwd: s.proj, env }).status, 0);
    const stateDir = stateDirFor(resolve(s.proj), s.gbh);
    const before = ["state.json", "config.json", "manifest.json"].map(
      (f) => readFileSync(join(stateDir, f)),
    );
    const r = run(["init"], { cwd: s.proj, env });
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim().split("\n")[0], "detected: in-progress");
    for (let i = 0; i < before.length; i++) {
      assert.equal(readFileSync(join(stateDir, ["state.json", "config.json", "manifest.json"][i])).toString(), before[i].toString());
    }
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("[SMOKE] status after init prints the exact phase and step lines", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const env = { GATED_BUILD_HOME: s.gbh };
    assert.equal(run(["init"], { cwd: s.proj, env }).status, 0);
    const r = run(["status"], { cwd: s.proj, env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const lines = r.stdout.trim().split("\n");
    assert.deepEqual(lines, ["phase: brief", "step: 0"]);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("status without state exits non-zero with 'no build state'", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.gbh);
    const r = run(["status"], { cwd: s.proj, env: { GATED_BUILD_HOME: s.gbh } });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /no build state/i);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("init refuses a state home inside the project and creates nothing", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const inside = join(s.proj, "inside");
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: inside } });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /refused/i);
    assert.ok(!existsSync(inside));
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("init refuses a project inside the state home", () => {
  const s = scratch();
  try {
    const sub = join(s.proj, "work");
    mkdirSync(sub, { recursive: true });
    const r = run(["init"], { cwd: sub, env: { GATED_BUILD_HOME: s.proj } });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /refused/i);
    assert.ok(!existsSync(stateDirFor(resolve(sub), s.proj)));
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("with GATED_BUILD_HOME unset, state lands under $HOME/.gated-build", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const home = join(s.dir, "home");
    mkdirSync(home);
    const r = run(["init"], { cwd: s.proj, env: { GATED_BUILD_HOME: undefined, HOME: home } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const stateDir = stateDirFor(resolve(s.proj), join(home, ".gated-build"));
    assert.ok(existsSync(stateDir));
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});
