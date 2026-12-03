## ADDED Requirements

### Requirement: Reproducible source and documentation acquisition
The library SHALL provide one sync operation for the full enrolled catalog, recording the outcome for each source and documentation set and making verified content available offline.

#### Scenario: Rebuild on a fresh machine
- WHEN a developer syncs with an empty cache, network access, and available upstreams
- THEN the library acquires the 27 baseline snapshots plus enrolled historical revisions and their declared documentation, and identifies each by immutable revision or digest.

#### Scenario: Repeat or resume a sync
- WHEN a sync is repeated against verified material or resumed after an interrupted transfer
- THEN it reuses verified material without downloading it again, retries incomplete items, and exposes complete verified snapshots as available.
- AND when integrity verification fails, the report names the item and the failure while previously verified material stays usable.

### Requirement: Local Git revision access
The library SHALL retain enrolled Git revisions in a shared local repository per upstream and let agents inspect them offline with standard Git commands. It SHALL support fetching additional revisions or history without changing the enrolled pins or disturbing concurrent readers.

#### Scenario: Read two pinned versions offline
- GIVEN a completed sync has made both FreeCAD 0.21.2 and 1.1.4 available
- WHEN two agents inspect or check out those revisions independently with the network disabled
- THEN each can read and search the expected tree and compare the exact commits with Git.

#### Scenario: Fetch an additional historical revision
- WHEN an agent fetches an additional upstream tag, branch, or the history needed for a revision range
- THEN the agent can inspect the added Git objects and check out the resolved revision.
- AND the catalog’s enrolled pins and existing readers continue to resolve to their original commits.

### Requirement: Consumer-specific source selection
The library SHALL show which source a component and build recipe select, the evidence for that selection, and alternative revisions with their uses. A dependency declaration or candidate stays visible with its evidence. Only a matching verified local copy SHALL appear as available for offline reading.

#### Scenario: Trace a historical STEP operation
- WHEN an agent follows the Gelso STEP context to the area calculation
- THEN it can open the historical processor call and FreeCAD 0.21.2 implementation, follow the version declaration, and separately open the harness’s 1.1.4 comparison source.
- AND for a Draft operation the context points first to Gelso’s bundled tree and the Dockerfile instruction selecting it.

#### Scenario: Interpret different levels of dependency evidence
- WHEN an agent inspects the Gelso frontend, DXF, and STEP dependencies
- THEN it can distinguish the declared Three.js range from the package lock’s 0.129.0 resolution, locate the ezdxf 0.15.2 source once acquired, and see the native OCCT build as unresolved wherever package or deployment evidence is missing.

### Requirement: Documentation coverage by revision
Each snapshot SHALL identify its documentation sets, their availability, and the evidence connecting each edition to the code revision. Each external download in the catalog SHALL identify its upstream, edition or revision, scope, and integrity evidence.

#### Scenario: A manual is external, rolling, or unavailable
- WHEN the only known manual has an unverified version relationship, or a declared documentation source cannot be retrieved
- THEN the catalog reports the relationship or acquisition gap explicitly, alongside any available same-revision material.

### Requirement: Offline navigation and citations
The library SHALL provide file-based project, consumer, and engineering-topic navigation from the root agent instructions. Local sources and docs SHALL be readable with ordinary file and text-search tools.

#### Scenario: Find and cite a passage offline
- WHEN an agent opens the library offline and follows a reading route into code and docs
- THEN it can cite the project, exact revision or digest, relative path and line or heading, and a revision-pinned upstream link when one exists.
- AND the same references resolve after relocating the cache and rebuilding local links or worktree metadata offline.

### Requirement: Private local references
The library SHALL use a configurable read-only Gelso tree, keep its contents and machine-specific locations out of tracked output, and identify changes to cited local files. The public library SHALL be reproducible from the tracked catalog and upstreams.

#### Scenario: Local research inputs are unavailable or have changed
- WHEN there is no archived harness to seed the public cache, or the configured Gelso tree is absent or a cited private file differs from its recorded digest
- THEN public sync and lookup still work with their declared inputs, and Gelso lookup reports affected references as unavailable or changed.
