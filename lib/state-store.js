// gated-build state store. The ONLY place that reads or writes the state
// JSON files (state.json, config.json, manifest.json, ...).
//
// Guarantees, all deterministic (no timestamps anywhere):
//   * serialization is pinned: JSON.stringify(data, null, 2) + "\n";
//   * a write is atomic: new bytes go to <name>.tmp in the state dir,
//     then renameSync moves it over <name> — a crash mid-write always
//     leaves either the old or the new version, never a torn file;
//   * every replaced version is kept, never deleted: when the new bytes
//     differ from the current file, the current bytes are copied AFTER
//     the rename into <stateDir>/quarantine/<vault>/<name> where
//     <vault> is the lowest free zero-padded four-digit sequence
//     (0001, 0002, ...) derived from the existing vault directory names;
//   * an identical re-save is a complete no-op: no write, no vault.
//
// Every function takes an fs-like `io` object as its LAST argument
// (writeFileSync, readFileSync, renameSync, existsSync, mkdirSync,
// readdirSync; default: node:fs) so tests can pass a fake io and
// simulate a crash (for example a renameSync that throws) without
// touching the real filesystem.
import { writeFileSync, readFileSync, renameSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_IO = { writeFileSync, readFileSync, renameSync, existsSync, mkdirSync, readdirSync };

// Pinned byte format for every state JSON file.
function serialize(data) {
  return JSON.stringify(data, null, 2) + "\n";
}

// Persist state.json atomically (the store's general write, pinned to
// the state file name).
export function saveState(stateDir, state, io = DEFAULT_IO) {
  return saveJsonFile(stateDir, "state.json", state, io);
}

// Load and parse state.json.
export function loadState(stateDir) {
  return loadJsonFile(stateDir, "state.json");
}

// Persist any state file <name> atomically, quarantining the replaced
// bytes under <stateDir>/quarantine/ (see module docs). The optional
// last argument `io` is an fs-like object; default node:fs.
export function saveJsonFile(stateDir, name, data, io = DEFAULT_IO) {
  const filePath = join(stateDir, name);
  const next = serialize(data);

  // The old version, as raw bytes, so the quarantine copy is a byte-
  // for-byte copy (null when the file did not exist yet).
  const oldBytes = io.existsSync(filePath) ? io.readFileSync(filePath) : null;

  // Identical bytes: do nothing at all — no write, no vault.
  if (oldBytes !== null && oldBytes.toString("utf8") === next) return;

  // The quarantine directory is part of the state layout: keep it in
  // place on every real save (recursive mkdir is a no-op when it
  // already exists, so identical re-saves above stay touch-free).
  const quarantine = join(stateDir, "quarantine");
  io.mkdirSync(quarantine, { recursive: true });
  // 1. New bytes to the tmp file, in the same directory ...
  io.writeFileSync(join(stateDir, name + ".tmp"), next);
  // 2. ... then the atomic rename over the real file.
  io.renameSync(join(stateDir, name + ".tmp"), filePath);
  // 3. Only after the rename has completed: keep the replaced version
  //    in the lowest free vault. No old bytes (new file) → no vault.
  if (oldBytes !== null) {
    const vault = nextVaultName(quarantine, io);
    io.mkdirSync(join(quarantine, vault), { recursive: true });
    io.writeFileSync(join(quarantine, vault, name), oldBytes);
  }
}

// Lowest free zero-padded four-digit vault name, derived from the
// existing vault directory names (0001, 0002, ...) — never from the
// clock.
function nextVaultName(quarantineDir, io) {
  let names = [];
  try {
    names = io.readdirSync(quarantineDir);
  } catch {
    names = []; // quarantine dir does not exist yet
  }
  const taken = new Set(
    names.filter((n) => /^\d{4}$/.test(n)).map((n) => parseInt(n, 10)),
  );
  let vault = 1;
  while (taken.has(vault)) vault++;
  return String(vault).padStart(4, "0");
}

// Load and parse a state file <name>.
export function loadJsonFile(stateDir, name) {
  const filePath = join(stateDir, name);
  if (!existsSync(filePath)) throw new Error(name + " is missing");
  const raw = readFileSync(filePath, "utf8");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(name + " is not valid JSON");
  }
}
