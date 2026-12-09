# ECO Agriculture Workflow Engine

A dependency- and rules-aware engine for coordinating agricultural operations. It validates operation graphs, computes readiness from completed prerequisites and field conditions, and records versioned completions.

## Run locally

Requires Node.js 20 or newer. No third-party runtime dependencies are required.

```sh
npm ci
npm run lint
npm test
npm run build
npm start
```

The HTTP service listens on `http://127.0.0.1:4173`. Set `PORT` to change the port and `ECO_DATA_DIR` to change the JSON data directory (default: `.data/`).

## Define a field workflow

Create a directed acyclic graph of operations. `dependsOn` lists prerequisites; optional rules use measured soil moisture and weather:

```json
{
  "id": "spring-planting",
  "name": "Spring planting plan",
  "operations": [
    { "id": "prepare", "title": "Prepare beds" },
    {
      "id": "plant",
      "title": "Plant seed",
      "dependsOn": ["prepare"],
      "rules": {
        "minSoilMoisturePct": 30,
        "maxSoilMoisturePct": 60,
        "allowedWeather": ["clear", "cloudy"]
      }
    },
    { "id": "irrigate", "title": "Inspect irrigation", "dependsOn": ["plant"] }
  ]
}
```

Definitions must contain 1–250 uniquely identified operations, valid references, and no dependency cycles. Unknown rule or condition fields are rejected. Operations with unmet prerequisites or rules are `blocked`; eligible operations are `ready`; completed operations remain complete.

## HTTP API

- `GET /health` — service health
- `GET /workflows` — list persisted plans
- `POST /workflows` — validate and create a dependency graph
- `GET /workflows/:id` — retrieve the graph, readiness, version, and completion history
- `POST /workflows/:id/evaluate` — recompute readiness from `soilMoisturePct` (0–100) and `weather` (`clear`, `cloudy`, `rain`, or `wind`)
- `POST /workflows/:id/operations/:operationId/complete` — complete one ready operation

```sh
curl -X POST http://127.0.0.1:4173/workflows/spring-planting/operations/prepare/complete \
  -H "content-type: application/json" \
  -d '{"expectedVersion":0,"at":"2026-03-01T08:00:00Z"}'
```

Completion accepts optional `expectedVersion`, `conditions`, and ISO-8601 `at`. Stale versions and blocked operations return `409`; malformed graph/rule input is rejected.

## Design and scope

The graph, readiness rules, and completion operation live in a pure domain module. A small HTTP adapter persists the workflow collection as JSON using serialized, atomic file replacement. See [the architecture notes](docs/architecture.md) and [the interactive project guide](https://simoouahbighalinoa.github.io/eco-agriculture-workflow-engine/).

The service is a local workflow engine, not a crop prescription or automated farm controller. Users supply the field conditions that govern each evaluation.
