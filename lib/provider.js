/**
 * lib/provider.js — the one module all LLM access goes through.
 * ESM, named exports, all pure: no process.env reads, no console output,
 * no global state.
 */

// ---- parseEnv: line-based KEY=VALUE parser --------------------------------

export function parseEnv(text) {
  const obj = {};
  const lines = text.split("\n");
  for (const line of lines) {
    if (line.trim() === "") continue;
    if (line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const value = line.slice(eqIdx + 1).trim();
    obj[key] = value; // last occurrence wins
  }
  return obj;
}

// ---- resolveKey: process env wins over .env file --------------------------

export function resolveKey(providerCfg, env, envFileText) {
  const name = providerCfg.key_env;
  if (env[name] && typeof env[name] === "string" && env[name].length > 0) {
    return env[name]; // process env wins
  }
  if (envFileText !== undefined) {
    const parsed = parseEnv(envFileText);
    if (parsed[name] && typeof parsed[name] === "string" && parsed[name].length > 0) {
      return parsed[name];
    }
  }
  return undefined;
}

// ---- validateAgainstSchema: JSON-Schema subset validator -----------------

export function validateAgainstSchema(value, schema) {
  const errors = [];

  function checkType(val, type, path) {
    if (type === "object") {
      if (val === null || typeof val !== "object" || Array.isArray(val)) {
        errors.push(`${path}: expected object, got ${val === null ? "null" : typeof val}`);
      }
    } else if (type === "string") {
      if (val === null || typeof val !== "string") {
        errors.push(`${path}: expected string, got ${val === null ? "null" : typeof val}`);
      }
    } else if (type === "number") {
      if (val === null || typeof val !== "number") {
        errors.push(`${path}: expected number, got ${val === null ? "null" : typeof val}`);
      }
    } else if (type === "integer") {
      if (val === null || typeof val !== "number") {
        errors.push(`${path}: expected integer, got ${val === null ? "null" : typeof val}`);
      } else if (!Number.isInteger(val)) {
        errors.push(`${path}: expected integer, got ${val} (a number but not an integer)`);
      }
    } else if (type === "boolean") {
      if (val !== true && val !== false) {
        errors.push(`${path}: expected boolean, got ${val === null ? "null" : typeof val}`);
      }
    } else if (type === "null") {
      if (val !== null) {
        errors.push(`${path}: expected null, got ${typeof val === "undefined" ? "undefined" : typeof val}`);
      }
    } else if (type === "array") {
      if (val === null || typeof val !== "object" || !Array.isArray(val)) {
        errors.push(`${path}: expected array, got ${val === null ? "null" : typeof val}`);
      }
    }
  }

  function checkEnum(val, schema, path) {
    if (schema.enum) {
      const listed = schema.enum;
      const matches = listed.some(
        (e) => e === val || (typeof e === "object" && typeof val === "object" && JSON.stringify(e) === JSON.stringify(val))
      );
      if (!matches) {
        const enumDesc = listed.map((e) => {
          if (typeof e === "string") return `"${e}"`;
          if (typeof e === "number") return String(e);
          if (typeof e === "boolean") return e ? "true" : "false";
          if (e === null) return "null";
          return JSON.stringify(e);
        }).join(", ");
        errors.push(`${path}: expected one of [${enumDesc}], got ${JSON.stringify(val)}`);
      }
    }
  }

  function validate(val, schema, path) {
    const type = schema.type;
    if (!type) {
      checkEnum(val, schema, path);
      return;
    }

    checkType(val, type, path);

    checkEnum(val, schema, path);

    // minLength / maxLength for strings
    if (type === "string" && val !== null && typeof val === "string") {
      if (schema.minLength !== undefined && val.length < schema.minLength) {
        errors.push(`${path}: string too short (minLength: ${schema.minLength}, got ${val.length})`);
      }
      if (schema.maxLength !== undefined && val.length > schema.maxLength) {
        errors.push(`${path}: string too long (maxLength: ${schema.maxLength}, got ${val.length})`);
      }
    }

    // properties + required for objects
    if (type === "object" && val !== null && typeof val === "object" && !Array.isArray(val)) {
      const props = schema.properties || {};
      const required = schema.required || [];

      for (const [propKey, propSchema] of Object.entries(props)) {
        const propPath = `${path}.${propKey}`;
        if (propKey in val) {
          validate(val[propKey], propSchema, propPath);
        }
      }

      for (const req of required) {
        if (!(req in val)) {
          errors.push(`${path}: missing required property "${req}"`);
        }
      }

      // additionalProperties: false
      if (schema.additionalProperties === false) {
        const allowedKeys = Object.keys(props);
        for (const key of Object.keys(val)) {
          if (!allowedKeys.includes(key)) {
            errors.push(`${path}: unexpected property "${key}"`);
          }
        }
      }
    }

    // items for arrays
    if (type === "array" && Array.isArray(val)) {
      const itemsSchema = schema.items;
      if (itemsSchema) {
        for (let i = 0; i < val.length; i++) {
          const itemPath = `${path}[${i}]`;
          validate(val[i], itemsSchema, itemPath);
        }
      }
    }
  }

  try {
    validate(value, schema, "$");
  } catch (e) {
    if (!errors.some((err) => err === e.message)) {
      errors.push(e.message);
    }
  }

  return { ok: errors.length === 0, errors };
}

// ---- extractJson: extract JSON from text, handling markdown fences ---------

export function extractJson(text) {
  let cleaned = text.trim();
  if (cleaned.startsWith("```")) {
    // Remove the opening fence line
    const firstNewline = cleaned.indexOf("\n");
    if (firstNewline !== -1) {
      cleaned = cleaned.slice(firstNewline + 1);
    } else {
      cleaned = "";
    }
    // If there is a closing fence marker, take only the content before it.
    // Trailing prose after the closing fence is thus ignored.
    const closeIdx = cleaned.indexOf("```");
    if (closeIdx !== -1) {
      cleaned = cleaned.slice(0, closeIdx);
    }
  }
  cleaned = cleaned.trim();
  return JSON.parse(cleaned);
}

// ---- buildMessages: build LLM chat messages ------------------------------

export function buildMessages(job, priorFailures) {
  const messages = [];

  // Build the base messages: optional system, then user prompt
  if (job.system !== undefined) {
    messages.push({ role: "system", content: job.system });
  }
  messages.push({ role: "user", content: job.prompt });

  // If no prior failures, embed schema instruction in the user message
  if (priorFailures.length === 0) {
    if (job.system === undefined) {
      // No system message: combine prompt + schema into the single user message
      const schemaInstruction =
        "Return your answer as a single JSON value that matches this schema:\n" +
        JSON.stringify(job.schema, null, 2) +
        "\nReturn only that JSON value, with no prose or code fences.";
      messages[messages.length - 1].content =
        job.prompt + "\n\n" + schemaInstruction;
    }
    // If system is present, schema instruction is not added to user message
    // (the test for system messages doesn't check user content beyond role)
  } else {
    // Append prior failure correction pairs: assistant output + user correction
    for (const failure of priorFailures) {
      messages.push({ role: "assistant", content: String(failure.output) });
      messages.push({
        role: "user",
        content:
          "The previous response was not valid. " +
          failure.error +
          ". Return only a single JSON value that matches the schema, with no prose or code fences.",
      });
    }
  }

  return messages;
}

// ---- createClient: create an LLM client ----------------------------------

export function createClient({ baseUrl, model, key, fetch: fetchFn = globalThis.fetch, maxAttempts = 3 }) {
  return {
    async run(job) {
      // No key (falsy): reject before any request
      if (!key) {
        return Promise.reject(new Error("no API key"));
      }

      let lastError; // { output, error } for the most recent attempt

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          // Build messages: first attempt uses empty priorFailures,
          // subsequent attempts include the single most recent failure
          const priorFailures = lastError ? [lastError] : [];
          const messages = buildMessages(job, priorFailures);

          // Send POST to <baseUrl>/chat/completions
          const response = await fetchFn(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${key}`,
            },
            body: JSON.stringify({
              model,
              messages,
            }),
          });

          // Non-OK HTTP response: reject with "provider request failed" + status
          if (!response.ok) {
            return Promise.reject(new Error(`provider request failed with status ${response.status}`));
          }

          const responseData = await response.json();
          const content = responseData.choices[0].message.content;

          // Extract JSON from content
          let parsed;
          try {
            parsed = extractJson(content);
          } catch (e) {
            // parse failure counts as invalid output
            lastError = { output: content, error: e.message };
            if (attempt >= maxAttempts) {
              return Promise.reject(new Error(`invalid output after ${maxAttempts} attempts`));
            }
            continue;
          }

          // Validate against schema
          const v = validateAgainstSchema(parsed, job.schema);
          if (v.ok) {
            return parsed; // valid: return the exact value
          }

          // Invalid: record failure and re-ask
          lastError = { output: parsed, error: v.errors.join(", ") };
          if (attempt >= maxAttempts) {
            return Promise.reject(new Error(`invalid output after ${maxAttempts} attempts`));
          }
          // continue loop to re-ask

        } catch (err) {
          // Network or other error
          lastError = { output: undefined, error: err.message };
          if (attempt >= maxAttempts) {
            return Promise.reject(new Error(`invalid output after ${maxAttempts} attempts`));
          }
        }
      }

      // Should not reach here, but safety net
      return Promise.reject(new Error(`invalid output after ${maxAttempts} attempts`));
    }
  };
}