# Vulund CAD example library

Run from the repository root with Git, npm, Node.js 22.20+ and Python 3.11+.

```sh
./dev setup --with-cad-examples
./dev setup --with-refs --with-cad-examples
```

The default worktree-shared cache is `.local/cad-examples/` in the primary checkout. It holds 250 STEP models, 120 DXF drawings and their locked companions. Downloading the full collection takes approximately 374 MB on an empty cache. The verified files occupy 165 MB and the retained source ZIPs another 263 MB. The ZIPs allow recovery of individual archive members offline. Lock and acquisition reports are available in [catalog.lock.json](catalog.lock.json) and the cache's `receipts.jsonl`.

## Find an example

Open `.local/cad-examples/INDEX.md` and browse by operation, file format or evidence. For example, find `bending` to open the L-bracket STEP, its DXF flat pattern, and the bend assumptions. Use `index.jsonl` to select a case programmatically.

```sh
rg 'vulund/l-bracket|mfcad-bin-03|nist-mtc/plate' .local/cad-examples/index.jsonl
```

One row represents distinct CAD bytes. Use `group` and `related` to find equivalent designs, paired flat patterns and test outputs. `companions` contains source material and expectations. A reviewed fixture can have a geometric assertion and a proposed manufacturing route in the same row. Each assertion has its own evidence status. The [authored job definitions](fixtures/specimens.json) record the dimensions, cut roles, and shop assumptions, including the nesting input quantities. Use the listed formulas for analytic volumes in cubic millimetres. Readback uses an absolute tolerance of 0.00001 mm³.

MFCAD's native numeric face name indexes the supplied label list. The mapping of label numbers to semantic names is disputed. Use the pinned label files and reviewer output as numeric correspondence evidence. The labels are stored in a pickle format. The included review reads the integer-list instructions without executing the pickle. For the NIST plate, follow the run and NC evidence in the row. The log supplies a program name. Exact revision correspondence and whole-job duration remain unknown.

## Offline verification and local inputs

```sh
python3 tools/cad-examples/sync_examples.py --offline
python3 tools/cad-examples/sync_examples.py --archive ~/projects/vulund/_archive/20261123-213834/dev-harness
python3 tools/cad-examples/sync_examples.py --offline --gelso ~/projects/Gelso
```

Retry `./dev setup --with-cad-examples` when a required asset is missing or fails verification. Intact assets are reused. The previous verified indexes remain available during recovery. `--archive` can seed matching bytes from the old harness, a source library checkout cache such as `.local/refs`, or an installed example cache. `--gelso` reads a private tree in place and records its local paths only in `private-gelso.jsonl` in the ignored cache. Both are explicit opt-ins. Use `VULUND_CAD_EXAMPLES_CACHE` or `--cache` for a different cache directory.

## Smoke and readback checks

The 24 cases labeled `smoke` are Vulund-owned. Their bytes and expectations are in [fixtures/](fixtures/) and are available before running setup. Controls 01–12 came from the archived Vulund dev-harness stock controls, with their original expectation records. The remaining examples are authored here. Git tracks the catalog, tools and Vulund-owned fixtures.

```sh
python3 -m unittest discover -s tools/cad-examples -p 'test_*.py'
# Run with an environment that has pythonocc and ezdxf available
python tools/cad-examples/verify_geometry.py --smoke
python tools/cad-examples/verify_geometry.py --mfcad-cache .local/cad-examples
```

`fixtures/generate.py OUTPUT_DIRECTORY` can re-export the new specimens using pythonocc and ezdxf. The committed fixture bytes carry the revision's exact pins. CAD/DXF exporters may include timestamps or IDs in a re-export. Compare geometry and review changed digests before replacing fixtures. Upstream geometry, annotations and NC files are reference data.
