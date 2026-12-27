// Unit tests for lib/state-store.js: serialization, atomic writes,
// quarantine vaults, and crash simulation through a fake io object.
// No CLI involved; a crash is simulated by passing an io whose
// renameSync throws.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveState, loadState, saveJsonFile, loadJsonFile } from "../../lib/state-store.js";

const serialized = (o) => JSON.stringify(o, null, 2) + "\n";

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), "gb-unit-store-"));
  const sd = join(dir, "state");
  fs.mkdirSync(sd, { recursive: true });
  return { dir, sd, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// An fs-like object wrapping the real fs; crashOps lists the operation
// names that throw a `crash` error — used to simulate a crash at a
// specific point inside a save.
function fakeIo({ crashOps = [] } = {}) {
  const crash = () => {
    throw new Error("simulated crash");
  };
  return {
    writeFileSync: crashOps.includes("writeFileSync") ? crash : fs.writeFileSync,
    readFileSync: crashOps.includes("readFileSync") ? crash : fs.readFileSync,
    renameSync: crashOps.includes("renameSync") ? crash : fs.renameSync,
    existsSync: crashOps.includes("existsSync") ? crash : fs.existsSync,
    mkdirSync: crashOps.includes("mkdirSync") ? crash : fs.mkdirSync,
    readdirSync: crashOps.includes("readdirSync") ? crash : fs.readdirSync,
  };
}

test("saveState pins the byte format: JSON.stringify(x, null, 2) + newline", () => {
  const { sd, cleanup } = scratch();
  try {
    const state = { project: "/p", phase: "build", step: 1, prompt: "go", history: [1] };
    saveState(sd, state);
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(state));
  } finally {
    cleanup();
  }
});

test("saveState / loadState round-trips and leaves no .tmp behind", () => {
  const { sd, cleanup } = scratch();
  try {
    const state = { project: "/p", phase: "gate", step: 2, prompt: null, history: [] };
    saveState(sd, state);
    assert.deepEqual(loadState(sd), state);
    assert.equal(fs.existsSync(join(sd, "state.json.tmp")), false);
  } finally {
    cleanup();
  }
});

test("saving a brand-new file creates it and quarantines nothing", () => {
  const { sd, cleanup } = scratch();
  try {
    saveState(sd, { step: 0 });
    assert.deepEqual(fs.readdirSync(join(sd, "quarantine")), []);
  } finally {
    cleanup();
  }
});

test("an identical re-save is a complete no-op: bytes, mtime and vaults unchanged", () => {
  const { sd, cleanup } = scratch();
  try {
    const state = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
    saveState(sd, state);
    const before = readFileSync(join(sd, "state.json"));
    const beforeMtime = fs.statSync(join(sd, "state.json")).mtimeMs;
    saveState(sd, state);
    assert.deepEqual(readFileSync(join(sd, "state.json")), before);
    assert.equal(fs.statSync(join(sd, "state.json")).mtimeMs, beforeMtime,
      "identical re-save must not touch the file at all");
    assert.deepEqual(fs.readdirSync(join(sd, "quarantine")), []);
    assert.equal(fs.existsSync(join(sd, "state.json.tmp")), false);
  } finally {
    cleanup();
  }
});

test("a changed save quarantines the old bytes into ascending vaults", () => {
  const { sd, cleanup } = scratch();
  try {
    const v1 = { step: 0 };
    const v2 = { step: 1 };
    const v3 = { step: 2 };
    saveState(sd, v1);
    saveState(sd, v2);
    saveState(sd, v3);
    const q = join(sd, "quarantine");
    assert.deepEqual(fs.readdirSync(q).sort(), ["0001", "0002"]);
    assert.equal(readFileSync(join(q, "0001", "state.json"), "utf8"), serialized(v1));
    assert.equal(readFileSync(join(q, "0002", "state.json"), "utf8"), serialized(v2));
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(v3));
  } finally {
    cleanup();
  }
});

test("vault numbers are the lowest free sequence derived from existing vaults", () => {
  const { sd, cleanup } = scratch();
  try {
    const q = join(sd, "quarantine");
    saveState(sd, { step: 0 }); // new file: no vault yet
    fs.mkdirSync(join(q, "0001"), { recursive: true });
    fs.mkdirSync(join(q, "0003"), { recursive: true }); // 0002 was lost
    saveState(sd, { step: 1 }); // changed save → quarantines step:0
    assert.equal(readFileSync(join(q, "0002", "state.json"), "utf8"),
      JSON.stringify({ step: 0 }, null, 2) + "\n", "the free slot 0002 is reused first");
    saveState(sd, { step: 2 });
    assert.ok(fs.existsSync(join(q, "0004", "state.json")), "then it continues after 0003");
  } finally {
    cleanup();
  }
});

test("saveJsonFile / loadJsonFile cover the other state files", () => {
  const { sd, cleanup } = scratch();
  try {
    saveJsonFile(sd, "config.json", { timeout_seconds: 600 });
    assert.deepEqual(loadJsonFile(sd, "config.json"), { timeout_seconds: 600 });
    assert.equal(readFileSync(join(sd, "config.json"), "utf8"),
      serialized({ timeout_seconds: 600 }));
  } finally {
    cleanup();
  }
});

test("loadJsonFile / loadState on a missing file throw '<name> is missing'", () => {
  const { sd, cleanup } = scratch();
  try {
    assert.throws(() => loadState(sd), (err) => err.message === "state.json is missing");
    assert.throws(() => loadJsonFile(sd, "manifest.json"),
      (err) => err.message === "manifest.json is missing");
  } finally {
    cleanup();
  }
});

test("a corrupt or empty state file throws 'is not valid JSON'", () => {
  const { sd, cleanup } = scratch();
  try {
    fs.writeFileSync(join(sd, "state.json"), "{ oops");
    assert.throws(() => loadState(sd), /state\.json is not valid JSON/);
    fs.writeFileSync(join(sd, "state.json"), "");
    assert.throws(() => loadState(sd), /is not valid JSON/);
    fs.writeFileSync(join(sd, "manifest.json"), "not json at all");
    assert.throws(() => loadJsonFile(sd, "manifest.json"), /manifest\.json is not valid JSON/);
  } finally {
    cleanup();
  }
});

test("a crash at the rename step: the old version survives, the new one sits in .tmp", () => {
  const { sd, cleanup } = scratch();
  try {
    const oldState = { project: "/p", phase: "brief", step: 0, prompt: null, history: [] };
    const next = { project: "/p", phase: "build", step: 1, prompt: "p1", history: [] };
    saveState(sd, oldState);

    assert.throws(() => saveState(sd, next, fakeIo({ crashOps: ["renameSync"] })),
      /simulated crash/);
    // The real file is still exactly the old version.
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(oldState));
    // The new version is complete in the tmp file, ready for recovery.
    assert.equal(readFileSync(join(sd, "state.json.tmp"), "utf8"), serialized(next));
    // Nothing was quarantined by the failed save.
    assert.deepEqual(fs.readdirSync(join(sd, "quarantine")), []);
  } finally {
    cleanup();
  }
});

test("recovery: the next successful save renames, quarantines the old bytes, and clears .tmp", () => {
  const { sd, cleanup } = scratch();
  try {
    const oldState = { step: 0 };
    const next = { step: 1 };
    saveState(sd, oldState);
    // Crash mid-write (leaves .tmp with the new bytes, real file = old).
    assert.throws(() => saveState(sd, next, fakeIo({ crashOps: ["renameSync"] })),
      /simulated crash/);
    // A second crash attempt on the same data must recover identically:
    // the rename completes, the old version lands in vault 0001.
    saveState(sd, next);
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized(next));
    assert.equal(fs.existsSync(join(sd, "state.json.tmp")), false);
    assert.deepEqual(fs.readdirSync(join(sd, "quarantine")), ["0001"]);
    assert.equal(readFileSync(join(sd, "quarantine", "0001", "state.json"), "utf8"),
      serialized(oldState));
  } finally {
    cleanup();
  }
});

test("a crash at the tmp write leaves the old version and no vault either", () => {
  const { sd, cleanup } = scratch();
  try {
    saveState(sd, { step: 0 });
    assert.throws(() => saveState(sd, { step: 9 }, fakeIo({ crashOps: ["writeFileSync"] })),
      /simulated crash/);
    assert.equal(readFileSync(join(sd, "state.json"), "utf8"), serialized({ step: 0 }));
    assert.deepEqual(fs.readdirSync(join(sd, "quarantine")), []);
  } finally {
    cleanup();
  }
});

test("saveJsonFile crash simulation: crash before rename keeps the old file and no vault", () => {
  const { sd, cleanup } = scratch();
  try {
    saveJsonFile(sd, "config.json", { timeout_seconds: 600 });
    assert.throws(
      () => saveJsonFile(sd, "config.json", { timeout_seconds: 900 }, fakeIo({ crashOps: ["renameSync"] })),
      /simulated crash/,
    );
    assert.equal(readFileSync(join(sd, "config.json"), "utf8"), serialized({ timeout_seconds: 600 }));
    assert.deepEqual(fs.readdirSync(join(sd, "quarantine")), []);
  } finally {
    cleanup();
  }
});
