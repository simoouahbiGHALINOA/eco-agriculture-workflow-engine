import { createServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { completeOperation, createWorkflow, evaluateWorkflow } from "./domain.mjs";
import { createJsonStore } from "./store.mjs";

const MAX_BODY_BYTES = 64 * 1024;

function send(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      const error = new RangeError("request body exceeds 64 KiB");
      error.statusCode = 413;
      throw error;
    }
  }
  try {
    const value = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError();
    return value;
  } catch {
    throw new TypeError("request body must be a JSON object");
  }
}

export function createApp({ dataDirectory = process.env.ECO_DATA_DIR ?? ".data" } = {}) {
  const store = createJsonStore(path.join(path.resolve(dataDirectory), "workflows.json"));

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, "http://localhost");
      if (request.method === "GET" && url.pathname === "/health") {
        return send(response, 200, { status: "ok", service: "eco-agriculture-workflow-engine" });
      }
      if (url.pathname === "/workflows" && request.method === "GET") {
        return send(response, 200, { records: await store.load() });
      }
      if (url.pathname === "/workflows" && request.method === "POST") {
        const workflow = createWorkflow(await readJson(request));
        const result = await store.transact((records) => {
          if (records.some((record) => record.id === workflow.id)) {
            return { status: 409, body: { error: "workflow id already exists" } };
          }
          records.push(workflow);
          return { status: 201, body: workflow };
        });
        return send(response, result.status, result.body);
      }

      const evaluateRoute = url.pathname.match(/^\/workflows\/([^/]+)\/evaluate$/);
      if (evaluateRoute && request.method === "POST") {
        const id = decodeURIComponent(evaluateRoute[1]);
        const conditions = await readJson(request);
        const result = await store.transact((records) => {
          const index = records.findIndex((record) => record.id === id);
          if (index < 0) return { status: 404, body: { error: "workflow not found" } };
          const updated = evaluateWorkflow(records[index], conditions);
          records[index] = updated;
          return { status: 200, body: updated };
        });
        return send(response, result.status, result.body);
      }

      const completeRoute = url.pathname.match(/^\/workflows\/([^/]+)\/operations\/([^/]+)\/complete$/);
      if (completeRoute && request.method === "POST") {
        const id = decodeURIComponent(completeRoute[1]);
        const operationId = decodeURIComponent(completeRoute[2]);
        const input = await readJson(request);
        const result = await store.transact((records) => {
          const index = records.findIndex((record) => record.id === id);
          if (index < 0) return { status: 404, body: { error: "workflow not found" } };
          const updated = completeOperation(records[index], operationId, input);
          records[index] = updated;
          return { status: 200, body: updated };
        });
        return send(response, result.status, result.body);
      }

      const workflowRoute = url.pathname.match(/^\/workflows\/([^/]+)$/);
      if (workflowRoute && request.method === "GET") {
        const id = decodeURIComponent(workflowRoute[1]);
        const workflow = (await store.load()).find((record) => record.id === id);
        return workflow
          ? send(response, 200, workflow)
          : send(response, 404, { error: "workflow not found" });
      }

      return send(response, 404, { error: "not found" });
    } catch (error) {
      const status = error.statusCode ?? (error instanceof RangeError ? 422 : 400);
      return send(response, status, { error: error.message });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 4173);
  createApp().listen(port, "127.0.0.1", () => {
    console.log(`eco-agriculture-workflow-engine listening on http://127.0.0.1:${port}`);
  });
}
