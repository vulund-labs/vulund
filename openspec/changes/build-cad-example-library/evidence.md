# Completion evidence

## Revisions

- Baseline on `main` at `1028480d804b5a594b28a3e19d35aebb6d8bbb0b`. The working tree contained the earlier OpenSpec, onboarding and source-library work. `./dev setup` passed, the eight source-library tests passed, and the proposed flag initially returned usage with exit code 2.
- Two independent clean clones tested the final selection at disposable verification commit `3b462e5451fb817472c09c67579f3600cc282949`. The final working tree adds this evidence, task completion and trailing-blank-line cleanup. The pinned payload manifest is identical.
- Catalog SHA-256 `53ba498114be50c2d88593422537546bb215d2d3ebc94f45cd71b18a32d6f22f`. Generated portable JSONL SHA-256 `31d6487ebb0f849dfc69f03d431b8140f39f8f9df17a029dc72a2b9a0e213634`.

## Observed results

| Scenario | Reproduction and result |
|---|---|
| Cold public setup | `./dev setup --with-cad-examples` passed in both clean clones with no archive, source cache or Gelso. Each resolved 542 direct assets, 30 archive members and 42 repository files. Both portable indexes were byte-identical to each other and to the primary cache. |
| Independent corpus inventory | Recomputed the sizes and SHA-256 digests of all 614 locked files in both clones directly from disk. Verified 250 STEP and 120 DXF contents, the allocation from each source, 12+12 smoke entries, four STEP/DXF jobs, all local links, and both Voron alias bytes against the pinned upstream URLs. QCAD Explode outputs link to the input selected by each upstream test. Cold downloads total 373,622,768 bytes. The installed files total 165,323,532 bytes and retained source ZIPs 262,704,006 bytes. |
| Geometry and drawing controls | `python tools/cad-examples/verify_geometry.py --smoke` passed from a clean checkout before CAD acquisition. The full readback passed 17 STEP and 12 DXF fixtures using pythonocc 8.0.1.2 and ezdxf 1.4.3. The mixed-root fixture has two product roots. The damaged root yields zero faces and the usable root yields a 120 mm³ solid. The malformed STEP and truncated DXF were rejected as expected. |
| Feature evidence | `python tools/cad-examples/verify_geometry.py --mfcad-cache .local/cad-examples` verified that the assigned numeric feature label occurs in all 120 selected files, with matching numeric STEP face IDs. Four candidates were replaced after their expected label was missing. One representative per bin was checked through OCCT's transfer mapping and surface readback. The check detected a swap of two labels without a histogram change. |
| NIST manufacturing evidence | Followed `Plate-Hurco04-01of20` to the front program name `NIST_MTC_CRADA_PLATE.NC` and its archived NC companion. The operation-one split starts with the program runtime already at 1 second. Exact NC byte revision, serial-level association to the QIF result and whole-job duration are recorded as unknown. |
| Recovery | Corrupted one direct DXF without changing its size and removed one MFCAD companion in a disposable cache. The offline command identified both failures. Online retry fetched 2 and reused 612. A complete offline run with socket connections disabled reused 614. The three acquisition tests also cover an escaping archive member and a colliding private drawing. |
| Archive and private inputs | The seeded run verified and reused 308 archived assets. Cross-checked 24 ezdxf files against the optional source cache. A read-only synthetic Gelso tree with a colliding name produced a private inventory entry without changing its bytes or either public index. The cache is ignored by Git. |
| Setup and regression | Basic and source-only setup left the optional CAD cache absent. Combined setup populated both indexes. Strict OpenSpec schema and change validation passed. All three acquisition tests and all eight existing source-library tests passed. `sh -n dev` and the tracked diff whitespace check passed. The current `dev` script exposes setup only, so both `./dev check --fast` and `./dev check` return usage with exit code 2. |

## Review status

MFCAD's semantic names remain disputed upstream. The successful review establishes numeric correspondence, and the catalog retains the upstream notice. The NIST files establish a traceable run reference. A calibrated price or whole-job time would require additional shop evidence.

Implementation and local verification are complete. Independent review and remote CI are pending. The change remains active for review.
