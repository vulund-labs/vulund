# Local development

Use the root `./dev` commands from any directory. `check --fast` runs Go tests and TypeScript checks; `check` also builds the API/web bundles and runs Chromium assertions against real local servers. Browser processes and reports are managed by Playwright; no existing server is reused. Install locked dependencies with `npm ci --ignore-scripts`; install the pinned browser with `npm exec --no -- playwright install chromium` (CI adds `--with-deps`).

The API uses Go's standard library and has no external modules yet. Python CAD uses the explicit-path harness environment when introduced; Rust is a planned component and is not required to run this bootstrap. Do not add a fake empty crate just to mark Rust green. CI validates actual implemented components. Root build output is `.local/bin/`; frontend output is `apps/web/dist/`. Neither is tracked.

No auth, persistence, upload processing, quoting engine, CAD viewer, nesting solver or deployment is included in this initial scaffold. Each needs its own contract, tests and approved scope. The sibling harness launcher opens official Orchestrator; product tasks use registered project ID `vulund`.
