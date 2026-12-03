# Working in Vulund

Use the root OpenSpec workspace for product and development-tool changes. Put reusable development tools in `tools/` and domain-specific expectations with the component that owns the behavior.

When asked to set up a fresh clone for development, run `./dev setup` from the repository root. Run `./dev setup --with-refs` when the request includes the source library. Use the reported index for upstream source, documentation, and Gelso version evidence. See the [onboarding instructions](README.md#set-up-a-development-checkout) and [source library guide](tools/refs/README.md).

When the request includes CAD examples, add `--with-cad-examples`. Use the reported index to find paired STEP/DXF jobs, fixture expectations and manufacturing evidence. The tracked smoke fixtures are available offline from a clean checkout. [CAD example library guide](tools/cad-examples/README.md)

## OpenSpec workflow

Use the pinned CLI in [README.md](README.md) and the [shared workflow skills](.agents/skills/).

1. Use `openspec-explore` to clarify the outcome, `openspec-propose` to start a change, and `openspec-update-change` to refine a draft. Agree on scope, observable scenarios, and verification with the owner before applying tasks.
2. Run the agreed baseline first. Use `openspec-apply-change` for approved tasks. Preserve expected results and record agreed corrections.
3. Run strict OpenSpec validation and the checks in the change's verification plan. Record the tested revision, observed results, outstanding gaps, and review status in `evidence.md`. Sync and archive when evidence and review support closure.

Use one writer. Preserve existing work and ask before deletion. Record source and license before adapting archived implementations. Keep credentials, proprietary models and downloaded libraries outside Git. Preserve branch protections.
