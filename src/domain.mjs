const MAX_OPERATIONS = 250;
const weatherTypes = new Set(["clear", "cloudy", "rain", "wind"]);
const operationIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function text(value, field, maximum = 160) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new TypeError(`${field} must be a non-empty string of at most ${maximum} characters`);
  }
  return value.trim();
}

function validateRules(rules, operationId) {
  if (rules === undefined) return {};
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) {
    throw new TypeError(`rules for ${operationId} must be an object`);
  }
  const allowed = new Set(["minSoilMoisturePct", "maxSoilMoisturePct", "allowedWeather"]);
  const unknown = Object.keys(rules).filter((key) => !allowed.has(key));
  if (unknown.length) throw new TypeError(`unknown rules for ${operationId}: ${unknown.join(", ")}`);

  const result = {};
  for (const key of ["minSoilMoisturePct", "maxSoilMoisturePct"]) {
    if (rules[key] === undefined) continue;
    if (typeof rules[key] !== "number" || !Number.isFinite(rules[key]) || rules[key] < 0 || rules[key] > 100) {
      throw new RangeError(`${key} for ${operationId} must be from 0 to 100`);
    }
    result[key] = rules[key];
  }
  if (
    result.minSoilMoisturePct !== undefined &&
    result.maxSoilMoisturePct !== undefined &&
    result.minSoilMoisturePct > result.maxSoilMoisturePct
  ) {
    throw new RangeError(`minimum soil moisture exceeds maximum for ${operationId}`);
  }
  if (rules.allowedWeather !== undefined) {
    if (!Array.isArray(rules.allowedWeather) || rules.allowedWeather.length === 0) {
      throw new TypeError(`allowedWeather for ${operationId} must be a non-empty array`);
    }
    const values = [...new Set(rules.allowedWeather)];
    if (values.some((value) => !weatherTypes.has(value))) {
      throw new TypeError("allowedWeather values must be clear, cloudy, rain, or wind");
    }
    result.allowedWeather = values;
  }
  return result;
}

function normalizeConditions(conditions = {}) {
  if (!conditions || typeof conditions !== "object" || Array.isArray(conditions)) {
    throw new TypeError("conditions must be an object");
  }
  const unknown = Object.keys(conditions).filter((key) => !["soilMoisturePct", "weather"].includes(key));
  if (unknown.length) throw new TypeError(`unknown conditions: ${unknown.join(", ")}`);
  const result = {};
  if (conditions.soilMoisturePct !== undefined) {
    if (
      typeof conditions.soilMoisturePct !== "number" ||
      !Number.isFinite(conditions.soilMoisturePct) ||
      conditions.soilMoisturePct < 0 ||
      conditions.soilMoisturePct > 100
    ) {
      throw new RangeError("soilMoisturePct must be from 0 to 100");
    }
    result.soilMoisturePct = conditions.soilMoisturePct;
  }
  if (conditions.weather !== undefined) {
    if (!weatherTypes.has(conditions.weather)) {
      throw new TypeError("weather must be clear, cloudy, rain, or wind");
    }
    result.weather = conditions.weather;
  }
  return result;
}

function ruleFailures(rules, conditions) {
  const failures = [];
  if (rules.minSoilMoisturePct !== undefined) {
    if (conditions.soilMoisturePct === undefined) {
      failures.push("soilMoisturePct condition is required");
    } else if (conditions.soilMoisturePct < rules.minSoilMoisturePct) {
      failures.push(`soil moisture below ${rules.minSoilMoisturePct}%`);
    }
  }
  if (rules.maxSoilMoisturePct !== undefined) {
    if (conditions.soilMoisturePct === undefined) {
      failures.push("soilMoisturePct condition is required");
    } else if (conditions.soilMoisturePct > rules.maxSoilMoisturePct) {
      failures.push(`soil moisture above ${rules.maxSoilMoisturePct}%`);
    }
  }
  if (rules.allowedWeather) {
    if (conditions.weather === undefined) {
      failures.push("weather condition is required");
    } else if (!rules.allowedWeather.includes(conditions.weather)) {
      failures.push(`weather ${conditions.weather} is not permitted`);
    }
  }
  return failures;
}

function assertAcyclic(operations) {
  const byId = new Map(operations.map((operation) => [operation.id, operation]));
  for (const operation of operations) {
    for (const dependency of operation.dependsOn) {
      if (!byId.has(dependency)) throw new TypeError(`operation ${operation.id} depends on unknown operation ${dependency}`);
      if (dependency === operation.id) throw new TypeError(`operation ${operation.id} cannot depend on itself`);
    }
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) throw new TypeError(`workflow dependency cycle includes ${id}`);
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id).dependsOn) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  }
  for (const operation of operations) visit(operation.id);
}

export function createWorkflow(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("workflow must be an object");
  }
  if (!Array.isArray(input.operations) || input.operations.length === 0 || input.operations.length > MAX_OPERATIONS) {
    throw new RangeError(`workflow must contain between 1 and ${MAX_OPERATIONS} operations`);
  }
  const operations = input.operations.map((operation) => {
    if (!operation || typeof operation !== "object" || Array.isArray(operation)) {
      throw new TypeError("each operation must be an object");
    }
    const id = text(operation.id, "operation id", 80);
    if (!operationIdPattern.test(id)) throw new TypeError(`operation id ${id} contains unsupported characters`);
    if (operation.dependsOn !== undefined && !Array.isArray(operation.dependsOn)) {
      throw new TypeError(`dependsOn for ${id} must be an array`);
    }
    const dependsOn = [...new Set((operation.dependsOn ?? []).map((value) => text(value, `dependency of ${id}`, 80)))];
    return {
      id,
      title: text(operation.title, `title for ${id}`),
      dependsOn,
      rules: validateRules(operation.rules, id),
      status: "pending",
      blockedReasons: []
    };
  });
  if (new Set(operations.map((operation) => operation.id)).size !== operations.length) {
    throw new TypeError("operation ids must be unique");
  }
  assertAcyclic(operations);

  return evaluateWorkflow({
    id: text(input.id, "workflow id", 100),
    name: text(input.name, "workflow name"),
    version: 0,
    operations,
    history: []
  });
}

export function evaluateWorkflow(workflow, conditions = {}) {
  const normalized = normalizeConditions(conditions);
  const operations = workflow.operations.map((operation) => {
    if (operation.status === "completed") return operation;
    const waitingOn = operation.dependsOn.filter(
      (dependency) => !workflow.operations.some((item) => item.id === dependency && item.status === "completed")
    );
    const failures = ruleFailures(operation.rules, normalized);
    const blockedReasons = [];
    if (waitingOn.length) blockedReasons.push(`waiting on: ${waitingOn.join(", ")}`);
    blockedReasons.push(...failures);
    return {
      ...operation,
      status: blockedReasons.length ? "blocked" : "ready",
      blockedReasons
    };
  });
  return { ...workflow, operations, conditions: normalized };
}

export function completeOperation(workflow, operationId, options = {}) {
  const targetId = text(operationId, "operation id", 80);
  const expectedVersion = options.expectedVersion;
  if (expectedVersion !== undefined && expectedVersion !== workflow.version) {
    const error = new Error(`expected workflow version ${expectedVersion}, current version is ${workflow.version}`);
    error.statusCode = 409;
    throw error;
  }
  const evaluated = evaluateWorkflow(workflow, options.conditions ?? {});
  const target = evaluated.operations.find((operation) => operation.id === targetId);
  if (!target) {
    const error = new Error(`operation ${targetId} not found`);
    error.statusCode = 404;
    throw error;
  }
  if (target.status !== "ready") {
    const error = new Error(
      target.status === "completed"
        ? `operation ${targetId} is already complete`
        : `operation ${targetId} is blocked: ${target.blockedReasons.join("; ")}`
    );
    error.statusCode = 409;
    throw error;
  }
  if (workflow.version >= Number.MAX_SAFE_INTEGER) throw new RangeError("workflow version limit reached");
  const timestamp = new Date(options.at ?? Date.now()).toISOString();
  const version = workflow.version + 1;
  const operations = evaluated.operations.map((operation) => operation.id === targetId
    ? { ...operation, status: "completed", blockedReasons: [], completedAt: timestamp }
    : operation);
  const updated = {
    ...evaluated,
    version,
    operations,
    history: [...workflow.history, { event: "operation_completed", operationId: targetId, version, at: timestamp }]
  };
  return evaluateWorkflow(updated, options.conditions ?? {});
}
