# Why

A developer starting STEP or DXF work needs to find a suitable drawing, know why it was selected and know which results can be checked independently. The source library locates upstream code. The archived harness inventoried thousands of files, but a fresh checkout cannot reproduce a small manufacturing-focused test set from it.

## Scope

Vulund development tooling owns two versioned collections, `step-machining` and `dxf-fabrication`. The initial release contains **250 distinct STEP files and 120 distinct DXFs**, including a fast subset of **12 of each**. It combines public examples, small controls with calculable answers, and related drawings of the same job. This prepares inputs for later import, geometry, fabrication and quoting work.

Developers and agents obtain the same public library through an opt-in setup command. They can use the index offline, follow a file to its source, find a reviewed expectation and distinguish measured shop data from synthetic examples. Optional private files stay in place. CAD recognition, process simulation, price estimation and model training belong to subsequent changes.

The [selection and acquisition design](design.md) specifies the sources and counts. The [capability delta](specs/cad-example-library/spec.md) defines user-visible behavior. The [verification plan](verification.md) and [tasks](tasks.md) describe how to establish the collection before product development starts.
