"""Independent planar oracle. Generate in continuous longitude before wrapping input."""
import json
import math
import subprocess
import sys
from copy import deepcopy
from pathlib import Path
from random import Random

import shapely
from shapely.affinity import translate
from shapely.geometry import MultiPolygon, Polygon, box, mapping, shape

SEED = 594013
ROOT = Path(__file__).resolve().parents[1]
ABS_LIMIT = 1e-8  # degrees squared


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def rect(x1, y1, x2, y2):
    return [(x1, y1), (x2, y1), (x2, y2), (x1, y2)]


def fixtures():
    # The first fixture has both a complete hole and one which becomes notches.
    yield "notches", Polygon(rect(165, -10, 192, 10), [
        rect(167, -4, 173, 4), rect(178, -6, 184, 5)])
    yield "seam-edge", Polygon(rect(176, -9, 180, 6))
    yield "seam-edge-west", Polygon(rect(-180, -6, -177, 9))
    yield "vertex", Polygon([(180, 2), (186, 0), (180, -5), (173, -1)])
    yield "seam-run", Polygon([(175, 0), (180, 0), (180, 2), (184, 3),
                               (185, 5), (174, 6)])
    yield "sliver", Polygon([(179.999999, 1), (180.000003, 2), (179.999999, 3)])
    yield "wide", Polygon(rect(95, -12, 271, 12))
    yield "touch-from-outside", Polygon([(-180, 1), (-174, -5), (-171, 7)])
    yield "inland", Polygon(rect(-40, -3, -20, 3), [rect(-30, -1, -29, 1)])
    yield "islands", MultiPolygon([Polygon(rect(178, -25, 181, -15)),
                                   Polygon(rect(177, 10, 188, 20))])


def synthetic(rng):
    # Each shape is built around x=0. Apply a shear, translate, reverse and
    # rotate ring start indices independently of the clipping implementation.
    def place(rings, x, y):
        reflection = rng.choice((-1, 1))
        shear = rng.uniform(-.24, .24)
        def move(ring):
            coords = [(round(x + reflection * u, 6), round(y + v + shear * u, 6))
                      for u, v in ring]
            if rng.randrange(2):
                coords.reverse()
            i = rng.randrange(len(coords))
            return coords[i:] + coords[:i]
        return Polygon(move(rings[0]), [move(h) for h in rings[1:]])

    for i in range(512):
        meridian = rng.choice((-180, 180))
        lon = meridian + rng.uniform(-.85, .85)
        lat = rng.uniform(-50, 40)
        n = rng.randint(2, 8)
        if i % 4 == 0:
            # One side has n separate teeth. Clipping this as one ring fails.
            ring = [(-12, 0)]
            for k in range(n):
                y = 4*k
                ring.extend([(rng.uniform(4, 11), y), (rng.uniform(4, 11), y+2)])
                if k < n-1:
                    ring.extend([(-6, y+2), (-6, y+4)])
            ring.append((-12, 4*n-2))
            holes = [rect(-11, 1, -7, 4*n-3)]
            if i % 8 == 0:
                holes.append(rect(-2, .5, 2, 1.5))
            yield "comb", place([ring, *holes], lon, lat)
        elif i % 4 == 1:
            count = 2*n + 10
            ring = []
            for j in range(count):
                theta = math.tau * (j + rng.uniform(.1, .9)) / count
                radius = rng.uniform(12, 16) if j % 2 else rng.uniform(6, 9)
                ring.append((radius*math.cos(theta), radius*math.sin(theta)))
            yield "star", place([ring, rect(-2, -2, 2, 2)], lon, lat)
        elif i % 4 == 2:
            holes = [rect(-10, -1, -8, 4*n-1), rect(8, -1, 10, 4*n-1)]
            for j in range(n):
                holes.append([(-4, j*4), (3, j*4+.4), (4, j*4+2), (-5, j*4+2.5)])
            yield "perforated", place([rect(-12, -2, 12, 4*n), *holes], lon, lat)
        else:
            # Both crossing vertices land exactly on the seam, unlike interpolation.
            diamond = [(0, -9), (8, -1), (0, 8), (-11, 2)]
            yield "multipart", MultiPolygon([
                place([diamond], meridian, lat),
                place([rect(-6, 14, 6, 21)], lon, lat),
                place([rect(-4, 10, 2, 14)], rng.uniform(-150, 150), lat)])


def pieces(g):
    if g.is_empty:
        return
    if g.geom_type == "Polygon":
        yield g
    elif g.geom_type in ("MultiPolygon", "GeometryCollection"):
        for part in g.geoms:
            yield from pieces(part)


def oracle(continuous):
    require(continuous.is_valid, "bad generator")
    out = []
    for k in (-360, 0, 360):
        slab = box(k-180, -90, k+180, 90)
        out.extend(translate(p, xoff=-k) for p in pieces(continuous.intersection(slab)))
    result = MultiPolygon(out)
    require(result.is_valid and abs(result.area - continuous.area) < ABS_LIMIT, "bad overlay")
    return result


def wrap(g):
    def recur(a):
        if isinstance(a[0], (int, float)):
            x, y = a
            return [round(x-360 if x > 180 else x+360 if x < -180 else x, 6), y]
        return [recur(p) for p in a]
    return {"type": g.geom_type, "coordinates": recur(mapping(g)["coordinates"])}


def check(expected, obj):
    require(obj["type"] == "MultiPolygon", "type")
    for polygon in obj["coordinates"]:
        for ring in polygon:
            require(len(ring) >= 4 and ring[0] == ring[-1], "closure")
            for p in ring:
                require(len(p) == 2 and all(type(z) in (float, int) and math.isfinite(z)
                                            for z in p), "coordinate")
                require(-180 <= p[0] <= 180 and -90 < p[1] < 90, "bounds")
            for a, b in zip(ring, ring[1:]):
                require(a != b and abs(a[0]-b[0]) < 180, "edge")
    result = shape(obj)
    require(result.is_valid and not result.is_empty, "validity")
    require(len(result.geoms) == len(expected.geoms), "components")
    require(sorted(len(p.interiors) for p in result.geoms) ==
            sorted(len(p.interiors) for p in expected.geoms), "holes")
    for poly in result.geoms:
        require(poly.exterior.is_ccw and not any(h.is_ccw for h in poly.interiors), "winding")
    diff = expected.symmetric_difference(result).area
    require(diff <= min(ABS_LIMIT, expected.area*1e-7), "overlay")
    return diff


def corruptions(ref):
    correct = json.loads(json.dumps(mapping(shapely.orient_polygons(ref))))
    check(ref, correct)

    def hole(c):
        return next(poly for poly in c if len(poly) > 1)

    def move_hole(g):
        # Preserve topology, winding, area and closure while changing placement.
        for point in hole(g["coordinates"])[1]:
            point[1] += .125

    attacks = {
        "type": lambda g: g.update(type="Polygon"),
        "closure": lambda g: g["coordinates"][0][0].pop(),
        "coordinate": lambda g: g["coordinates"][0][0][1].append(4),
        "bounds": lambda g: g["coordinates"][0][0][1].__setitem__(0, 181),
        "edge": lambda g: g["coordinates"][0][0].insert(1, g["coordinates"][0][0][0]),
        "validity": lambda g: g["coordinates"].append(deepcopy(g["coordinates"][0])),
        "components": lambda g: g["coordinates"].pop(),
        "holes": lambda g: hole(g["coordinates"]).pop(),
        "winding": lambda g: hole(g["coordinates"])[1].reverse(),
        "overlay": move_hole,
    }
    for reason, change in attacks.items():
        bad = deepcopy(correct)
        change(bad)
        try:
            check(ref, bad)
        except AssertionError as err:
            require(str(err) == reason, "wrong rejection for " + reason + ": " + str(err))
        else:
            raise AssertionError("missed " + reason)
    return len(attacks)


def main():
    cases = [*fixtures(), *synthetic(Random(SEED))]
    inputs = [wrap(g) for _, g in cases]
    expected = [oracle(g) for _, g in cases]
    negative = corruptions(expected[0])
    if sys.argv[1:] == ["--oracle-only"]:
        print("Validated independent corpus", len(cases), "corruptions", negative)
        return
    js = """
    import { readFileSync } from 'node:fs'
    import { cut } from './engine.mjs'
    import { lineage } from './tests/lineage.mjs'
    const results = JSON.parse(readFileSync(0,'utf8')).map(input => {
      try { const d=cut(input); lineage(d); return d.geometry }
      catch(e) { return {error:e.message} }
    })
    console.log(JSON.stringify(results))
    """
    results = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", js], cwd=ROOT, input=json.dumps(inputs), text=True))
    require(len(results) == len(cases), "missing results")
    diffs = []
    for i, (target, output) in enumerate(zip(expected, results)):
        try:
            require(isinstance(output, dict), "no output")
            require("error" not in output, output.get("error", ""))
            diffs.append(check(target, output))
        except Exception:
            print(json.dumps(dict(index=i, family=cases[i][0], input=inputs[i])), file=sys.stderr)
            raise
    print(json.dumps(dict(seed=SEED, shapely=shapely.__version__, geos=shapely.geos_version_string,
                          cases=len(cases), parts=sum(len(g.geoms) for g in expected),
                          holes=sum(len(p.interiors) for g in expected for p in g.geoms),
                          maxSymmetricDifference=max(diffs), negative=negative)))


if __name__ == "__main__":
    main()
