"""Regenerate Vulund's authored manufacturing examples with pythonocc and ezdxf."""
import argparse
import math
from pathlib import Path
import re

import ezdxf
from OCC.Core.BRepAlgoAPI import BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse
from OCC.Core.BRepBuilderAPI import (
    BRepBuilderAPI_MakeEdge,
    BRepBuilderAPI_MakeFace,
    BRepBuilderAPI_MakePolygon,
    BRepBuilderAPI_MakeWire,
)
from OCC.Core.BRepPrimAPI import (
    BRepPrimAPI_MakeBox,
    BRepPrimAPI_MakeCylinder,
    BRepPrimAPI_MakePrism,
    BRepPrimAPI_MakeRevol,
)
from OCC.Core.GC import GC_MakeArcOfCircle
from OCC.Core.IFSelect import IFSelect_RetDone
from OCC.Core.STEPCAFControl import STEPCAFControl_Writer
from OCC.Core.STEPControl import STEPControl_AsIs, STEPControl_Writer
from OCC.Core.TCollection import TCollection_ExtendedString
from OCC.Core.TDocStd import TDocStd_Document
from OCC.Core.TopLoc import TopLoc_Location
from OCC.Core.TopoDS import TopoDS_Compound
from OCC.Core.BRep import BRep_Builder
from OCC.Core.XCAFDoc import XCAFDoc_DocumentTool
from OCC.Core.gp import gp_Ax1, gp_Dir, gp_Pnt, gp_Vec


def box(size, origin=(0, 0, 0)):
    return BRepPrimAPI_MakeBox(gp_Pnt(*origin), *size).Shape()


def cut(shape, tool):
    return BRepAlgoAPI_Cut(shape, tool).Shape()


def bore(shape, x, y, radius, depth, z=0):
    tool = BRepPrimAPI_MakeCylinder(radius, depth).Shape().Moved(
        TopLoc_Location(translation(x, y, z))
    )
    return cut(shape, tool)


def translation(x, y, z):
    from OCC.Core.gp import gp_Trsf

    transform = gp_Trsf()
    transform.SetTranslation(gp_Vec(x, y, z))
    return transform


def polygon(points):
    wire = BRepBuilderAPI_MakePolygon()
    for point in points:
        wire.Add(gp_Pnt(*point))
    wire.Close()
    return BRepBuilderAPI_MakeFace(wire.Wire()).Face()


def bend(width, y, side):
    # The tangent center is (y, 4), with outer radius 4 and inner radius 2.
    outer, inner = 4, 2
    diagonal = math.sqrt(0.5)
    a, b, c, d = [gp_Pnt(0, u, v) for u, v in (
        (y, 0), (y + side * outer, 4), (y + side * inner, 4), (y, 2),
    )]
    first_mid = gp_Pnt(0, y + side * outer * diagonal, 4 - outer * diagonal)
    second_mid = gp_Pnt(0, y + side * inner * diagonal, 4 - inner * diagonal)
    perimeter = BRepBuilderAPI_MakeWire()
    for edge in (
        BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(a, first_mid, b).Value()).Edge(),
        BRepBuilderAPI_MakeEdge(b, c).Edge(),
        BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(c, second_mid, d).Value()).Edge(),
        BRepBuilderAPI_MakeEdge(d, a).Edge(),
    ):
        perimeter.Add(edge)
    return BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(perimeter.Wire()).Face(), gp_Vec(width, 0, 0)).Shape()


def bent_channel(two_bends):
    part = box((60, 32, 2))
    part = BRepAlgoAPI_Fuse(part, bend(60, 32, 1)).Shape()
    part = BRepAlgoAPI_Fuse(part, box((60, 2, 16), (0, 34, 4))).Shape()
    if two_bends:
        part = BRepAlgoAPI_Fuse(part, bend(60, 0, -1)).Shape()
        part = BRepAlgoAPI_Fuse(part, box((60, 2, 16), (0, -4, 4))).Shape()
    return part


def turned(profile):
    face = polygon([(r, 0, z) for r, z in profile])
    return BRepPrimAPI_MakeRevol(face, gp_Ax1(gp_Pnt(), gp_Dir(0, 0, 1)), 2 * math.pi).Shape()


def write_step(path, *shapes):
    writer = STEPControl_Writer()
    for shape in shapes:
        assert writer.Transfer(shape, STEPControl_AsIs) == IFSelect_RetDone
    assert writer.Write(str(path)) == IFSelect_RetDone


def weldment(path):
    document = TDocStd_Document(TCollection_ExtendedString("BinXCAF"))
    tool = XCAFDoc_DocumentTool.ShapeTool(document.Main())
    assembly = TopoDS_Compound()
    BRep_Builder().MakeCompound(assembly)
    root = tool.AddShape(assembly, True)
    tool.AddComponent(root, tool.AddShape(box((60, 35, 4)), False), TopLoc_Location())
    tool.AddComponent(root, tool.AddShape(box((60, 4, 22)), False),
                      TopLoc_Location(translation(0, 15, 4)))
    tool.UpdateAssemblies()
    writer = STEPCAFControl_Writer()
    assert writer.Transfer(document)
    assert writer.Write(str(path)) == IFSelect_RetDone


def make_step(folder):
    plate = bore(bore(box((80, 45, 4)), 15, 22.5, 4, 4), 65, 22.5, 4, 4)
    write_step(folder / "flat-cut-plate.step", plate)
    write_step(folder / "l-bracket.step", bent_channel(False))
    write_step(folder / "u-channel.step", bent_channel(True))
    weldment(folder / "welded-bracket.step")
    housing = cut(box((70, 50, 20)), box((50, 30, 14), (10, 10, 6)))
    for x in (5, 65):
        for y in (5, 45):
            housing = bore(housing, x, y, 2, 20)
    write_step(folder / "milled-housing.step", housing)
    drilled = bore(box((40, 32, 24)), 15, 12, 3, 24)
    side_hole = BRepPrimAPI_MakeCylinder(2.5, 10).Shape()
    from OCC.Core.gp import gp_Trsf

    orient = gp_Trsf()
    orient.SetRotation(gp_Ax1(gp_Pnt(), gp_Dir(0, 1, 0)), math.pi / 2)
    orient.SetTranslationPart(gp_Vec(0, 23, 12))
    write_step(folder / "two-setup-block.step", cut(drilled, side_hole.Moved(TopLoc_Location(orient))))
    write_step(folder / "turned-shaft.step", turned([(0, 0), (9, 0), (10, 1), (10, 28), (7, 28), (7, 49), (6, 50), (0, 50)]))
    write_step(folder / "turned-bushing.step", turned([(5, 0), (11, 0), (12, 1), (12, 5), (9, 5), (9, 20), (5, 20)]))
    open_face = polygon([(0, 0, 0), (30, 0, 0), (30, 20, 0), (0, 20, 0)])
    write_step(folder / "open-shell.step", open_face)
    # Corrupt only the second product's representation. The first root retains its solid.
    path = folder / "mixed-root.step"
    write_step(path, box((4, 5, 6)), box((8, 9, 10), (20, 0, 0)))
    content = path.read_text()
    matches = list(re.finditer(r"(MANIFOLD_SOLID_BREP\('[^']*',)#\d+", content))
    assert len(matches) == 2
    match = matches[1]
    path.write_text(content[:match.start()] + match[1] + "$" + content[match.end():])
    (folder / "malformed.step").write_text("ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('unfinished")


def drawing():
    doc = ezdxf.new("R2010", units=4)
    for name in ("CUT", "BEND", "ETCH", "ANNOTATION", "STOCK"):
        doc.layers.new(name)
    return doc


def rectangle(model, width, height, x=0, y=0, layer="CUT"):
    model.add_lwpolyline([(x, y), (x + width, y), (x + width, y + height), (x, y + height)],
                         close=True, dxfattribs={"layer": layer})


def make_dxf(folder):
    doc = drawing()
    rectangle(doc.modelspace(), 80, 45)
    for x in (15, 65):
        doc.modelspace().add_circle((x, 22.5), 4, dxfattribs={"layer": "CUT"})
    doc.saveas(folder / "flat-cut-plate.dxf")
    for name, bends in (("l-bracket", 1), ("u-channel", 2)):
        allowance = math.pi / 2 * (2 + 0.4 * 2)
        doc = drawing()
        model = doc.modelspace()
        rectangle(model, 60, 32 + bends * (16 + allowance))
        for y in ([32 + allowance / 2] if bends == 1 else [16 + allowance / 2, 48 + 1.5 * allowance]):
            model.add_line((0, y), (60, y), dxfattribs={"layer": "BEND"})
        doc.saveas(folder / (name + ".dxf"))
    doc = drawing()
    rectangle(doc.modelspace(), 60, 35)
    doc.saveas(folder / "welded-bracket-base.dxf")
    doc = drawing()
    model = doc.modelspace()
    rectangle(model, 200, 100, layer="STOCK")
    rectangle(model, 40, 25, 5, 5)
    rectangle(model, 30, 20, 55, 5)
    doc.saveas(folder / "nesting-job.dxf")
    doc = drawing()
    model = doc.modelspace()
    rectangle(model, 50, 25)
    model.add_line((8, 8), (25, 8), dxfattribs={"layer": "ETCH"})
    model.add_text("PART A", dxfattribs={"layer": "ANNOTATION", "insert": (8, 14)})
    doc.saveas(folder / "mixed-cut-etch.dxf")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    folder = parser.parse_args().output
    folder.mkdir(parents=True, exist_ok=True)
    make_step(folder)
    make_dxf(folder)
