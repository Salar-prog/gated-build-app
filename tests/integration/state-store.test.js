// Integration tests: the store (lib/state-store.js) composed with
// lib/gb.js init flows, against real temp folders. The crash simulation
// itself is unit-level (tests/unit/state-store.test.js); here the store
// is exercised end-to-end with the real filesystem.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadState, saveJsonFile, saveState } from "../../lib/state-store.js";
import { runInit } from "../../lib/gb.js";

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "gb-int-store-"));
  return { dir, proj: join(dir, "proj"), home: join(dir, "gbh") };
}

function loadConfig(stateDir) {
  return JSON.parse(readFileSync(join(stateDir, "config.json"), "utf8"));
}

test("a fresh init leaves an empty quarantine; in-progress re-init quarantines nothing", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const r = runInit({ projectDir: s.proj, stateHome: s.home });
    assert.equal(JSON.parse(readFileSync(join(r.stateDir, "state.json"), "utf8")).prompt, null,
      "fresh state carries prompt: null");
    assert.deepEqual(readdirSync(join(r.stateDir, "quarantine")), [],
      "creating brand-new files quarantines nothing");
    const re = runInit({ projectDir: s.proj, stateHome: s.home });
    assert.equal(re.detection, "in-progress");
    assert.deepEqual(readdirSync(join(re.stateDir, "quarantine")), []);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("init re-creates a missing config.json through the store (write-only-when-missing kept)", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const first = runInit({ projectDir: s.proj, stateHome: s.home });
    rmSync(join(first.stateDir, "config.json"));
    const second = runInit({ projectDir: s.proj, stateHome: s.home });
    assert.ok(existsSync(join(second.stateDir, "config.json")));
    assert.deepEqual(readdirSync(join(second.stateDir, "quarantine")), [],
      "re-creating a missing file quarantines nothing (no old version)");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("changing a state file through the store keeps the old bytes in a vault", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const r = runInit({ projectDir: s.proj, stateHome: s.home });
    const old = readFileSync(join(r.stateDir, "config.json"), "utf8");
    const changed = { ...loadConfig(r.stateDir), timeout_seconds: 900 };

    saveJsonFile(r.stateDir, "config.json", changed);
    assert.equal(readFileSync(join(r.stateDir, "config.json"), "utf8"),
      JSON.stringify(changed, null, 2) + "\n");
    assert.equal(
      readFileSync(join(r.stateDir, "quarantine", "0001", "config.json"), "utf8"),
      old,
      "the replaced config.json is kept byte-for-byte in vault 0001",
    );
    assert.equal(existsSync(join(r.stateDir, "config.json.tmp")), false);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test("resume contract: state saved via the store comes back on a fresh load", () => {
  const s = scratch();
  try {
    mkdirSync(s.proj, { recursive: true });
    const r = runInit({ projectDir: s.proj, stateHome: s.home });
    const resumed = { ...loadState(r.stateDir), phase: "gate", step: 3, prompt: "release step 4" };
    saveState(r.stateDir, resumed);
    const reloaded = loadState(r.stateDir);
    assert.equal(reloaded.phase, "gate");
    assert.equal(reloaded.step, 3);
    assert.equal(reloaded.prompt, "release step 4");
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});
