# Why

A fresh Vulund checkout should give a developer or coding agent one place to start. The source library already knows how to reproduce its pinned public references. New contributors need a documented way to validate the OpenSpec workspace and explicitly opt in to the source library.

## Scope

Vulund development tooling owns onboarding. Add `./dev setup` for the OpenSpec workspace and `./dev setup --with-refs` to create the public source library. Document the entry point in the root README and agent instructions. Reuse the source-library sync script from [build-source-library](../build-source-library/proposal.md).

Gelso and the archived dev-harness are optional local inputs to the source library. Application runtimes and deployment are separate changes.
