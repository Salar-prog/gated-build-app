#!/usr/bin/env node
// gated-build CLI entry. Parses argv, calls lib/gb.js with environment
// values, and prints. All behavior lives in lib/gb.js.
import { runInit, readStatus, stateDirFor, stateHomeFor } from "../lib/gb.js";

const USAGE = [
  "gated-build (gb)",
  "",
  "usage: gb <command>",
  "",
  "commands:",
  "  init    detect new / existing / in-progress and create build state",
  "  status  show the current phase and step",
].join("\n");

function main(argv) {
  const command = argv[2];
  if (command === undefined) {
    console.log(USAGE);
    return 0;
  }
  if (command !== "init" && command !== "status") {
    console.error(USAGE);
    return 1;
  }

  const stateHome = stateHomeFor(process.env, process.env.HOME ?? "");

  if (command === "init") {
    const result = runInit({ projectDir: process.cwd(), stateHome });
    if (!result.ok) {
      console.error("refused: " + result.refusal);
      return 1;
    }
    console.log("detected: " + result.detection);
    console.log("state: " + result.stateDir);
    return 0;
  }

  // status
  let status;
  try {
    status = readStatus(stateDirFor(process.cwd(), stateHome));
  } catch (err) {
    // state.json exists but is corrupt (store's "is not valid JSON").
    console.error(err.message);
    return 1;
  }
  if (status === null) {
    console.error("no build state for this project; run: gb init");
    return 1;
  }
  console.log("phase: " + status.phase);
  console.log("step: " + status.step);
  return 0;
}

process.exit(main(process.argv));
