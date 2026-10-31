# Wire contracts

## `GET /healthz`

Operational liveness probe. Returns `200 application/json` with `{"status":"ok","service":"vulund-api"}`. Operational availability is distinct from planned product feature availability.

## `GET /api/v1/capabilities`

Reports which product capabilities exist and their truthful readiness. It describes capabilities only: it never analyzes files, prices work, nests parts or produces exports.

Contract version: `schemaVersion` **1**. Stable for this version; changes to the envelope, the capability IDs or the allowed `state` values require a new schema version.

### Request

- Method: `GET` (also `HEAD`; the same headers, no body).
- Path: `/api/v1/capabilities`.
- No query parameters, no request body, no authentication. The browser reaches it through the Vite `/api` proxy in local development.

### Response — `200 application/json`

```json
{
  "schemaVersion": 1,
  "service": "vulund-api",
  "capabilities": [
    {"id": "step-analysis", "label": "STEP analysis", "state": "planned"},
    {"id": "dxf-analysis",  "label": "DXF analysis",  "state": "planned"},
    {"id": "quoting",       "label": "Deterministic quoting", "state": "planned"},
    {"id": "nesting",       "label": "2D nesting",    "state": "planned"},
    {"id": "exports",       "label": "Exports",       "state": "planned"}
  ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `schemaVersion` | integer | Always `1` in this contract. |
| `service` | string | Always `vulund-api`. |
| `capabilities` | array | Capability catalogue in the fixed order below. |
| `capabilities[].id` | string | Stable identifier; see below. |
| `capabilities[].label` | string | Human-readable name for display. |
| `capabilities[].state` | string | Readiness. The only value today is `planned`. |

Capability IDs are stable and are returned in this order: `step-analysis`, `dxf-analysis`, `quoting`, `nesting`, `exports`. The web client rejects a document whose ordered ID list differs.

`state: "planned"` means the capability is described but not implemented. There is no `available` state yet: Python CAD processing (`services/cad`) and Rust nesting (`crates/nesting`) remain planned boundaries, so no capability can honestly report readiness.

### Other responses

| Status | When | Body |
|---|---|---|
| `405 Method Not Allowed` | Any method other than `GET`/`HEAD`. Header `Allow: GET, HEAD`. | `{"error":"method_not_allowed","message":"..."}` |
| `404 Not Found` | Any unmatched route, including `/api/v1/capabilities/…` sub-paths. | `{"error":"not_found","message":"..."}` |

### Unsupported methods

`POST`, `PUT`, `PATCH`, `DELETE` and any other non-`GET`/`HEAD` method are unsupported and return `405` with the JSON body above. No capability can be started, uploaded to or configured through this endpoint, and there is no write surface in this build.

### Headers

`Content-Type: application/json` and `Cache-Control: no-store` on both `200` and `405` responses.

Behaviour tests: `apps/api/internal/httpapi/handler_test.go` (contract, HEAD, unsupported methods, unknown route) and `tests/browser/workshop-shell.spec.ts` (real endpoint, failure and retry).
