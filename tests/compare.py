"""One batch, six cutting strategies. Use stdout for results and argv[1] for timings."""
import json
import random
import subprocess
import sys
import time
from pathlib import Path

import shapely
from shapely.affinity import translate
from shapely.geometry import MultiPolygon, Polygon, box, shape

ROOT = Path(__file__).resolve().parents[1]
SEED = 520937
PER_GROUP = 36
AREA_LIMIT = 1e-8  # absolute planar symmetric difference, square degrees
GROUPS = ("control", "narrow", "wide", "comb", "opened", "closed")


def build(group, i, rng):
    """Generate a known planar source, then encode each input longitude in [-180,180]."""
    y = rng.randint(-5800, 4200) / 100
    n = rng.randint(3, 7)
    h = 2 * n - 1
    # Alternate ranges for the challenging topology cases independently of orientation.
    wide = group == "wide" or (group not in ("narrow", "control") and i % 2 == 1)
    lo, hi = (3000, 7600) if wide else (410, 810)
    a, b = rng.randint(lo, hi) / 100, rng.randint(lo, hi) / 100
    left, right = 180 - a, 180 + b
    outer = [(left, 0), (right, 0)]
    holes = []
    if group == "control":
        right = 180 - a / 2
        outer = [(left, 0), (right, 0)]
    if group == "comb":
        for j in range(1, h, 2):
            outer.extend([(right, j), (180 - a / 2, j), (180 - a / 2, j + 1), (right, j + 1)])
        outer.extend([(right, h), (left, h)])
    else:
        # Oblique edges exercise latitude interpolation.
        outer[1] = (right, 0.23)
        outer.extend([(right, h), (left, h - 0.31)])
    if group == "opened":
        holes.append([(179, 1), (179, h - 1), (181, h - 1.2), (181, 1.15)])
    if group in ("opened", "closed"):
        holes.append([(177, 1), (177, h - 1), (178, h - 1), (178, 1)])
    if group == "closed":
        holes.append([(182, 1), (182, h - 1), (183, h - 1), (183, 1)])
    rings = []
    for ring in [outer, *holes]:
        ring = [(round(x, 6), round(y + v, 6)) for x, v in ring]
        if i % 4 >= 2:
            ring.reverse()
        # Vary starting vertices across wide/narrow and winding groups.
        start = i // 4 % len(ring)
        ring = ring[start:] + ring[:start]
        rings.append(ring + [ring[0]])
    source = Polygon(rings[0], rings[1:])
    assert source.is_valid and source.bounds[2] - source.bounds[0] < 180
    wrapped = [[[round(x - 360 if x > 180 else x, 6), y] for x, y in ring] for ring in rings]
    return {"type": "Polygon", "coordinates": wrapped}, source


def overlay(source):
    parts = []
    for shift in (0, 360):
        slab = source.intersection(box(shift - 180, -90, shift + 180, 90))
        if not slab.is_empty:
            moved = translate(slab, xoff=-shift)
            parts.extend(moved.geoms if isinstance(moved, MultiPolygon) else [moved])
    result = MultiPolygon(parts)
    assert result.is_valid and abs(result.area - source.area) < AREA_LIMIT
    return result


def simple_clip(geometry):
    """Sutherland-Hodgman per ring and side. Does not reconnect distinct faces."""
    rings = [[(x if x >= 0 else x + 360, y) for x, y in r] for r in geometry["coordinates"]]
    parts = []
    for shift in (0, 360):
        clipped = []
        for ring in rings:
            points = []
            for (x, y), (u, v) in zip(ring, ring[1:]):
                if (x < 180) != (u < 180):
                    points.append((180 - shift, y + (v - y) * (180 - x) / (u - x)))
                if (u < 180) == (shift == 0):
                    points.append((u - shift, v))
            if points:
                clipped.append(points + [points[0]])
        if clipped:
            parts.append(clipped)
    return {"type": "MultiPolygon", "coordinates": parts}


def gdal(batch, offset):
    data = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"idx": i}, "geometry": g}
        for i, g in enumerate(batch)
    ]}
    args = ["ogr2ogr", "-f", "GeoJSON", "-t_srs", "EPSG:4326", "-wrapdateline"]
    if offset is not None:
        args += ["-datelineoffset", str(offset)]
    args += ["-lco", "COORDINATE_PRECISION=15", "/vsistdout/", "/vsistdin/"]
    output = json.loads(subprocess.run(args, input=json.dumps(data), text=True, stdout=subprocess.PIPE,
                                       check=True, timeout=30).stdout)
    results = [None] * len(batch)
    for feature in output["features"]:
        index = feature["properties"]["idx"]
        assert results[index] is None
        results[index] = feature["geometry"]
    return results


def node(batch):
    bridge = """
      import {readFileSync} from 'node:fs'
      import {cut} from './engine.mjs'
      const data = JSON.parse(readFileSync(0,'utf8'))
      console.log(JSON.stringify(data.map(item=>cut(item).geometry)))
    """
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", bridge],
                                    cwd=ROOT, input=json.dumps(batch), text=True,
                                    stdout=subprocess.PIPE, check=True, timeout=30).stdout)


def check(result, reference):
    if not result or result.get("type") not in ("Polygon", "MultiPolygon"):
        return "missing", None
    geom = shape(result)
    if geom.is_empty or not geom.is_valid:
        return "invalid", None
    polys = [geom] if isinstance(geom, Polygon) else list(geom.geoms)
    for p in polys:
        for r in [p.exterior, *p.interiors]:
            if any(abs(x) > 180 or abs(y) > 90 for x, y in r.coords):
                return "range", None
            if any(abs(a[0] - b[0]) > 180 for a, b in zip(r.coords, r.coords[1:])):
                return "jump", None
    if sorted(len(p.interiors) for p in polys) != sorted(len(p.interiors) for p in reference.geoms):
        return "topology", None
    delta = geom.symmetric_difference(reference).area
    return ("pass" if delta <= AREA_LIMIT else "overlay"), delta


def main():
    rng = random.Random(SEED)
    labels = [group for group in GROUPS for _ in range(PER_GROUP)]
    batch, sources = zip(*(build(g, i % PER_GROUP, rng) for i, g in enumerate(labels)))
    refs = list(map(overlay, sources))
    methods = {"ringwise": lambda b: list(map(simple_clip, b)),
               "gdalDefault": lambda b: gdal(b, None),
               "gdal90": lambda b: gdal(b, 90),
               "gdal179": lambda b: gdal(b, 179),
               # All cases lie on the Pacific sheet. Give GDAL the same hint as simple_clip.
               "gdalPacific": lambda b: gdal([{"type": "Polygon", "coordinates": [
                   [[x if x >= 0 else x + 360, y] for x, y in ring]
                   for ring in item["coordinates"]]} for item in b], None),
               "seamtrace": node}
    metrics = {"gdal": subprocess.check_output(["ogr2ogr", "--version"], text=True).strip(),
               "shapely": shapely.__version__, "geos": shapely.geos_version_string,
               "batch_ms": {}, "max_comparable_delta": {}}
    summary = {"seed": SEED, "casesPerGroup": PER_GROUP, "cases": len(batch),
               "absoluteAreaLimit": AREA_LIMIT, "methods": {}}
    for name, run in methods.items():
        start = time.perf_counter()
        results = run(batch)
        metrics["batch_ms"][name] = round(1000 * (time.perf_counter() - start), 3)
        assert len(results) == len(batch)
        counts = {g: {} for g in GROUPS}
        first = {}
        errors = []
        passed = 0
        for i, (group, result, ref) in enumerate(zip(labels, results, refs)):
            reason, delta = check(result, ref)
            counts[group][reason] = counts[group].get(reason, 0) + 1
            if delta is not None:
                errors.append(delta)
            if reason == "pass":
                passed += 1
            elif reason not in first:
                first[reason] = {"i": i, "group": group, "input": batch[i], "result": result}
        metrics["max_comparable_delta"][name] = max(errors, default=None)
        summary["methods"][name] = {"pass": passed, "groups": counts, "firstFailures": first}
    print(json.dumps(summary, indent=2, allow_nan=False))
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(json.dumps(metrics, indent=2, allow_nan=False) + "\n")
    assert summary["methods"]["seamtrace"]["pass"] == len(batch)


if __name__ == "__main__":
    main()
