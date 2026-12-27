// gated-build logic. Plain functions, explicit arguments: no process.env
// reads, no console output. The CLI entry (bin/gb.js) passes environment
// values in and prints the results.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { basename, join, normalize, resolve, sep } from "node:path";
import { loadState, saveJsonFile, saveState } from "./state-store.js";

// Subfolders every state directory gets.
const STATE_SUBDIRS = ["briefs", "reports", "holdout", "sealed", "runs", "quarantine"];

// Manifest file names that mark an "existing" project.
const MANIFEST_NAMES = ["package.json", "pyproject.toml"];

// Defaults written by init, only when the file is missing.
const DEFAULT_CONFIG = {
  settings: { step_size: "smallest", manual_scope: "full" },
  timeout_seconds: 600,
  suites: { baseline: "", unit: "", integration: "", "e2e": "" },
  holdout: "",
};

// First 10 hex chars of the SHA-256 of the absolute project path string.
export function digest10(absPath) {
  return createHash("sha256").update(absPath).digest("hex").slice(0, 10);
}

// State directory: <state-home>/<project-folder-name>-<digest10(abs path)>.
// Both arguments must be absolute (the entry resolves them first).
export function stateDirFor(projectAbs, stateHome) {
  return join(stateHome, basename(projectAbs) + "-" + digest10(projectAbs));
}

// Expand a leading "~" against homeDir.
export function expandTilde(p, homeDir) {
  if (p === "~") return homeDir;
  if (p.startsWith("~/")) return join(homeDir, p.slice(2));
  return p;
}

// State home: env.GATED_BUILD_HOME (with "~" expanded against homeDir),
// or <homeDir>/.gated-build when unset/empty. env is passed in, never read.
export function stateHomeFor(env, homeDir) {
  const raw = env.GATED_BUILD_HOME;
  if (typeof raw === "string" && raw.length > 0) return expandTilde(raw, homeDir);
  return join(homeDir, ".gated-build");
}

// Refusal: the state home and the project must not overlap. Returns a reason
// string, or null when the layout is safe. Pure path logic — checked before
// anything is created on disk.
export function checkRefusal(projectAbs, stateHomeAbs) {
  const p = normalize(resolve(projectAbs));
  const h = normalize(resolve(stateHomeAbs));
  if (h === p) return "state home is the project folder itself";
  if (h.startsWith(p + sep)) return "state home is inside the project folder";
  if (p.startsWith(h + sep)) return "project folder is inside the state home";
  return null;
}

// Detection order: state.json in the state dir -> in-progress;
// a manifest file in the project -> existing; otherwise -> new.
export function detectInitState(projectAbs, stateDir) {
  if (existsSync(join(stateDir, "state.json"))) return "in-progress";
  for (const name of MANIFEST_NAMES) {
    if (existsSync(join(projectAbs, name))) return "existing";
  }
  return "new";
}

// Full init. Returns { ok: true, detection, stateDir } or
// { ok: false, refusal }. Creates the state home, the state dir with its
// six subfolders, and writes state.json / config.json / manifest.json only
// when missing (an in-progress init leaves everything byte-identical).
// All state-file writes go through the state store (lib/state-store.js);
// the "only when missing" guard is a plain existence check, so an
// in-progress init still writes nothing. Nothing is created when refused.
export function runInit({ projectDir, stateHome }) {
  const projectAbs = resolve(projectDir);
  const homeAbs = resolve(stateHome);
  const refusal = checkRefusal(projectAbs, homeAbs);
  if (refusal) return { ok: false, refusal };

  const stateDir = stateDirFor(projectAbs, homeAbs);
  const detection = detectInitState(projectAbs, stateDir);

  mkdirSync(homeAbs, { recursive: true });
  mkdirSync(stateDir, { recursive: true });
  for (const sub of STATE_SUBDIRS) mkdirSync(join(stateDir, sub), { recursive: true });

  if (!existsSync(join(stateDir, "state.json"))) {
    saveState(stateDir, {
      project: projectAbs,
      phase: "brief",
      step: 0,
      history: [],
      prompt: null,
    });
  }
  if (!existsSync(join(stateDir, "config.json"))) {
    saveJsonFile(stateDir, "config.json", DEFAULT_CONFIG);
  }
  if (!existsSync(join(stateDir, "manifest.json"))) {
    saveJsonFile(stateDir, "manifest.json", { files: {}, dirs: [] });
  }

  return { ok: true, detection, stateDir };
}

// Read state.json through the store; returns { phase, step } or null when
// there is no state. A corrupt (unparseable) state.json propagates the
// store's "is not valid JSON" error to the caller.
export function readState(stateDir) {
  return loadState(stateDir);
}

// Read state.json; returns { phase, step } or null when there is no state.
export function readStatus(stateDir) {
  try {
    const state = readState(stateDir);
    return { phase: state.phase, step: state.step };
  } catch (err) {
    if (err instanceof Error && /is missing$/.test(err.message)) return null;
    throw err;
  }
}
