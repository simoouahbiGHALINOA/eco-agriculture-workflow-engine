import test from "node:test";
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { createApp } from "../src/server.mjs";

test("workflow API evaluates dependencies, records completion, and persists the new version", async () => {
  const dataDirectory = path.resolve("data", "ag-workflow-api-check");
  const server = createApp({ dataDirectory });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const created = await fetch(`${baseUrl}/workflows`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: "api-plan",
        name: "API field plan",
        operations: [
          { id: "prepare", title: "Prepare field" },
          { id: "sow", title: "Sow seed", dependsOn: ["prepare"], rules: { minSoilMoisturePct: 25 } }
        ]
      })
    });
    assert.equal(created.status, 201);

    const complete = await fetch(`${baseUrl}/workflows/api-plan/operations/prepare/complete`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedVersion: 0, at: "2026-04-01T08:00:00Z" })
    });
    assert.equal(complete.status, 200);
    const updated = await complete.json();
    assert.equal(updated.version, 1);
    assert.equal(updated.operations.find((operation) => operation.id === "sow").status, "blocked");

    const evaluate = await fetch(`${baseUrl}/workflows/api-plan/evaluate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ soilMoisturePct: 38 })
    });
    assert.equal(evaluate.status, 200);
    assert.equal(
      (await evaluate.json()).operations.find((operation) => operation.id === "sow").status,
      "ready"
    );

    const saved = await fetch(`${baseUrl}/workflows/api-plan`);
    assert.equal((await saved.json()).version, 1);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await rm(dataDirectory, { recursive: true, force: true });
  }
});
