# Initial product boundaries

`apps/web` is the browser frontend: React, TypeScript and Vite. `apps/api` is the Go HTTP boundary using the standard library. `packages/contracts` records wire contracts. `services/cad` reserves Python STEP/DXF processing; `crates/nesting` reserves Rust nesting. Those two processing components are planned boundaries, with no pretend algorithms or production endpoints.

The browser talks to the API through `/api`; Vite proxies it locally. Health probes use `/healthz`. Local API binds loopback by default. Application state, uploads, persistence, authentication, multitenancy, queues and AWS execution remain design tasks. No imported customer files or source archives live here.

The initial UI shell will present storage on the left, current work in the center and contextual outputs on the right. A three-panel shell is an acceptance test of the frontend/backend build and agent workflow; it does not yet implement the full workspace/assembly/part model. Deterministic CAD and cost computations must remain separate from agent recommendations and retain source evidence.
