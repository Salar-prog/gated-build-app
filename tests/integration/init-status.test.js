// Integration tests: the init -> status flows composed from lib/gb.js
// functions against real temp folders. The CLI (bin/gb.js) itself is
// covered by tests/e2e.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkRefusal, digest10, detectInitState, readStatus, runInit, stateDirFor,
} from "../../lib/gb.js";

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "gb-int-"));
  return { dir, proj: join(dir, "proj"), home: join(dir, "gbh") };
}

test("init then status: new project reaches phase brief, step 0", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const r = runInit({ projectDir: s.proj, stateHome: s.home });
    assert.equal(r.detection, "new");

    const status = readStatus(r.stateDir);
    assert.deepEqual(status, { phase: "brief", step: 0 });

    // state.json carries exactly the documented fields.
    const state = JSON.parse(readFileSync(join(r.stateDir, "state.json"), "utf8"));
    assert.equal(typeof state.project, "string");
    assert.equal(state.project, s.proj);
    assert.equal(typeof state.phase, "string");
    assert.equal(typeof state.step, "number");
    assert.ok(Array.isArray(state.history));
    assert.equal(state.prompt, null, "fresh state starts with no pending prompt");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("init then status: existing project (manifest) also starts at brief/0", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    writeFileSync(join(s.proj, "package.json"), "{}");
    const r = runInit({ projectDir: s.proj, stateHome: s.home });
    assert.equal(r.detection, "existing");
    assert.deepEqual(readStatus(r.stateDir), { phase: "brief", step: 0 });
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("repeated init is a full no-op: detection, dir and all files unchanged", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const first = runInit({ projectDir: s.proj, stateHome: s.home });
    const before = ["state.json", "config.json", "manifest.json"].map(
      (f) => readFileSync(join(first.stateDir, f)),
    );

    const second = runInit({ projectDir: s.proj, stateHome: s.home });
    assert.equal(second.detection, "in-progress");
    assert.equal(second.stateDir, first.stateDir);
    const after = ["state.json", "config.json", "manifest.json"].map(
      (f) => readFileSync(join(second.stateDir, f)),
    );
    for (let i = 0; i < before.length; i++) assert.equal(after[i].toString(), before[i].toString());
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("status without any init returns null (the CLI turns this into an error)", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    mkdirSync(s.home, { recursive: true });
    assert.equal(readStatus(stateDirFor(s.proj, s.home)), null);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("refusal is a pure path check that blocks every creation path", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const inside = join(s.proj, "inside");
    assert.ok(checkRefusal(s.proj, inside), "home inside project must refuse");
    const r = runInit({ projectDir: s.proj, stateHome: inside });
    assert.equal(r.ok, false);
    assert.ok(!existsSync(inside));

    const sub = join(s.proj, "sub");
    assert.ok(checkRefusal(sub, s.proj), "project inside home must refuse");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("state dir name is deterministic: folder name plus first 10 hex of sha256", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const expected = join(s.home, "proj-" + digest10(s.proj));
    const r = runInit({ projectDir: s.proj, stateHome: s.home });
    assert.equal(r.stateDir, expected);
    assert.ok(existsSync(expected));
    // Same project, different home: digest part is stable.
    const other = join(s.dir, "other-home");
    assert.equal(stateDirFor(s.proj, other), join(other, "proj-" + digest10(s.proj)));
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("detectInitState priority: state.json beats manifests", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    writeFileSync(join(s.proj, "pyproject.toml"), "");
    const stateDir = join(s.home, "proj-" + digest10(s.proj));
    mkdirSync(stateDir, { recursive: true });
    assert.equal(detectInitState(s.proj, stateDir), "existing");
    writeFileSync(join(stateDir, "state.json"), "{}");
    assert.equal(detectInitState(s.proj, stateDir), "in-progress");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});
