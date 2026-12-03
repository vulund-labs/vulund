"""Check authored CAD fixtures and optionally review one MFCAD model per bin.

Requires pythonocc and ezdxf. No network requests or file writes.
"""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import pickletools
import re

import ezdxf
from OCC.Core.BRepCheck import BRepCheck_Analyzer
from OCC.Core.BRepGProp import brepgprop
from OCC.Core.GProp import GProp_GProps
from OCC.Core.IFSelect import IFSelect_RetDone
from OCC.Core.STEPControl import STEPControl_Reader
from OCC.Core.StepRepr import StepRepr_RepresentationItem
from OCC.Core.TopAbs import TopAbs_FACE, TopAbs_SOLID
from OCC.Core.TopExp import TopExp_Explorer
from OCC.Core.TopoDS import topods

HERE = Path(__file__).resolve().parent
FIXTURES = HERE / "fixtures"
VOLUME_TOLERANCE = 1e-5
DXF_TOLERANCE = 1e-8


def topology(shape, kind):
    explorer = TopExp_Explorer(shape, kind)
    while explorer.More():
        yield explorer.Current()
        explorer.Next()


def reader_for(path):
    reader = STEPControl_Reader()
    status = reader.ReadFile(str(path))
    return reader, status


def volume(shape):
    props = GProp_GProps()
    brepgprop.VolumeProperties(shape, props)
    return props.Mass()


def area(shape):
    props = GProp_GProps()
    brepgprop.SurfaceProperties(shape, props)
    return props.Mass()


def geometry_assertions():
    # Computed from construction dimensions and analytic primitives.
    return {
        "01-box": (1, 6000),
        "02-cylinder": (1, 250 * math.pi),
        "03-through-hole": (1, 4800 - 144 * math.pi / 4),
        "04-inch-box": (1, 25.4 ** 3),
        "05-nested-assembly": (3, 72),
        "06-thousand-occurrences": (1000, 24000),
        "flat-cut-plate": (1, 14400 - 128 * math.pi),
        "l-bracket": (1, 5760 + 180 * math.pi),
        "u-channel": (1, 7680 + 360 * math.pi),
        "welded-bracket": (2, 13680),
        "milled-housing": (1, 49000 - 320 * math.pi),
        "two-setup-block": (1, 30720 - 278.5 * math.pi),
        "turned-shaft": (1, (2700 + 1029 + 398 / 3) * math.pi),
        "turned-bushing": (1, (1291 + 397 / 3) * math.pi),
        "open-shell": (0, 0),
        "mixed-root": (1, 120),
    }


def verify_step(paths, expected):
    for path in paths:
        reader, status = reader_for(path)
        if path.stem == "malformed":
            assert status != IFSelect_RetDone, path
            continue
        assert status == IFSelect_RetDone, path
        if path.stem == "mixed-root":
            assert reader.NbRootsForTransfer() == 2
            reader.TransferOneRoot(2)
            assert sum(len(list(topology(reader.Shape(i), TopAbs_FACE)))
                       for i in range(1, reader.NbShapes() + 1)) == 0
            reader.ClearShapes()
            assert reader.TransferOneRoot(1)
            assert math.isclose(volume(reader.Shape(1)), 120, abs_tol=VOLUME_TOLERANCE)
            reader.ClearShapes()
        assert reader.TransferRoots() >= 1, path
        shape = reader.OneShape()
        solids, mass = expected[path.stem]
        assert len(list(topology(shape, TopAbs_SOLID))) == solids, path
        assert math.isclose(volume(shape), mass, rel_tol=0, abs_tol=VOLUME_TOLERANCE), (path, volume(shape), mass)
        assert BRepCheck_Analyzer(shape).IsValid(), path
        if path.stem == "open-shell":
            assert len(list(topology(shape, TopAbs_FACE))) == 1, path
            assert math.isclose(area(shape), 600, abs_tol=DXF_TOLERANCE), path
        if path.stem in {"05-nested-assembly", "06-thousand-occurrences", "welded-bracket"}:
            source = path.read_text(encoding="ascii")
            definitions = 2 if path.stem == "welded-bracket" else 1
            subassembly = int(path.stem == "05-nested-assembly")
            assert source.count("MANIFOLD_SOLID_BREP(") == definitions, path
            assert source.count("NEXT_ASSEMBLY_USAGE_OCCURRENCE(") == solids + subassembly, path


def edge(entity):
    return tuple(sorted(tuple(point)[:2] for point in (entity.dxf.start, entity.dxf.end)))


def check_digit(model, x, y, expected):
    pixels = {(int(round(a[0] - x)), int(round(y - a[1]))) for a, b in map(edge, model.query("LINE"))
              if x <= a[0] < x + 3 and y - 4 <= a[1] <= y and abs(b[0] - a[0] - 0.8) < 1e-6}
    assert pixels == {(column, row) for row, text in enumerate(expected)
                      for column, pixel in enumerate(text) if pixel == "1"}


def sizes(model):
    result = []
    for outline in model.query("LWPOLYLINE"):
        assert outline.closed
        x, y = zip(*outline.get_points("xy"))
        result.append((max(x) - min(x), max(y) - min(y)))
    return result


def verify_dxf(paths, definitions):
    for path in paths:
        if path.stem == "12-truncated":
            assert len(path.read_text().splitlines()) % 2 == 1
            try:
                ezdxf.readfile(path)
            except ezdxf.DXFError:
                continue
            raise AssertionError(f"unexpectedly accepted {path}")
        drawing = ezdxf.readfile(path)
        model = drawing.modelspace()
        native_text = [e.dxf.text for e in model.query("TEXT")]
        if path.stem == "07-native-table":
            assert native_text == ["ALU", "QTY 3"] and len(model.query("LINE")) == 6
        elif path.stem == "08-outlined-table":
            assert not native_text and len(model.query("LINE")) == 70
            check_digit(model, 48, 17, ["111", "001", "111", "001", "111"])
        elif path.stem == "09-conflicting-quantity":
            assert native_text == ["QTY 3"]
            check_digit(model, 16, 15, ["101", "101", "111", "001", "001"])
        elif path.stem == "10-open-profile":
            assert len(model) == 3
            assert sorted(Counter(point for entity in model for point in edge(entity)).values()) == [1, 1, 2, 2]
        elif path.stem == "11-duplicate-edge":
            assert sorted(Counter(map(edge, model)).values()) == [1, 1, 2]
        else:
            expected = definitions[path.name]["expected"]
            assert drawing.units == 4 and Counter(e.dxf.layer for e in model) == expected["layers"], path
            dimensions = sizes(model)
            assert all(math.isclose(actual, target, rel_tol=0, abs_tol=DXF_TOLERANCE)
                       for actual, target in zip(dimensions[0], expected["outerSizeMm"])), path
            if "holeCentersMm" in expected:
                circles = model.query("CIRCLE")
                assert [list(e.dxf.center)[:2] for e in circles] == expected["holeCentersMm"]
                assert {e.dxf.radius for e in circles} == {expected["holeRadiusMm"]}
            if "partDimensionsMm" in expected:
                assert list(map(list, dimensions[1:])) == expected["partDimensionsMm"]
            if "etchLengthMm" in expected:
                start, end = edge(model.query("LINE")[0])
                assert math.dist(start, end) == expected["etchLengthMm"]
                assert native_text == [expected["annotationText"]]


def numeric_labels(path):
    # The upstream file is a pickle. Read only the locked integer-list representation.
    ops = list(pickletools.genops(path.read_bytes()))
    names = [op.name for op, _, _ in ops]
    if names[:4] != ["PROTO", "EMPTY_LIST", "BINPUT", "MARK"] or names[-2:] != ["APPENDS", "STOP"]:
        raise ValueError(f"unexpected annotation framing in {path}")
    if set(names[4:-2]) != {"BININT1"}:
        raise ValueError(f"unexpected annotation type in {path}")
    return [value for _, value, _ in ops[4:-2]]


def source_face_names(path):
    return {int(entity): int(name) for entity, name in
            re.findall(r"#(\d+)\s*=\s*ADVANCED_FACE\('([0-9]+)'", path.read_text(encoding="ascii"))}


def face_correspondence(path, labels, source):
    reader, status = reader_for(path)
    assert status == IFSelect_RetDone and reader.TransferRoots() == 1, path
    mapped = {}
    for face in topology(reader.OneShape(), TopAbs_FACE):
        entity = reader.WS().TransferReader().EntityFromShapeResult(topods.Face(face), 1)
        name = int(StepRepr_RepresentationItem.DownCast(entity).Name().ToCString())
        assert name == source[reader.StepModel().Number(entity)] and name not in mapped, path
        assert area(face) > 0, path
        mapped[name] = labels[name]
    assert set(mapped) == set(range(len(labels))), path
    return mapped


def verify_mfcad(cache, catalog):
    for bin_id in range(15):
        tag = f"mfcad-bin-{bin_id:02}"
        rows = [x for x in catalog["examples"] if tag in x["tags"]]
        assert len(rows) == 8, tag
        for row in rows:
            step_path = cache / row["path"]
            raw_labels = numeric_labels(cache / row["companions"][0])
            face_names = source_face_names(step_path).values()
            assert bin_id in raw_labels and sorted(face_names) == list(range(len(raw_labels))), row["id"]
        simple = min(rows, key=lambda row: (len(set(Path(row["path"]).stem.split("-")[:-1])), row["path"]))
        path = cache / simple["path"]
        labels = numeric_labels(cache / simple["companions"][0])
        source = source_face_names(path)
        source_map = dict(enumerate(labels))
        assert face_correspondence(path, labels, source) == source_map
        assert set(labels) == {bin_id, 15}, path
        a = labels.index(bin_id)
        b = labels.index(15)
        swapped = labels.copy()
        swapped[a], swapped[b] = swapped[b], swapped[a]
        assert Counter(swapped) == Counter(labels)
        assert face_correspondence(path, swapped, source) != source_map
        print(f"{tag} · {path.name} · {len(labels)} face associations")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--smoke", action="store_true", help="check only the 12+12 smoke examples")
    parser.add_argument("--mfcad-cache", type=Path, help="also review installed MFCAD face correspondence")
    args = parser.parse_args()
    catalog = json.loads((HERE / "catalog.lock.json").read_text(encoding="utf-8"))
    definitions = json.loads((FIXTURES / "specimens.json").read_text(encoding="utf-8"))
    fixtures = [row for row in catalog["examples"] if row["source"] == "vulund" and (row["smoke"] or not args.smoke)]
    steps = [FIXTURES / Path(row["path"]).name for row in fixtures if row["format"] == "step"]
    dxfs = [FIXTURES / Path(row["path"]).name for row in fixtures if row["format"] == "dxf"]
    verify_step(steps, geometry_assertions())
    verify_dxf(dxfs, definitions)
    print(f"Verified {len(steps)} STEP and {len(dxfs)} DXF fixtures")
    if args.mfcad_cache:
        verify_mfcad(args.mfcad_cache, catalog)


if __name__ == "__main__":
    main()
