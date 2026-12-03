# Design

Give the agent one acquisition command, `python3 tools/refs/sync.py`. An optional project or consumer selector supports a targeted sync. Link `tools/refs/README.md` from the root agent instructions. The guide leads to a generated Markdown index, short project and consumer pages, and source and documentation that can be read with ordinary file tools.

## Local Git repositories

Use one shared bare Git repository per canonical upstream in the ignored `.local/refs/` cache. For example, the OCCT repository holds both `V8_0_1` and the older commit required by `occt-import-js`. FreeCAD `0.21.2` and `1.1.4` share a Git repository too. The archived `1.1.4` release tarball has its own checksum and remains a separately identified artifact if used. The pinned Git commit supplies version navigation. Compare archive and Git contents before treating a passage as equivalent.

Fetch and retain all enrolled commits, then verify and expose them under stable local refs. Default to fetching the selected revisions. When a new task needs an additional upstream branch, tag, or commit, use standard Git to fetch it into a separate local ref. Fetch more history on demand for `git log`, `git blame`, or revision ranges. Additional fetches leave the catalog’s locked commits intact. A reviewed manifest change enrolls a new revision in reproducible sync.

Use `git show` and `git diff` for quick inspection. Provide detached worktrees for pinned revisions so an agent can search a tree with `rg` while another reader uses a different version. A temporary research worktree can use an additional fetched revision. Cache readers share object storage and have independent checkouts. Keep additional submodule or LFS payloads as explicit catalog entries when needed. The importer already has an evidenced separate OCCT pin.

Use a configurable cache root shared by Vulund worktrees. Publish each item after verifying its identity. Serialize cache writes, preserve earlier verified items when a transfer fails, and retry incomplete items. Reuse archive copies after checking the matching commit or digests and the information required to seed a Git repository. A shallow archive checkout may contribute its verified objects. A release tarball contributes release material and still needs the Git fetch for version navigation.

## Catalog and documentation

Keep `tools/refs/catalog.toml` as the maintained record of projects, exact source pins, documentation, and consumer evidence. Each snapshot records the upstream URL, full commit, displayed tag or release, acquisition method, applicable digests, license-evidence paths, and reading entry points. A consumer records the component and build recipe, declared constraint, resolved dependency where known, source override, and file and line evidence. Local receipts record acquisition outcomes and cache-relative locations.

Collect documentation that ships with the exact source revision first. Also inventory official external docs. For each external set enroll its upstream and bounded scope, acquisition method, edition or revision, integrity evidence, license evidence, and the basis for the relationship to the source. Record whether it shares the commit, matches the release, or has an unverified version relationship. Offline availability requires readable local material. A README link is a candidate for enrollment. Treat the official FreeCAD wiki as a candidate and check its version relationship separately for `0.21.2` and `1.1.4`.

Generate the catalog by upstream, by consumer, and by engineering topic. Each project page shows available local revisions and their code and docs locations. Each consumer page names the version and evidence for it, any source overrides, and relevant comparison snapshots. Use the archived reading plan to select short routes such as STEP assembly identity. A citation carries the revision or digest, relative path, line or heading, and a pinned public link where available. Store private generated pages, paths, and file digests locally.

## Public source inventory

This is the initial acquisition list. It was reconciled against the archived dev-harness `references/sources.lock.json` and the matching local source directories and receipts. The table has 27 locally held snapshots across 26 upstream repositories. The full commit is linked from the version. The docs column lists useful entry points seen in the archived trees and external candidates from upstream READMEs. External candidates still require edition, scope, and download verification. Keep the archived lock’s original acquisition metadata during enrollment.

| Catalog ID | Upstream | Downloaded version and commit | Documentation entry points |
|---|---|---|---|
| `freecad` | [FreeCAD/FreeCAD](https://github.com/FreeCAD/FreeCAD) | [1.1.4](https://github.com/FreeCAD/FreeCAD/tree/4fd3bf320d9566a27e60069fc8387448aaa3a094) | README · `src/Doc` · [Wiki](https://wiki.freecad.org/) |
| `pythonocc-core` | [tpaviot/pythonocc-core](https://github.com/tpaviot/pythonocc-core) | [8.0.1.2](https://github.com/tpaviot/pythonocc-core/tree/6c0a2d8abd516b3142d19cb54bc278f6c264b4b0) | README · [Documentation repository](https://github.com/tpaviot/pythonocc-documentation) · linked demos |
| `occt` | [Open-Cascade-SAS/OCCT](https://github.com/Open-Cascade-SAS/OCCT) | [V8_0_1](https://github.com/Open-Cascade-SAS/OCCT/tree/b8f597c677811d1f9f4d8a97f5ae2825c0353a42) | README · `dox` · [Published guide](https://dev.opencascade.org/doc/overview) |
| `pythonocc-demos` | [tpaviot/pythonocc-demos](https://github.com/tpaviot/pythonocc-demos) | [7.8.1](https://github.com/tpaviot/pythonocc-demos/tree/fbc523e6c79335db148fe98e178faae6d5adcf31) | README · Examples in the source tree |
| `ezdxf` | [mozman/ezdxf](https://github.com/mozman/ezdxf) | [v1.4.5](https://github.com/mozman/ezdxf/tree/84ae31976940f99e6d5f4d3b2e9131da02b574fe) | README · `docs` · [Published docs](https://ezdxf.mozman.at/docs) |
| `analysis-situs` | [ssv/AnalysisSitus](https://gitlab.com/ssv/AnalysisSitus) | [v2026.1.1](https://gitlab.com/ssv/AnalysisSitus/-/tree/3c3ec3ff077ef71eaee39dc062e01aada475808f) | README · `docs` · [Project site](https://analysissitus.org/) |
| `freecad-sheetmetal` | [shaise/FreeCAD_SheetMetal](https://github.com/shaise/FreeCAD_SheetMetal) | [snapshot-cbf6595b68ad](https://github.com/shaise/FreeCAD_SheetMetal/tree/cbf6595b68ad015266923749c160c3555a72e1fd) | README · [Workbench wiki](https://wiki.freecad.org/SheetMetal_Workbench) |
| `jagua-rs` | [JeroenGar/jagua-rs](https://github.com/JeroenGar/jagua-rs) | [v1.1.0](https://github.com/JeroenGar/jagua-rs/tree/9a0b28d86ec05ef287c0b641269be83b6f29c230) | README · `docs` · [API docs](https://jeroengar.github.io/jagua-rs/jagua_rs/) |
| `sparrow` | [JeroenGar/sparrow](https://github.com/JeroenGar/sparrow) | [v0.3.0](https://github.com/JeroenGar/sparrow/tree/c5e64b3b7a0e102de851f44c1f8dd2520a30633b) | README · Linked jagua-rs notes |
| `cavalier-contours` | [jbuckmccready/cavalier_contours](https://github.com/jbuckmccready/cavalier_contours) | [0.9.0](https://github.com/jbuckmccready/cavalier_contours/tree/22887a824d22cd8ab50968a551f34cdb4508127f) | README · [API docs](https://docs.rs/cavalier_contours) |
| `clipper2` | [AngusJohnson/Clipper2](https://github.com/AngusJohnson/Clipper2) | [Clipper2_2.0.1](https://github.com/AngusJohnson/Clipper2/tree/21ebba05db8894f0c7217ad35ea518080f324946) | README · [Published manual](https://www.angusj.com/clipper2/Docs/Overview.htm) |
| `threejs` | [mrdoob/three.js](https://github.com/mrdoob/three.js) | [r186](https://github.com/mrdoob/three.js/tree/9b4a2ac29c63ccb43fd51c5661f2f873ac2c39b8) | README · `docs`, `manual` · [Published manual](https://threejs.org/manual/) |
| `three-mesh-bvh` | [gkjohnson/three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) | [v0.9.16](https://github.com/gkjohnson/three-mesh-bvh/tree/79dd84170de5066bcadff155a2d78fd243b1b14b) | README · `docs` · [Published API docs](https://gkjohnson.github.io/tools/docs/three-mesh-bvh/) |
| `online3dviewer` | [kovacsv/Online3DViewer](https://github.com/kovacsv/Online3DViewer) | [0.18.0](https://github.com/kovacsv/Online3DViewer/tree/0473d9befb60975ad1fd3b08e89c9649e647c8ea) | README · `docs` · [Published site](https://kovacsv.github.io/Online3DViewer) |
| `occt-import-js` | [kovacsv/occt-import-js](https://github.com/kovacsv/occt-import-js) | [0.0.23](https://github.com/kovacsv/occt-import-js/tree/c2148e54b456b571238d35cac037d304053d64b2) | README · Usage and API notes |
| `mlightcad` | [mlightcad/cad-viewer](https://github.com/mlightcad/cad-viewer) | [v1.7.7](https://github.com/mlightcad/cad-viewer/tree/9a5213ba389e0aa8f8477e72a8ebc67a1112fc5b) | README · `docs` · [Published docs](https://mlightcad.com/cad-viewer/docs/) |
| `dxf-viewer` | [vagran/dxf-viewer](https://github.com/vagran/dxf-viewer) | [v1.0.50](https://github.com/vagran/dxf-viewer/tree/1e429fe0977efdb92f663fa46e19e6db927315fc) | README · `docs` |
| `xyflow` | [xyflow/xyflow](https://github.com/xyflow/xyflow) | [xyflow-svelte-1.7.0](https://github.com/xyflow/xyflow/tree/3d35b57317576b0916c0bfeaaedd573aaacc2839) | README · Package documentation inventory |
| `assistant-ui` | [assistant-ui/assistant-ui](https://github.com/assistant-ui/assistant-ui) | [assistant-ui-react-0.15.31](https://github.com/assistant-ui/assistant-ui/tree/d8124e7b427021d977abf9aabc9a057705a81644) | README · `apps/docs` · [Published docs](https://www.assistant-ui.com/docs) |
| `inventree` | [inventree/InvenTree](https://github.com/inventree/InvenTree) | [1.6.1](https://github.com/inventree/InvenTree/tree/be488919e4928cf16140b85d77058115a89cb4ef) | README · `docs` · [Published docs](https://docs.inventree.org/) |
| `erpnext` | [frappe/erpnext](https://github.com/frappe/erpnext) | [v15.124.1](https://github.com/frappe/erpnext/tree/4e0dce9ea8d351cd7023ad5ed66faf3cdec0680e) | README · [User manual linked in README](https://erpnext.com/docs/user/manual/en/) |
| `docling` | [docling-project/docling](https://github.com/docling-project/docling) | [v2.142.1](https://github.com/docling-project/docling/tree/498c1b60fc2071b41e6da1719d0a85eb604113e0) | README · `docs` · [Published docs](https://docling-project.github.io/docling/) |
| `pydantic-ai` | [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai) | [v2.60.0](https://github.com/pydantic/pydantic-ai/tree/7bccbb8096be8249ebf0ed1d8f01a6fae7b20acb) | README · `docs` · [Published docs](https://pydantic.dev/docs/ai/) |
| `or-tools` | [google/or-tools](https://github.com/google/or-tools) | [v9.15](https://github.com/google/or-tools/tree/551ad10d94835c99e5e1e684500d3db398c0e345) | README · `tools/doc`, `cmake/docs` · scope to verify |
| `cadquery` | [CadQuery/cadquery](https://github.com/CadQuery/cadquery) | [v2.8.0](https://github.com/CadQuery/cadquery/tree/fb4c6d41863aee270c46ab64397f0d2675e74be0) | README · `doc` · [Published docs](https://cadquery.readthedocs.io/en/latest/) |
| `shapely` | [shapely/shapely](https://github.com/shapely/shapely) | [2.2.0](https://github.com/shapely/shapely/tree/229c71f7128713b37201f3c77336d32b52467454) | README · `docs` · [Published docs](https://shapely.readthedocs.io/) |
| `occt-import-js-occt` | [Open-Cascade-SAS/OCCT](https://github.com/Open-Cascade-SAS/OCCT) | [snapshot-d2abb6d84423](https://github.com/Open-Cascade-SAS/OCCT/tree/d2abb6d844231cb8f29be6894440874a4700e4a5) | README · `dox` in the historical tree |

### Gelso revisions to enroll

These are historical dependency findings. Their upstream Git tags were resolved during planning. Show the corresponding code in the library’s local-revision list once the exact commit has been fetched or its local copy verified. Keep a dependency’s local evidence visible before that happens.

| Gelso component | Dependency evidence | Source revision to enroll |
|---|---|---|
| STEP processor | `environment.yml` declares FreeCAD `0.21.2` | [FreeCAD 0.21.2](https://github.com/FreeCAD/FreeCAD/tree/b9bfa5c5507506e4515816414cd27f4851d00489) |
| STEP processor | `environment.yml` declares pythonocc-core `7.7.2` | [pythonocc-core 7.7.2](https://github.com/tpaviot/pythonocc-core/tree/c8f1d571ef751d6db021e7e49acf7f7e8ddc90c0) |
| DXF processor | `dxf_processor/requirements.txt` pins ezdxf `0.15.2` | [ezdxf v0.15.2](https://github.com/mozman/ezdxf/tree/8649cbe3a140e41b721aadac1053a43199cd2df0) |
| Frontend | `package.json` declares `^0.129.0` and `package-lock.json` resolves `0.129.0` | [Three.js r129](https://github.com/mrdoob/three.js/tree/d39d82999f0ac5cdd1b4eb9f4aba3f9626f32ab6) |
| STEP processor | Dockerfiles replace `Mod/Draft` with Gelso’s bundled `Draft/` | Cite the local files and build instructions. Record the bundle’s content identity. |
| STEP processor | The environment specifies the Python binding without an exact native OCCT package build | Native OCCT remains unresolved until build or package evidence supports an exact selection. |
| DXF processor | `dxf_processor/requirements.txt` also declares pyclipper | Record it as a distinct dependency and establish its upstream identity before enrollment. |

### Local inputs

| Root | Material and use |
|---|---|
| `~/projects/Gelso` | Read the STEP processor, DXF processor, frontend, API, CDK, and landing page components in place. Use environment files, requirements, package manifests and lockfiles, build recipes, imports, call sites, and bundled overrides to trace versions and usage. Use `docs/step-processor/`, `docs/dxf-processor/`, and `docs/current-system/` as private navigation. Record relative paths and locally verified digests where a Git identity is unavailable. |
| `~/projects/vulund/_archive/20261123-213834/dev-harness` | Use `references/sources.lock.json` for exact pins and origin data, `references/projects/` and `references/reading-plan.md` for reading routes, and `references/sources/` and receipts as optional seed material. Consult `tools/references.mjs` for acquisition behavior. Read these inputs in place and verify copied material before reuse. |
| `~/projects/vulund/_archive/20261123-213834/vulund` | Use the archived `docs/cad-kernel/step-audit/` as research navigation and verification input. Start with `operations.md` and `call-sites.tsv` to connect the area calculation and other operations to historical FreeCAD. Confirm paths and passages against Gelso and the pinned upstream trees. |

The Gelso and archive roots are configurable local inputs. Full public acquisition runs with the tracked manifest and public upstreams. Keep private content, machine-specific paths, downloads, and generated indexes out of tracked data.
