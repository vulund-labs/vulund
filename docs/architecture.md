# Initial product boundaries

`apps/web` is the browser frontend: React, TypeScript and Vite. `apps/api` is the Go HTTP boundary using the standard library. `packages/contracts` records wire contracts. `services/cad` reserves Python STEP/DXF processing; `crates/nesting` reserves Rust nesting. Those two processing components are planned boundaries, with no pretend algorithms or production endpoints.

The browser talks to the API through `/api`; Vite proxies it locally. Health probes use `/healthz`. Local API binds loopback by default. Application state, uploads, persistence, authentication, multitenancy, queues and AWS execution remain design tasks. No imported customer files or source archives live here.

The UI shell presents storage on the left, current work in the center and contextual outputs on the right. A three-panel shell is an acceptance test of the frontend/backend build and agent workflow; it does not implement the full workspace/assembly/part model. The left panel introduces a small, explicitly labelled DEMO workspace → project → assembly → part hierarchy for navigation only: it has no persistence, no upload and no geometry. Selecting a node updates the center work summary. Deterministic CAD and cost computations must remain separate from agent recommendations and retain source evidence.

`GET /api/v1/capabilities` (`schemaVersion` 1, `service: vulund-api`) is the truthful readiness contract for the stable capability IDs `step-analysis`, `dxf-analysis`, `quoting`, `nesting` and `exports`, all currently `planned`. The right panel fetches it through the existing `/api` proxy, shows API availability, and offers an accessible retry after a failure. Chat, upload and processing are shown as planned and disabled; no simulated CAD result is displayed. The exact contract and unsupported methods are documented in `packages/contracts/README.md`.

## Assembly inspection demo (issue #2)

`apps/web` now builds a real interactive inspection view over one bundled demo mesh, `apps/web/public/demo/planetary.glb` (MIT, Thompson Labs LLC; source, author, licence, checksum and preprocessing are recorded in `apps/web/src/data/provenance.ts` and shown in the UI). The mesh is a planetary gearbox with nine independently named mesh nodes, so component instances are separately addressable. The file's two built-in animations are never started.

The viewer is deliberately narrow: a small dependency-free glTF 2.0 binary reader (`apps/web/src/assembly/glb.ts`) and a WebGL renderer with CPU ray picking (`apps/web/src/assembly/renderer.ts`). One reducer (`apps/web/src/assembly/state.ts`) owns view mode, shared selection, visibility, isolation and explosion; the tree, parts list, canvas and right-hand outputs all read and write it. Explosion offsets are authored display directions, not mates or tolerances, and `Reset` returns every node transform to its loaded rest value exactly.

This is inspection of a demo mesh, not CAD capability. Nothing here imports STEP or DXF, tessellates customer geometry, measures parts, prices work or nests parts; the capability API still reports those features as `planned`, and the UI repeats that truthful status. The visual chat dock is a disabled placeholder carrying the current selection as context; no model is called.
