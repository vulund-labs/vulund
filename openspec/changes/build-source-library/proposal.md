# Why

An engineer tracing Gelso’s surface-area calculation needs the FreeCAD source that Gelso’s STEP build selected. The archived development harness supplies FreeCAD 1.1.4 for comparison. Gelso declares 0.21.2 and supplies its own Draft module. Searching the most convenient checkout can yield a convincing citation for the wrong implementation.

Build an offline source library for Vulund’s developers and coding agents. From the root agent instructions, a reader can find the relevant consumer, open the exact code and accompanying documentation, and cite what they read. Local Git repositories let the reader inspect and compare revisions with familiar tools.

## Scope

Vulund development tooling owns the library. One sync script populates a local Git repository per upstream and retrieves enrolled documentation. A tracked manifest records the exact revisions, who used them, and the evidence for those relationships. Short Markdown guides lead directly to files that agents can read and search with Git and ripgrep.

Start with the [26 upstream repositories and 27 archived snapshots](design.md#public-source-inventory). Inspect all six Gelso components, add historical source revisions supported by their dependency evidence, and record bundled overrides and unresolved dependencies. The [local inputs](design.md#local-inputs) explain how the library uses the two existing folders. The public library can be populated directly from upstream on a clean machine. Gelso is a configurable, private, read-only source.

Collect documentation by revision and show gaps explicitly. The initial docs candidates are in the inventory. The exact external downloads are enrolled in the manifest with edition and integrity evidence. STEP model collections are a separate future change.

Review the [requirements and scenarios](specs/source-library/spec.md), [Git and cache design](design.md#local-git-repositories), [verification plan](verification.md), and [tasks](tasks.md).
