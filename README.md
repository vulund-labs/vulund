# Vulund

Web-based workshop engineering tools. This bootstrap establishes the product build and local development loop; CAD analysis, quoting, nesting, authentication and cloud deployment follow as separate capabilities.

Requirements: Node 26.7+, npm, Go 1.27.2 and the locked Playwright Chromium for browser checks. Run `npm ci --ignore-scripts`, `npm exec --no -- playwright install chromium`, then `./dev check`. Start the local UI and API with `./dev dev`; open http://127.0.0.1:5177. `./dev build` writes ignored local artifacts. No deployment is performed.

The private `dev-harness` sibling owns orchestration, source archives, environment controls and CAD example catalogues. Product checks run here. See [architecture](docs/architecture.md), [development](docs/development.md) and [agent instructions](AGENTS.md).


Integration smoke fixture for the disposable protection branch.


Integration smoke fixture round two for the disposable protection branch.
