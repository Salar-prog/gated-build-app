import path from 'node:path';

export const stateSchema = {
  type: "object",\n  properties: {\n    project: { type: "string" },\n    phase: { type: "string", nullable: true },\n    step: { type: "number" },\n    prompt: { type: "string", nullable: true },\n    history: {\n      type: "array",\n      items: {\n        type: "object",\n        properties: {\n          phase: { type: "string" },\n          step: { type: "number" },\n          timestamp: { type: "number" },\n          reason: { type: "string" },\n        },\n        required: ["phase", "step", "timestamp", "reason"],\n      },\n    },\n    timestamp: { type: "number", nullable: true }, // Version 2.x\n    checksum: { type: "string", nullable: true }, // Version 2.x\n  },\n  required: ["project", "step", "history"],\n  additionalProperties: false, // Ensure no extra properties are allowed\n};

export const stateJsonSchema = {
  type: "object",\n  properties: {\n    settings: {\n      type: "object",\n      properties: {\n        step_size: { type: "string" },\n      },\n      required: ["step_size"],\n      additionalProperties: false,\n    },\n  },\n  additionalProperties: false,\n};

export const initSpec = {\n  allowedOptions: [\n    { key: "--project", type: "string", required: true },\n    { key: "--state-home", type: "string" },\n    { key: "--phase", type: "string", default: "gate", allowed: ["brief", "gate", "build"] },\n    { key: "--step", type: "number", default: 1 },\n    { key: "--prompt", type: "string" },\n    { key: "--history", type: "array" },\n  ],\n};

export function validateInit(options) {\n  const errors = [];\n
  // Validate --project is absolute path\n  if (!options["--project"] || !options["--project"].startsWith("/")) {\n    errors.push("--project must be an absolute path");\n  }\n
  // Validate --state-home not inside project\n  if (options["--state-home"] && options["--project"]) {\n    if (isSubpath(options["--project"], options["--state-home"])) {\n      errors.push("--state-home cannot be inside the project");\n    }\n  }\n
  // Validate --phase is one of allowed values\n  if (options["--phase"] && !["brief", "gate", "build"].includes(options["--phase"])) {\n    errors.push("--phase must be one of: brief, gate, build");\n  }\n
  // Validate --step is within range\n  if (options["--step"] != null && (typeof options["--step"] !== "number" || options["--step"] < 1 || options["--step"] > 9999)) {\n    errors.push("--step must be between 1 and 9999 inclusive");\n  }\n
  // Check for unknown options\n  const allowedKeys = initSpec.allowedOptions.map(opt => opt.key);\n  for (const key in options) {\n    if (!allowedKeys.includes(key)) {\n      errors.push(`unknown option: ${key}`);\n    }\n  }\n
  return { valid: errors.length === 0, errors };
}

export function createState(version) {\n  if (version.startsWith("2.")) {\n    return {\n      project: "",\n      step: 1,\n      history: [],\n      timestamp: Date.now(),\n      checksum: "",\n    };\n  } else if (version.startsWith("1.")) {\n    return {\n      project: "",\n      step: 1,\n      history: [],\n    };\n  }\n  throw new Error("unsupported state version");\n}

function isSubpath(fullPath, basePath) {\n  const relPath = path.relative(basePath, fullPath);\n  return !relPath.startsWith("..");
}
