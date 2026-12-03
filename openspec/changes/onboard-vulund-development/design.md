# Design

Add a small POSIX shell entry point at `./dev`. `setup` checks Git, Node.js 22.20 or later, and npm, then validates the `openspec-plus` schema and current specs and changes using OpenSpec 2.1.1. Use a cache under the checkout’s ignored `.local/` directory. Require Python 3.11 or later when `--with-refs` is selected.

With `--with-refs`, run `python3 tools/refs/sync.py` from the repository root and preserve its diagnostics, index path, and exit status. The existing catalog and sync code own the source layout, version pins, receipts, and retry behavior. Gelso and archive configuration stay with that tool.

Keep setup explicit. Cloning alone is lightweight. The root README documents both modes and the agent instructions point to the same commands. Report prerequisites and failures in terms of the next command to run.
