# Completion evidence

## Starting point

Vulund HEAD was `1028480d804b5a594b28a3e19d35aebb6d8bbb0b`. The working tree contained the local OpenSpec setup and this change draft. The baseline passed strict OpenSpec validation. The reference cache was empty.

The source inventory was checked against `references/sources.lock.json` and the archived receipts and directories. The 27 archived entries cover 26 code repositories. Both OCCT pins were preserved. The Gelso manifests, Dockerfiles, call sites, and archived STEP audit provided independent expectations for the historical routes. The implementation adds five Gelso-related code pins, including pyclipper as its own upstream.

## Checks run during implementation

| Check | Observation |
|---|---|
| Source metadata | All 27 archived origins, versions, commits, and listed in-tree docs paths matched the catalog entries and archive. |
| Gelso evidence | All recorded evidence paths in the six component contexts exist. Checked the FreeCAD and pythonocc declarations, the two Draft replacement instructions, the STEP area call, the DXF requirements and import, and the Three.js manifest and lock. |
| Real FreeCAD comparison | Historical `TopoShapePy::getArea` is at line 2899 in 0.21.2. The newer implementation is at line 2837 in 1.1.4. Both detached checkouts point to the recorded commits in the same bare repository. The 1.1.4 source file matches the archived release’s corresponding file byte for byte. |
| Release artifact | The downloaded FreeCAD 1.1.4 source tarball matches SHA-256 `674f2c42dc060b71c8b052c70b04a9a995dde6cb868fe568615d3ff3f2717748`. |
| Local integration tests | Eight tests passed with `python3 -m unittest discover -s tools/refs -p 'test_*.py'`. They cover offline relocation, missing and changed Gelso inputs, interrupted fetch and warm reuse, corrupt release data, pinned external docs, linked-worktree cache selection, modified checkout detection, and concurrent syncs. |
| Complete public sync | Started from an empty cache with the archive seed disabled. The catalog now resolves 27 baseline snapshots and five Gelso-related code snapshots in 27 code repositories. It also resolves a separately pinned FreeCAD documentation repository and the checksum-pinned FreeCAD release asset. |
| Warm and offline sync | Both completed with all 33 Git-backed items verified and zero fetches or release downloads. Offline mode was exercised with an unreachable process-level HTTPS proxy. Independently checked 235 relative links across 36 generated pages. |
| Additional Git revision | Fetched FreeCAD 0.21.1 into a research ref and checked out its peeled commit `f6708547a9bb3f71a4aaade12109f511a72c207c` in a separate detached worktree. Both enrolled FreeCAD commits remained at their original refs. |
| Optional archive input | A disposable Clipper2 cache acquired the exact commit from the archived Git snapshot without a public fetch and verified again offline. |

The first documentation checkout exposed case-colliding paths in the archived FreeCAD wiki on this filesystem. The sync now checks out the explicitly enrolled Markdown pages and license evidence. The subsequent warm and offline runs passed the narrowed checkout checks.

The implementation was tested in a dirty working tree based on the initial Vulund commit above. Files tested:

- `tools/refs/pages.py` · SHA-256 `a8412394fa945a427c8cca27cacfd0d3cbb07378ceeb9ec5029b12c8437eebb7`
- `tools/refs/sync.py` · SHA-256 `c5caaf7b008c9efb6907cec0cf99b371a88f31520ac9f90659a58fa445b12be2`
- `tools/refs/test_sync.py` · SHA-256 `2764e7411fe3a4cfcfaadae0f6ae1408f03cc8d75c500f2c76b301778a75c56e`
- `tools/refs/catalog.toml` · SHA-256 `882ea154a337acc59ff4b3d14eaf8f625fb24c450e7cea1d5e5b3c38558010ae`

## Known gaps and review

The exact native OCCT build deployed with Gelso remains unresolved. The public documentation sources include release-pinned bundled material and a bounded set of pages from an archived FreeCAD wiki conversion. The relationship of those wiki pages to FreeCAD 0.21.2 and 1.1.4 remains unverified. The catalog identifies other known published docs as online references and records their uncertain edition relationship.

Review status is pending. The change remains open for review.
