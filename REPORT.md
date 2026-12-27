# Finding the right side of a cut

[RFC 7946 §3.1.9](https://www.rfc-editor.org/rfc/rfc7946.html#section-3.1.9) recommends cutting antimeridian crossings. GDAL and the antimeridian package already cover substantial GIS workflows. The use case here is a map maintainer reviewing a small geometry before sharing it. Demand for a provenance inspector is a hypothesis. No user study was conducted.

## Construction

1. Unwrap each ring by minimizing successive longitude changes. Align holes to the shell's continuous sheet. Reject exactly 180° steps, excessive extent, intersections and invalid containment. Input ring order identifies holes. Winding can be reversed.
2. Keep the filled region to the left of every directed edge. Split crossing segments and keep existing meridian runs on their interior side. Integer picodegrees and BigInt determinants avoid tolerance-based orientation decisions. Divide the intersection numerator by the longitude span and round to nearest picodegree, ties away from zero. Reject a collision with another cut or meridian vertex.
3. At each side, find edge ends missing a successor or predecessor. In increasing latitude, intervals alternate outside and inside because the finite region starts outside and its simple boundaries cross at these unmatched ends. Add northbound closures at +180° and southbound mates at −180°. A hole crossing the seam interrupts a filled interval. Traversing the directed cycles therefore forms notches and can yield multiple outer rings.
4. Assign clockwise holes to their enclosing counterclockwise shell. Check separation, containment, bounds, paired intervals and area. Validation is quadratic in vertex count. The explicit cap keeps the synchronous browser workflow small. Separated components can look tiny in a shared viewport.

For output ring `geometry.coordinates[i][j]`, `lineage[i][j][k]` describes the edge from point k to k+1. It gives zero-based input polygon, ring and edge with a direction flag, or a seam index. A seam's from and to fields identify adjoining source edges. Its mate has the opposite longitude. Already split input on opposite map edges stays separate. No seam is inferred there. The unwrapped field is diagnostic and may exceed ±180°.

Area uses signed integer shoelace sums before conversion to square degrees. A rounded crossing perturbs twice the area by at most half a grid step times its horizontal span. The internal guard allows one grid step per input edge over 180°. The separate delta uses integer differences before display rounding. Very thin polygons can have a large relative error. The software does not certify geodesic accuracy or repair a mistaken interpretation of the original region.

## Measurements

Linux x86-64, AMD EPYC 9V74, Node 24.22.3, Python 3.12.14, GDAL 3.10.3, Shapely 2.1.2, GEOS 3.13.1, Chromium 156. Runs use the CPU. All generated cases are synthetic except for the separate reconstructed Fiji replay. That replay checks an exact edge multiset including meridian endpoints. It does not establish interpolation accuracy on unknown coastlines.

- [Independent overlay](reference.json) used 10 fixed and 512 generated geometries (seed 594013). The generator builds continuous sources before wrapping. GEOS intersects those sources with 360° slabs. All 522 matched, with 1,927 pieces, 386 holes and a maximum symmetric difference of 3.60 × 10⁻¹¹ deg². The limit was the smaller of 10⁻⁸ deg² and 10⁻⁷ of reference area. Checks include validity, winding, jumps, component count and hole counts. Independent segment projections check provenance coverage and seam adjacency. Ten corrupted outputs were caught, including an area-preserving shift of a hole.
- [Node checks](performance.json) rejected 21 malformed or unsupported cases and six altered reports. The 600 serial cuts of the 30-vertex inlets example took 134 ms. One 2,800-vertex ellipse took 63 ms. Peak process RSS was 52.34 MiB. The 10 s and 384 MiB thresholds are test budgets, not bounds for all inputs.
- The browser test exercises the actual project subpath at 1280 × 940 and emulated 390 × 844. It tests three views, language, touch and keyboard, invalidation, reset, downloads against Node, reload, resource requests, console errors and selected axe WCAG A/AA rules. It cannot establish full accessibility or compatibility with every device.

### Same-input comparison

[Counts and first failures](results.json) and [batch timings](timing.json) use seed 520937. Six families with 36 cases each cover controls, narrow and wide crossings, combs, opened holes and two retained holes. Each strategy gets the same 216 wrapped geometries in one batch on the same host. External calls have a 30 s timeout. Scoring requires valid geometry, bounded positions, no jump over 180°, matching component and hole counts and planar symmetric difference ≤ 10⁻⁸ deg² against GEOS. This score does not require winding or provenance.

| Method | Pass | Failure pattern |
|---|---:|---|
| Per-ring clip, Pacific sheet | 144 | All combs and opened holes invalid |
| GDAL wrapdateline, default | 44 | Jumps or invalid output |
| GDAL offset 90 | 125 | Jumps, invalid output and hole counts |
| GDAL offset 179 | 180 | All two-retained-hole cases failed topology |
| GDAL default after Pacific shift | 216 | None observed |
| Seamtrace | 216 | None observed |

The wrapped coordinates can be invalid as planar rings before unwrapping. At index 180, the 179° offset output lacks the negative-longitude hole. Adding 360° to negative longitudes before GDAL resolves the entire benchmark. This shortcut exploits the known Pacific extent and can introduce jumps around Greenwich elsewhere. The shifted GDAL maximum error was smaller (1.83 × 10⁻¹³ vs 5.27 × 10⁻¹¹ deg²). There is no accuracy advantage over that workflow. Timings include startup and serialization for Node and GDAL while the Python clip runs in process. Single-run values do not support speed rankings.

## Reproduce

Run `sh tests/run.sh` for the offline checks. For both independent comparisons and the browser suite, install GDAL with ogr2ogr and Chromium separately, then run the following from the repository root.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install --only-binary=:all: -r requirements-test.txt
npm ci --ignore-scripts --no-audit --no-fund
FULL=1 PYTHON=.venv/bin/python BROWSER_TESTS=1 sh tests/run.sh
```

Set CHROMIUM if the executable is outside /usr/bin/chromium. The full suite compares results.json byte for byte. Different GDAL builds can change results, ordering or decimals. Inspect preview/results.json on a mismatch. Timings vary. For a static export, run `sh tests/static.sh NEW_DIRECTORY` with a fresh destination.
