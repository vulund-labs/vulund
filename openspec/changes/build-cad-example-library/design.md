# Design

## STEP selection

| Source | Unique files | Selection and purpose |
|---|---:|---|
| [MFCAD](https://github.com/hducg/MFCAD/tree/ef6d58a40164d5192666821ce98d0cc90e379fac) | 120 | Assign eight distinct files to each of 15 feature bins. Include isolated and interacting features where available. Use one primary bin per file for counting. Check the label mapping against geometry before accepting semantic assertions. [Upstream label discussion](https://github.com/hducg/MFCAD/issues/2) |
| [CadQuarry demo-1k](https://github.com/jacobjennings/CadQuarry/tree/543b067ea9e416bc2e9587cb8775e012480b70ee/sample/demo-1k) | 96 | Twelve each of plate, block, bracket, enclosure, revolved, flanged, threaded and tapped parts. Spread across the complexity tiers actually present in each family. Keep each selected part's generator metadata. |
| [NIST PMI files](https://www.nist.gov/document/nist-pmi-step-files) | 16 | Eleven AP242 variants (CTC 01–05, FTC 07 and 09, STC 06–09), three AP203 without PMI (CTC 01, FTC 07 and 09) and two AP203 with PMI (CTC 01 and 02). Group variants by test case for comparisons of product and manufacturing information. ZIP SHA-256 `8fa78429e6d8d9b0d7681d223b6aa9ec98c3772185c55b1a0e3679b21c181911`. |
| [NIST manufacturing and inspection data](https://data.nist.gov/od/ds/73AE20D288CF02F1E05324570681502B1955/mtc.zip) | 1 | Select `CAD/NIST-MTC-CRADA-Models_Rev-A/nist_mtc_crada_plate.STEP`. Link matching NC, inspection (QIF) and machine records by run and document their association. The download is 248,727,407 bytes. ZIP SHA-256 `6bc4693f4b072116329decb0d07ac126eaaac86aa7c09e1276942279fbdb567c`. |
| Vulund analytic controls | 6 | Recover the box, cylinder, through-hole plate, inch cube, nested assembly and 1,000-occurrence assembly with their construction expectations. |
| New Vulund cases | 11 | Flat cut plate, L-bracket, U-channel, welded bracket assembly, milled housing, two-setup drilled block, turned shaft and bushing. Add an open shell, a mixed multi-root transfer case and malformed STEP. Preserve the intended outcome for each root in the mixed case. |
| **Total** | **250** | Includes the 12-file STEP smoke set. |

### Using the machining evidence

For each of the 120 MFCAD models, lock its upstream face labels and record how the publisher associates them with faces in that STEP file. Inspect at least one model per bin against the geometry. A matching number of faces and labels alone cannot establish their correspondence. Keep uncertain mappings available for exploration and mark their assertions unreviewed. [MFCAD source and labels](https://github.com/hducg/MFCAD/tree/ef6d58a40164d5192666821ce98d0cc90e379fac)

For the NIST plate, start with one identifiable run. Follow the plate revision to its NC program and machine record. If reporting a duration, record the start and end events, timestamps, units and interval meaning (for example, program execution or spindle activity). If the association or boundaries are ambiguous, record the missing evidence. A shop quote would additionally require batch quantity, stock and material cost, setup and cycle times, and applicable shop rates for the same job revision. [NIST manufacturing and inspection data](https://catalog.data.gov/dataset/design-manufacturing-and-inspection-data-for-a-box-assembly)

## DXF selection

| Source | Unique files | Selection and purpose |
|---|---:|---|
| [Voron 2](https://github.com/VoronDesign/Voron-2/tree/7b32e405f0719881cca782500c822e01e3b16bf2) and [Trident](https://github.com/VoronDesign/Voron-Trident/tree/7fcb3257a3063225934d9608f82037aa6587d844) | 37 | Actual panel and build-plate drawings. Enroll the 39 selected paths across the projects and preserve both source locations for each shared file. |
| [CAD-N sample drawings](https://github.com/quanta-guy/cad-n/tree/20b55157fe75d77832dee69d5bbda89b5e7130cc/cad_n/resources/sample_dxf) | 15 | All numbered examples 01–15 from this directory. Includes arcs, splines, multiple parts, blocks, open contours, duplicate geometry, non-mm units and common cuts. |
| [QCAD](https://github.com/qcad/qcad/tree/b340dbabd9d386ffa66f5ad7ed094ee7e113097a) | 32 | Ten drawings in `examples/`, thirteen inputs and outputs in `scripts/Modify/Explode/Tests/`, nine distinct text or encoding examples in `scripts/Draw/Text/Tests/`. Preserve input/output links. |
| [ezdxf](https://github.com/mozman/ezdxf/tree/84ae31976940f99e6d5f4d3b2e9131da02b574fe) | 24 | Six distinct files each for formats and units, blocks and transforms, contour reconstruction, and annotation or paper space. Start in `integration_tests/data/`, `examples/edgeminer/` and `examples_dxf/`. |
| Vulund drawing controls | 6 | Recover native text/grid, outlined text/grid, conflicting quantities, open profile, duplicate edge and truncated DXF. |
| New Vulund cases | 6 | Pair four with the STEP plate, L-bracket, U-channel and welded assembly. For the weldment, identify which member the flat pattern represents. Add a multi-part nesting job with stock and quantities and a drawing with cut, etch and annotation layers. |
| **Total** | **120** | Includes the 12-file DXF smoke set. |

## Curate once and reproduce the selection

The source allocations define the first release. During implementation, resolve exact paths at the listed revisions, record selection reasons and freeze a per-file lock. Sort candidate paths within each stratum, sample across complexity or entity type, then review coverage. Resolve cross-source byte collisions by recording aliases and selecting another eligible file from the same stratum. If a quota cannot be met honestly, surface the shortfall for a scope decision. A developer running setup reads the lock and performs no sampling.

Track the catalog, small Vulund-owned fixture bytes, expectations and tooling under `tools/cad-examples/`. Reproduce the archived controls on a clean clone using reviewed Vulund-owned fixtures and attribution. The archive at `~/projects/vulund/_archive/20261123-213834/dev-harness/corpus/` provides the prior lock, the control descriptions in `coverage.md` and candidate bytes in `local/generated/controls-v1/content/`. Keep external binaries in the ignored cache. Gelso stays at `~/projects/Gelso` with explicit opt-in, read-only discovery.

Use the six archived controls of each format as the first half of each smoke set. For STEP add the L-bracket, milled housing, turned shaft, open shell, multi-root and malformed cases. For DXF add the six new Vulund drawings. This gives routine tests small repo-owned inputs available on a clean offline checkout. The full set exercises diversity, historical formats and real shop records.

## Research references for later changes

These links document where to look when a specific development question arises. Public setup fetches only the locked baseline.

| Development question | First reference to consult |
|---|---|
| How does the available machine change the setup plan? | Start with the Boxy gearbox. The publisher provides a seven-setup three-axis plan and a two-setup five-axis plan for the same design, with alternative operations and in-process shapes in STEP-NC files. Compare setup counts and workholding assumptions. [Boxy process plans](https://www.steptools.com/docs/stepncfiles/boxy/) |
| Can a planning model represent operations, clamping and setup costs separately? | The 30-job FabriCAD research preview contains intermediate geometry and synthetic estimates. Job 00000009 has a milling step with 19.48 minutes total and 12 minutes attributed to clamping. Its plan header uses a dollar sign while the cost breakdown uses EUR. Preserve those source units and flag the ambiguity if the case is used. Full releases are available on request under the publisher's research terms. [Preview job](https://github.com/CIMTT-Kiel/FabriCAD/tree/8387f9fc174347fc7c7a2b64fc52708a77f26bbd/data/preview/00000009) · [Release guide](https://cimtt-kiel.github.io/FabriCAD/) |
| Does the kernel recognize interacting features or group several pockets correctly? | MFCAD++ supplies per-face feature classes. MFInstSeg adds instance and bottom-face labels for testing which faces belong to each individual feature. [MFCAD++ release](https://pure.qub.ac.uk/en/datasets/mfcad-dataset-dataset-for-paper-hierarchical-cadnet-learning-from/) · [MFInstSeg label definitions](https://github.com/yjc-hust/AAGNet/blob/main/dataset/README.md) |
| Can the nesting engine place the parts and account for sheet area? | CutNesting publishes five 2D jobs with reference layouts and utilization. The published timing measures the nesting solver. Laser cycle-time evaluation needs machine and cutting records. [2D benchmark methodology and results](https://cutnesting.com/benchmarks/2d-nesting/) |

## Getting and finding the examples

Extend the existing setup command with an independent `--with-cad-examples` option, composable with `--with-refs`. Use the existing primary-checkout cache convention for `.local/cad-examples/`; link or copy verified matching bytes from a source cache or archive when supplied. A cold public setup fetches the exact pinned files or archive members. Verify archive digests and member paths before materializing files. Stage writes before publishing verified assets and record per-asset failures for retry. Document an offline verification command. Separate timestamps and local paths in operational receipts from portable catalog output.

Generate `INDEX.md` for browsing by operation, file type, smoke membership and evidence, and `index.jsonl` for filtering by the same fields. Use stable relative links to payloads, companions and expectation records; record the pinned source locator, notice, digest and byte size. Group by design/job so CAD variants, flat patterns, manufacturing runs and revisions can be located together. A digest identifies bytes; a group identifies a relationship between distinct files.

## What the examples can establish

Store the evidence **per assertion**. For instance, the closed inch cube has a calculable volume. A generator's suggested feature class is an upstream annotation. A drawing may specify a threaded hole, while tapping and thread milling remain possible routes. A measured spindle interval needs the source run, interval boundaries and unit. An unknown value stays unknown.

Use the owned jobs to cover flat cutting and press-brake bending, 3-axis milling and holemaking, 2-axis turning, and welded assembly. Document stock, quantity, bend allowance, weld callouts, secondary operations and shop capability only where the job author or source provides them. Record gaps for later corpus expansion. Machine rates, production quotes and comparisons between shops require additional inputs. Larger synthetic collections and machine-time benchmarks can be added after a specific gap is identified.
