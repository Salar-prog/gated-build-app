#!/usr/bin/env node
import { validateInit } from './lib/state-store-spec.js';

const argv = process.argv.slice(2);
const options = {};
let i = 0;

while (i < argv.length) {\n  const arg = argv[i];\n  if (arg === '--') {\n    i++;\n    break;\n  }\n  if (!arg.startsWith('--')) break;\n
  const equalsIndex = arg.indexOf('=');
  const key = equalsIndex !== -1 ? arg.substring(2, equalsIndex) : arg.substring(2);
  let value;
  if (equalsIndex !== -1) {\n    value = arg.substring(equalsIndex + 1);\n    i++;\n  } else {\n    value = argv[i + 1];\n    if (value && !value.startsWith('--')) {\n      i++;\n    } else {\n      value = true;\n    }\n  }\n  options[key] = value;
  i++;
}

const validation = validateInit(options);
if (!validation.valid) {\n  console.error('error:', validation.errors.join(' '));\n  process.exit(1);
}

console.log(JSON.stringify({ message: 'init successful' }));
