/**
 * services/bob-bridge/validator.js
 *
 * Validates a CommandScript JSON against the movement and light rules in
 * specs/free-roam-spec.md and specs/free-roam-lights-spec.md.
 */

"use strict";

const MOTION = ["F", "B", "L", "R"];
const COMMANDS = [...MOTION, "S"];
const MAX_STEP_MS = 10000;
const MAX_TOTAL_MS = 30000;
const MAX_LIGHT_EVENTS = 60;
const MIN_LIGHT_GAP_MS = 100;
const LIGHT_KEYS = ["body", "canopy", "headlight", "taillight"];
const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
const isNonNegInt = (v) => Number.isInteger(v) && v >= 0;

function validateSteps(steps, errors) {
  let totalMs = 0;

  steps.forEach((step, i) => {
    if (!isObject(step)) {
      errors.push(`Step [${i}] must be an object`);
      return;
    }
    for (const k of Object.keys(step)) {
      if (k !== "command" && k !== "durationMs") {
        errors.push(`Step [${i}] has invalid key: "${k}"`);
      }
    }
    if (!COMMANDS.includes(step.command)) {
      errors.push(`Step [${i}] command must be one of F, B, L, R, S`);
    }
    if (!isNonNegInt(step.durationMs)) {
      errors.push(`Step [${i}] durationMs must be a non-negative integer`);
      return;
    }
    totalMs += step.durationMs;
    if (step.durationMs > MAX_STEP_MS) {
      errors.push(`Step [${i}] durationMs ${step.durationMs} exceeds max of ${MAX_STEP_MS} ms`);
    }
  });

  if (totalMs > MAX_TOTAL_MS) {
    errors.push(`Total script duration ${totalMs} ms exceeds max of ${MAX_TOTAL_MS} ms`);
  }

  // Stop rule: an S between consecutive motion steps, and S at the end
  for (let i = 0; i < steps.length - 1; i++) {
    if (steps[i] && steps[i + 1] && MOTION.includes(steps[i].command) && MOTION.includes(steps[i + 1].command)) {
      errors.push(`Consecutive motion steps [${i}] ("${steps[i].command}") and [${i + 1}] ("${steps[i + 1].command}") must be separated by an "S" stop`);
    }
  }
  const last = steps[steps.length - 1];
  if (last && (last.command !== "S" || last.durationMs !== 0)) {
    errors.push('The last step must be {"command": "S", "durationMs": 0}');
  }

  return totalMs;
}

function validateColour(col, context, errors) {
  if (typeof col !== "string") {
    errors.push(`${context} must be a string`);
  } else if (col !== "off" && col !== "default" && !/^#[0-9A-Fa-f]{6}$/.test(col)) {
    errors.push(`${context} "${col}" must be off, default, or #RRGGBB`);
  }
}

function validateLightEvent(ev, j, prevAtMs, totalMs, errors) {
  const at = `Light event [${j}]`;
  if (!isObject(ev)) {
    errors.push(`${at} must be an object`);
    return prevAtMs;
  }

  const keys = Object.keys(ev);
  if (!keys.includes("atMs")) errors.push(`${at} must have an "atMs" key`);
  for (const k of keys) {
    if (k !== "atMs" && !LIGHT_KEYS.includes(k)) errors.push(`${at} has invalid key: "${k}"`);
  }
  if (keys.length === 1 && keys[0] === "atMs") {
    errors.push(`${at} must have at least one of ${LIGHT_KEYS.join(", ")}`);
  }

  let atMs = prevAtMs;
  if (!isNonNegInt(ev.atMs)) {
    errors.push(`${at} "atMs" must be a non-negative integer`);
  } else {
    atMs = ev.atMs;
    if (atMs <= prevAtMs) {
      errors.push(`${at} "atMs" (${atMs}) must be strictly increasing`);
    } else if (j > 0 && atMs - prevAtMs < MIN_LIGHT_GAP_MS) {
      errors.push(`${at} "atMs" must be at least ${MIN_LIGHT_GAP_MS} ms apart from previous`);
    }
    if (atMs >= totalMs) {
      errors.push(`${at} "atMs" (${atMs}) must be less than total step duration (${totalMs} ms)`);
    }
  }

  if (ev.body !== undefined) {
    if (!Array.isArray(ev.body)) {
      validateColour(ev.body, `${at} "body"`, errors);
    } else if (ev.body.length !== 6) {
      errors.push(`${at} "body" array must have exactly 6 entries`);
    } else {
      ev.body.forEach((item, k) => {
        if (item !== "keep") validateColour(item, `${at} "body" array entry [${k}]`, errors);
      });
    }
  }
  if (ev.canopy !== undefined) validateColour(ev.canopy, `${at} "canopy"`, errors);
  for (const key of ["headlight", "taillight"]) {
    if (ev[key] !== undefined && !["on", "off", "default"].includes(ev[key])) {
      errors.push(`${at} "${key}" must be on, off, or default`);
    }
  }

  return atMs;
}

function validateLights(lights, totalMs, errors) {
  if (!Array.isArray(lights)) {
    errors.push('Key "lights" must be an array');
  } else if (lights.length > MAX_LIGHT_EVENTS) {
    errors.push(`Key "lights" array length ${lights.length} exceeds max of ${MAX_LIGHT_EVENTS}`);
  } else {
    let prevAtMs = -1;
    lights.forEach((ev, j) => {
      prevAtMs = validateLightEvent(ev, j, prevAtMs, totalMs, errors);
    });
  }
}

function validate(script) {
  if (!isObject(script)) {
    return { valid: false, errors: ["Script must be a JSON object"] };
  }

  const errors = [];

  for (const k of Object.keys(script)) {
    if (!["name", "description", "steps", "lights"].includes(k)) {
      errors.push(`Invalid top-level key: "${k}"`);
    }
  }
  for (const key of ["name", "description"]) {
    if (typeof script[key] !== "string" || script[key].trim() === "") {
      errors.push(`Key "${key}" must be a non-empty string`);
    }
  }

  if (!Array.isArray(script.steps) || script.steps.length === 0) {
    errors.push('Key "steps" must be a non-empty array');
    return { valid: false, errors };
  }

  const totalMs = validateSteps(script.steps, errors);
  if (script.lights !== undefined) validateLights(script.lights, totalMs, errors);

  return { valid: errors.length === 0, errors };
}

module.exports = { validate };
