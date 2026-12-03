# Vulund

Vulund's product and its development tools share this repository. The earlier product implementation is preserved in the local Vulund archive.

## Set up a development checkout

From the repository root, run `./dev setup` to check your tools and validate the OpenSpec workspace. You need Git, npm, and Node.js 22.20 or later.

```sh
./dev setup
```

For CAD and upstream research, add `--with-refs`. This also requires Python 3.11 or later and downloads the pinned public source library. Allow about 9 GiB for the local cache.

```sh
./dev setup --with-refs
```

The command prints the index path. By default it lives at `.local/refs/INDEX.md` in the primary checkout and is shared across worktrees. A developer can also ask their coding agent to run either setup mode. Setup reports any failed step and how to retry. The public setup works with a fresh clone. Gelso and archived source inputs are optional. [Source library guide](tools/refs/README.md)

For CAD inputs and test fixtures, run `./dev setup --with-cad-examples` with Python 3.11 or later. The library installs 250 STEP and 120 DXF examples with an offline index. You can combine this flag with `--with-refs`. The small smoke set is available directly from the checkout. [CAD example library guide](tools/cad-examples/README.md)

## Working with OpenSpec

Run the pinned OpenSpec CLI from the repository root with Node.js 22.20 or later.

```sh
npm exec --yes --package=@fission-ai/openspec@2.1.1 -- openspec list
```

Use `openspec-propose` with the first change you want to define. Draft product and tooling changes in [openspec/changes/](openspec/changes/). Accepted requirements live in [openspec/specs/](openspec/specs/).
