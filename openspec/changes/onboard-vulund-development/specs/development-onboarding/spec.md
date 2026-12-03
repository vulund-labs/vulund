## ADDED Requirements

### Requirement: Discoverable development setup
The repository SHALL document a setup command in both developer and agent entry points. Basic setup SHALL check the required local tools and validate the tracked OpenSpec workspace using the pinned CLI.

#### Scenario: Set up a fresh clone for specification work
- GIVEN a fresh checkout with Git, npm, and a supported Node.js version
- WHEN a developer or agent follows the documented basic setup
- THEN setup validates the local OpenSpec workflow and reports success without acquiring the source library.

#### Scenario: A prerequisite or OpenSpec check fails
- WHEN a required tool is missing or OpenSpec validation fails
- THEN setup exits unsuccessfully, identifies the failed prerequisite or step, and shows how to retry.

### Requirement: Optional source library setup
The setup command SHALL allow a developer or agent to explicitly request the cataloged public references. It SHALL use the existing source sync and report the resulting index on success.

#### Scenario: Set up public references from a clean clone
- GIVEN a fresh checkout with the required tools and reachable upstreams
- WHEN setup explicitly requests references without a Gelso tree or archived dev-harness
- THEN the local library resolves each enrolled public source and document to the identity in the repository catalog and reports the index path.

#### Scenario: Repeat or recover setup
- WHEN reference setup is repeated with verified assets
- THEN it reuses those assets without fetching them again.
- AND when a required acquisition fails, setup reports failure with the sync diagnostic and a retry command while verified references remain usable.
