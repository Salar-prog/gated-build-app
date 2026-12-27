// Unit tests for the pure logic in lib/gb.js. Each test drives a single
// function directly with explicit arguments — no CLI, no process.env.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  digest10, stateDirFor, stateHomeFor, expandTilde, checkRefusal,
  detectInitState, runInit, readStatus,
} from "../../lib/gb.js";

function sha10(s) {
  return createHash("sha256").update(s).digest("hex").slice(0, 10);
}

test("digest10 is the first 10 hex chars of SHA-256 of the path string", () => {
  assert.equal(digest10("/home/x/myproj"), sha10("/home/x/myproj"));
  const d = digest10("/some/other/path");
  assert.match(d, /^[0-9a-f]{10}$/);
  assert.notEqual(digest10("/a/b"), digest10("/a/bc"));
});

test("stateDirFor is <home>/<folder-name>-<digest>", () => {
  const home = "/g/h";
  const proj = "/home/x/myproj";
  assert.equal(stateDirFor(proj, home), join(home, "myproj-" + sha10(proj)));
});

test("stateHomeFor honors GATED_BUILD_HOME, defaults to <home>/.gated-build", () => {
  assert.equal(stateHomeFor({ GATED_BUILD_HOME: "/custom" }, "/h"), "/custom");
  assert.equal(stateHomeFor({ GATED_BUILD_HOME: "" }, "/h"), join("/h", ".gated-build"));
  assert.equal(stateHomeFor({}, "/h"), join("/h", ".gated-build"));
  assert.equal(stateHomeFor({ HOME: "/ignored" }, "/h"), join("/h", ".gated-build"));
});

test("expandTilde expands ~ and ~/ against the home dir", () => {
  assert.equal(expandTilde("~", "/h"), "/h");
  assert.equal(expandTilde("~/gated", "/h"), join("/h", "gated"));
  assert.equal(expandTilde("/abs", "/h"), "/abs");
});

test("stateHomeFor expands ~ in GATED_BUILD_HOME", () => {
  assert.equal(stateHomeFor({ GATED_BUILD_HOME: "~/gb" }, "/h"), join("/h", "gb"));
});

test("checkRefusal allows separated folders, catches overlap and prefix traps", () => {
  assert.equal(checkRefusal("/p/proj", "/g/h"), null);
  assert.ok(checkRefusal("/p/proj", "/p/proj/state"), "home inside project");
  assert.ok(checkRefusal("/p/proj", "/p"), "project inside home");
  assert.ok(checkRefusal("/p/proj", "/p/proj"), "home is the project itself");
  // "/p/project" vs "/p/proj": string prefix but not a path prefix.
  assert.equal(checkRefusal("/p/project", "/p/proj"), null);
  // Relative inputs are normalized before comparing.
  assert.equal(checkRefusal("../proj", "./proj"), null);
});

test("detectInitState: state.json wins, then manifests, then new", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-unit-"));
  try {
    const proj = join(dir, "proj");
    const state = join(dir, "state");
    mkdirSync(proj, { recursive: true });
    mkdirSync(state, { recursive: true });

    assert.equal(detectInitState(proj, state), "new");
    writeFileSync(join(proj, "pyproject.toml"), "");
    assert.equal(detectInitState(proj, state), "existing");
    rmSync(join(proj, "pyproject.toml"));
    writeFileSync(join(proj, "package.json"), "{}");
    assert.equal(detectInitState(proj, state), "existing");
    rmSync(join(proj, "package.json"));
    writeFileSync(join(state, "state.json"), "{}");
    writeFileSync(join(proj, "package.json"), "{}");
    assert.equal(detectInitState(proj, state), "in-progress");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runInit on an empty project detects new and creates the full layout", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-unit-"));
  try {
    const proj = join(dir, "proj");
    const home = join(dir, "gbh");
    mkdirSync(proj, { recursive: true });

    const r = runInit({ projectDir: proj, stateHome: home });
    assert.equal(r.ok, true);
    assert.equal(r.detection, "new");

    const stateDir = r.stateDir;
    for (const sub of ["briefs", "reports", "holdout", "sealed", "runs", "quarantine"]) {
      assert.ok(existsSync(join(stateDir, sub)), "missing subfolder " + sub);
    }

    const state = JSON.parse(readFileSync(join(stateDir, "state.json"), "utf8"));
    assert.equal(state.project, proj);
    assert.equal(state.phase, "brief");
    assert.equal(state.step, 0);
    assert.deepEqual(state.history, []);
    assert.equal(state.prompt, null, "fresh state.json carries a prompt field");
    // The store pins the byte format of every state JSON file.
    assert.equal(
      readFileSync(join(stateDir, "state.json"), "utf8"),
      JSON.stringify(state, null, 2) + "\n",
    );

    const config = JSON.parse(readFileSync(join(stateDir, "config.json"), "utf8"));
    assert.deepEqual(config, {
      settings: { step_size: "smallest", manual_scope: "full" },
      timeout_seconds: 600,
      suites: { baseline: "", unit: "", integration: "", "e2e": "" },
      holdout: "",
    });

    const manifest = JSON.parse(readFileSync(join(stateDir, "manifest.json"), "utf8"));
    assert.deepEqual(manifest, { files: {}, dirs: [] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runInit on in-progress state leaves files byte-identical", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-unit-"));
  try {
    const proj = join(dir, "proj");
    const home = join(dir, "gbh");
    mkdirSync(proj, { recursive: true });

    const first = runInit({ projectDir: proj, stateHome: home });
    const files = ["state.json", "config.json", "manifest.json"].map(
      (f) => readFileSync(join(first.stateDir, f)),
    );

    const second = runInit({ projectDir: proj, stateHome: home });
    assert.equal(second.ok, true);
    assert.equal(second.detection, "in-progress");
    assert.equal(second.stateDir, first.stateDir);
    const after = ["state.json", "config.json", "manifest.json"].map(
      (f) => readFileSync(join(first.stateDir, f)),
    );
    for (let i = 0; i < files.length; i++) assert.equal(after[i].toString(), files[i].toString());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runInit refuses overlap and creates nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-unit-"));
  try {
    const proj = join(dir, "proj");
    const inside = join(proj, "state");
    mkdirSync(proj, { recursive: true });

    const r = runInit({ projectDir: proj, stateHome: inside });
    assert.equal(r.ok, false);
    assert.ok(typeof r.refusal === "string" && r.refusal.length > 0);
    assert.ok(!existsSync(inside), "refused init must not create anything");

    const r2 = runInit({ projectDir: join(proj, "sub"), stateHome: proj });
    assert.equal(r2.ok, false, "project inside state home must be refused");
    assert.ok(!existsSync(join(proj, "sub")), "refused init must not create anything");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runInit writes files only when missing", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-unit-"));
  try {
    const proj = join(dir, "proj");
    const home = join(dir, "gbh");
    mkdirSync(proj, { recursive: true });
    const first = runInit({ projectDir: proj, stateHome: home });
    const stateFile = join(first.stateDir, "state.json");
    writeFileSync(stateFile, '{"project":"x","phase":"gate","step":3,"history":[1]}');
    rmSync(join(first.stateDir, "config.json"));

    const second = runInit({ projectDir: proj, stateHome: home });
    assert.equal(second.detection, "in-progress");
    assert.equal(
      readFileSync(stateFile, "utf8"),
      '{"project":"x","phase":"gate","step":3,"history":[1]}',
      "pre-existing state.json must be kept",
    );
    assert.ok(existsSync(join(first.stateDir, "config.json")), "missing config.json is recreated");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readStatus returns { phase, step } or null without state", () => {
  const dir = mkdtempSync(join(tmpdir(), "gb-unit-"));
  try {
    assert.equal(readStatus(join(dir, "missing")), null);
    const state = join(dir, "state");
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, "state.json"),
      JSON.stringify({ project: "/p", phase: "gate", step: 4, history: [] }));
    assert.deepEqual(readStatus(state), { phase: "gate", step: 4 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
