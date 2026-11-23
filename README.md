# Vulund

Vulund owns the product requirements for its engineering workspace. The first development cycle belongs to the sibling Genesis repository. Product implementation follows later.

Accepted behavior belongs in `openspec/specs/`. Propose a change under `openspec/changes/` and use the local OpenSpec++ workflow to agree on scenarios and evidence before implementation.

## Working with the specifications

Run OpenSpec 1.14.3 from the root of this checkout. `openspec schema validate openspec-plus` checks the workflow and its templates. `openspec list` lists active changes, and `openspec validate --all --strict` validates the requirement documents that exist.

Agree on the scenarios and their verification plan before applying tasks. A later completion record identifies the exact revision, observed results and outstanding gaps. The initial commit on `main` contains the OpenSpec foundation. The earlier implementation is preserved in the local Vulund archive.
