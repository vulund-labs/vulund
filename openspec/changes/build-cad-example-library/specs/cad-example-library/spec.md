## ADDED Requirements

### Requirement: Reproducible opt-in acquisition

Vulund SHALL document `./dev setup --with-cad-examples` for developers and agents. A clean clone with the documented prerequisites and reachable public sources SHALL produce the same relative paths, IDs, content digests and public index as another clone at the same revision. Basic setup and source-only setup SHALL acquire zero CAD example collections.

#### Scenario: Two developers start from scratch

- GIVEN two fresh clones at the same revision without a source cache, Gelso or archived harness
- WHEN both developers request CAD examples
- THEN each receives the same verified public collection and the command prints the path to its index.

### Requirement: Fixed corpus and routine test subset

The first catalog SHALL contain 250 distinct STEP payloads and 120 distinct DXF payloads according to the source allocations in the design. It SHALL identify exactly 12 STEP and 12 DXF members for routine tests. Byte-identical aliases SHALL share one identity and retain all enrolled source paths. Documents, annotations and machine records SHALL be linked as companions outside the format counts.

#### Scenario: Count a duplicate drawing and a measured job

- WHEN a developer enumerates the full and smoke sets
- THEN a panel with two upstream paths counts once, the NIST manufacturing plate counts once, and every smoke ID belongs to the full set.

### Requirement: Searchable manufacturing evidence

Each public example SHALL have a stable ID, relative file path, provenance, digest, design or job group, coverage tags and evidence status. Markdown and machine-readable indexes SHALL expose reviewed expectations with their units, tolerances where applicable and independent basis. They SHALL distinguish observed or specified outcomes, upstream annotations, proposed manufacturing routes and unknowns. Contradictory annotations SHALL remain visible.

#### Scenario: Find paired geometry and a usable assertion

- WHEN an agent searches the offline index for a bent bracket
- THEN it can open the STEP part, its linked DXF flat pattern and the job's documented bend assumptions using ordinary file tools.
- AND for the inch cube it can find the independently specified volume in cubic millimetres and its tolerance.

#### Scenario: Select evidence for a future quote

- WHEN an agent inspects a welded job or a public machining example
- THEN it can distinguish drawing geometry, supplied shop assumptions, and any linked measured records, and see which requested quantities lack supporting evidence.

#### Scenario: Check a face label or a machining duration

- WHEN an agent inspects a selected MFCAD model
- THEN it can locate its upstream labels and their face correspondence, or see which mapping is unresolved.
- WHEN an agent opens a duration described as measured for the NIST plate
- THEN it can trace the value to the identified run, start and end events, timestamps and unit, and see what part of production the interval covers.
- AND when the boundaries are unknown, the catalog marks the duration unknown.

### Requirement: Verified reuse and recovery

Setup SHALL verify locked payloads and required companions before reporting success. A warm cache SHALL support offline verification, and an incomplete or corrupt acquisition SHALL identify the affected asset and how to retry while keeping verified assets usable.

#### Scenario: One file is corrupted

- GIVEN a previously successful setup with one modified file
- WHEN the developer verifies offline
- THEN verification fails with the affected ID, keeps unrelated files usable, and makes no network request.
- AND an online retry restores the locked content and reuses intact assets.

### Requirement: Optional local material

The archive MAY seed matching public bytes after digest verification. An explicitly enabled private Gelso inventory SHALL refer to files in place and stay outside public counts, portable indexes and tracked files.

#### Scenario: A private drawing shares a public filename

- WHEN a developer enables a local Gelso inventory and regenerates the public catalog
- THEN the public IDs, digests and indexes match a clean public setup, and the private location appears only in ignored local inventory.
