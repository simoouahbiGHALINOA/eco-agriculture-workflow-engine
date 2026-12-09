import test from "node:test";
import assert from "node:assert/strict";
import { completeOperation, createWorkflow, evaluateWorkflow } from "../src/domain.mjs";

function plantingWorkflow() {
  return createWorkflow({
    id: "spring-planting",
    name: "Spring planting plan",
    operations: [
      { id: "prepare", title: "Prepare beds" },
      {
        id: "plant",
        title: "Plant seed",
        dependsOn: ["prepare"],
        rules: { minSoilMoisturePct: 30, maxSoilMoisturePct: 60, allowedWeather: ["clear", "cloudy"] }
      },
      { id: "irrigate", title: "Inspect irrigation", dependsOn: ["plant"] }
    ]
  });
}

test("workflow readiness combines dependency completion and field-condition rules", () => {
  const workflow = plantingWorkflow();
  assert.equal(workflow.operations.find((operation) => operation.id === "prepare").status, "ready");
  assert.equal(workflow.operations.find((operation) => operation.id === "plant").status, "blocked");

  const evaluated = evaluateWorkflow(workflow, { soilMoisturePct: 42, weather: "clear" });
  const plant = evaluated.operations.find((operation) => operation.id === "plant");
  assert.equal(plant.status, "blocked");
  assert.deepEqual(plant.blockedReasons, ["waiting on: prepare"]);
  assert.equal(evaluated.operations.find((operation) => operation.id === "prepare").status, "ready");
});

test("completing an operation unlocks eligible dependents in order", () => {
  const workflow = plantingWorkflow();
  const conditions = { soilMoisturePct: 42, weather: "clear" };
  const prepared = completeOperation(workflow, "prepare", { conditions, at: "2026-03-01T08:00:00Z" });
  const planted = completeOperation(prepared, "plant", {
    conditions,
    expectedVersion: 1,
    at: "2026-03-01T09:00:00Z"
  });

  assert.equal(prepared.operations.find((operation) => operation.id === "plant").status, "ready");
  assert.equal(planted.operations.find((operation) => operation.id === "irrigate").status, "ready");
  assert.equal(planted.version, 2);
  assert.deepEqual(planted.history.map((entry) => entry.operationId), ["prepare", "plant"]);
});

test("rules block unsafe conditions and workflow definitions reject broken graphs", () => {
  const workflow = plantingWorkflow();
  const dry = evaluateWorkflow(workflow, { soilMoisturePct: 12, weather: "clear" });
  const plant = dry.operations.find((operation) => operation.id === "plant");
  assert.equal(plant.status, "blocked");
  assert.ok(plant.blockedReasons.includes("soil moisture below 30%"));

  assert.throws(() => createWorkflow({
    id: "cycle",
    name: "Cycle",
    operations: [
      { id: "a", title: "A", dependsOn: ["b"] },
      { id: "b", title: "B", dependsOn: ["a"] }
    ]
  }), /cycle/);
  assert.throws(() => createWorkflow({
    id: "missing",
    name: "Missing dependency",
    operations: [{ id: "a", title: "A", dependsOn: ["unknown"] }]
  }), /unknown operation/);
});

test("blocked and stale completions are rejected without changing the prior workflow", () => {
  const workflow = plantingWorkflow();
  assert.throws(() => completeOperation(workflow, "plant"), (error) => error.statusCode === 409);

  const prepared = completeOperation(workflow, "prepare", { at: "2026-03-01T08:00:00Z" });
  assert.throws(
    () => completeOperation(prepared, "plant", {
      expectedVersion: 0,
      conditions: { soilMoisturePct: 40, weather: "clear" }
    }),
    (error) => error.statusCode === 409
  );
  assert.equal(workflow.version, 0);
});
