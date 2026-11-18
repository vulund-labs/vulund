# Local development

Run commands from the checkout root. The launcher resolves the repository path itself, but the checks use that checkout's pinned dependencies and workspaces, so do not rely on starting from an unrelated directory:

```sh
cd ~/projects/vulund/vulund
npm ci --ignore-scripts
npm exec --no -- playwright install chromium
./dev check --fast
```

Requirements are Node 26.7+, npm, Go 1.27.2 and the locked Playwright Chromium. `check --fast` runs Go tests and TypeScript checks; `check` also builds the API/web bundles and runs Chromium assertions against real local servers. Browser processes and reports are managed by Playwright; no existing server is reused. The assembly-viewer specs use a `?e2e=1` query flag that installs a small `window.__vulundViewer` hook so tests can click real projected geometry instead of guessed pixels; the hook is absent without the flag. CI adds `--with-deps` to the browser install.

Use `./dev dev` to build and start the API and Vite UI together; open http://127.0.0.1:5177. `./dev build` writes untracked artifacts. When working in an Orca-managed worktree, run the same commands from that worktree instead of the primary checkout.

## Developing through Orca

Open this checkout as an Orca workspace or worktree and use the installed Orca app/CLI with its version-matched `orca-cli` and `orchestration` skills. Codex coordinates planning, research, complex implementation and independent review; OpenCode/Nebius handles routine implementation with web tools disabled. One writer works in a worktree at a time. The private `dev-harness` sibling supplies CAD environments, source/example libraries, checks and GitHub tooling; it is not a second controller. Product tasks use registered project ID `vulund`.

The coordinator dispatches through native supervised worker messages and ends its turn so Orca can deliver results. Publication, independent review and routine merge follow the rules in [agent workflow](agent-workflow.md); deployment, cloud resources and requirement changes need separate approval. Do not self-review implementation work or treat an automated approval as human inspection.

## Repository boundaries

The API uses Go's standard library and has no external modules yet. Python CAD uses the explicit-path harness environment when introduced; Rust is a planned component and is not required to run this bootstrap. Do not add a fake empty crate just to mark Rust green. CI validates actual implemented components. Root build output is `.local/bin/`; frontend output is `apps/web/dist/`. Neither is tracked.

No auth, persistence, upload processing, quoting engine, STEP/DXF analysis, nesting solver or deployment is included. The assembly inspection demo renders one bundled MIT demo mesh (`apps/web/public/demo/planetary.glb`) with its licence notice; it is not a CAD import or analysis pipeline. Each capability needs its own contract, tests and approved scope.
