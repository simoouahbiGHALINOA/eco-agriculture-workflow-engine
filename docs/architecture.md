# Agriculture operations workflow architecture

## Engine flow

```text
workflow definition
      |
      v
validate identifiers, dependencies, cycles, and rules
      |
      v
evaluate(workflow, field conditions) -------> ready / blocked operations
      |
      v
complete(ready operation, expected version)
      |
      +----> append completion event and unlock dependents
      |
      v
serialized JSON persistence
```

## Dependency model

Each workflow contains 1–250 operations identified by unique stable IDs. `dependsOn` forms a directed graph. Creation verifies that every edge points to an existing operation and rejects self-edges and cycles. An operation is blocked until every prerequisite is complete; completed operations remain terminal.

## Rule model

An operation may declare:

- `minSoilMoisturePct` and/or `maxSoilMoisturePct`, each from 0 to 100.
- `allowedWeather`, a non-empty subset of `clear`, `cloudy`, `rain`, and `wind`.

Evaluations use the supplied condition snapshot only. Missing measurements required by a rule block the operation; thresholds are inclusive. Unknown rule or condition keys fail validation to avoid silently ignoring typos.

## Versioning and persistence

The pure domain functions return new workflow values rather than mutating their inputs. Completing a ready operation appends an immutable event, records its completion time, and increments the workflow version. `expectedVersion` provides optimistic concurrency control. The HTTP adapter serializes read-modify-write transactions within one process and replaces the JSON collection atomically through a temporary sibling file; it is not a distributed database.

## Quality checks

`npm run lint` syntax-checks application and test modules. `npm test` covers DAG validation, rule readiness, ordered completion, stale versions, and the HTTP persistence boundary. `npm run build` imports the runtime modules without opening a listener.
