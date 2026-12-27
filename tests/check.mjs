import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { cut, verify } from '../engine.mjs'
import { examples } from '../examples.mjs'
import { clipRing } from './ring-baseline.mjs'
import { lineage } from './lineage.mjs'

const { comb, fiji, box, local, invalid } = examples
const polygon = (...coordinates) => ({ type: 'Polygon', coordinates })
const multi = (...coordinates) => ({ type: 'MultiPolygon', coordinates })
function inventory(g) {
  return g.coordinates
    .flatMap((p) => p.flatMap((r) => r.slice(1).map((b, i) => JSON.stringify([b, r[i]].sort()))))
    .sort()
}
const orig = JSON.parse(readFileSync(new URL('fiji.json', import.meta.url)))
assert.deepEqual(inventory(cut(fiji).geometry), inventory(orig))
const fixture = cut(comb)
assert.deepEqual([fixture.stats.parts, fixture.stats.holes, fixture.stats.pairs], [4, 1, 4])
assert.equal(cut(local).stats.pairs, 0)
assert.equal(cut(box).stats.after, 200)
assert.equal(cut(box).stats.parts, 2)
const naive = clipRing(fixture.unwrapped[0][0], false)
assert.throws(() => cut(polygon(naive.map(([x, y]) => [x - 360, +y.toFixed(12)]))), /self-intersection/)

for (const sample of [
  comb,
  box,
  fiji,
  local,
  multi(...orig.coordinates),
  polygon([
    [175, 0],
    [180, 0],
    [180, 2],
    [-176, 3],
    [-175, 5],
    [174, 6],
    [175, 0],
  ]),
]) {
  const d = cut(sample)
  assert(verify(JSON.parse(JSON.stringify(d))))
  lineage(d)
  assert.deepEqual(cut(d.geometry).geometry, d.geometry)
  const reversed = structuredClone(sample)
  for (const poly of reversed.type === 'Polygon' ? [reversed.coordinates] : reversed.coordinates)
    for (const r of poly) r.reverse()
  const other = cut(reversed)
  lineage(other)
  assert.deepEqual(inventory(other.geometry), inventory(d.geometry))
}
const bad = [
  [invalid, 'self-intersection'],
  [{}, 'geometry'],
  [{ ...box, bbox: [] }, 'geometry'],
  [multi(), 'size'],
  [polygon(), 'rings'],
  [polygon([]), 'ring'],
  [
    polygon([
      [0, 0],
      [1, 0],
      [2, 0],
      [0, 0],
    ]),
    'degenerate',
  ],
  [
    polygon([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]),
    'closure',
  ],
  [
    polygon([
      [0, 0],
      [180, 0],
      [1, 1],
      [0, 0],
    ]),
    'ambiguous',
  ],
  [
    polygon([
      [0, 0],
      [120, 0],
      [-120, 1],
      [0, 0],
    ]),
    'extent',
  ],
  [
    polygon([
      [10, 0],
      [10, 90],
      [0, 1],
      [10, 0],
    ]),
    'position',
  ],
  [
    polygon([
      [10, 0],
      [10, 1, 2],
      [0, 1],
      [10, 0],
    ]),
    'position',
  ],
  [
    polygon([
      [0, 0],
      [0, 1e-13],
      [1, 0],
      [0, 0],
    ]),
    'precision',
  ],
  [
    polygon([
      [0, 0],
      [1, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ]),
    'repeated',
  ],
  [
    polygon([
      [0, 0],
      [2, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ]),
    'backtrack',
  ],
  [
    polygon([
      [170, 0],
      [-179, 0],
      [170, 1e-12],
      [170, 0],
    ]),
    'resolution',
  ],
  [polygon(...box.coordinates, ...local.coordinates), 'hole'],
  [
    polygon(...box.coordinates, [
      [175, 43],
      [180, 45],
      [175, 47],
      [175, 43],
    ]),
    'contact',
  ],
  [multi(local.coordinates, local.coordinates), 'contact'],
  [
    multi(
      [
        [
          [0, 0],
          [6, 0],
          [6, 6],
          [0, 6],
          [0, 0],
        ],
      ],
      [
        [
          [1, 1],
          [2, 1],
          [2, 2],
          [1, 1],
        ],
      ],
    ),
    'overlap',
  ],
  [polygon(Array(3002).fill([0, 0])), 'size'],
]
for (const [sample, reason] of bad) assert.throws(() => cut(sample), { message: reason })
const changes = [
  (d) => (d.seams[0].mate = 0),
  (d) => d.stats.after++,
  (d) => d.geometry.coordinates.pop(),
  (d) => d.lineage[0][0][0].edge++,
  (d) => (d.unwrapped = []),
  (d) => (d.extra = true),
]
for (const change of changes) {
  const d = structuredClone(fixture)
  change(d)
  assert.throws(() => verify(d), /report/)
}
const ellipse = Array.from({ length: 2800 }, (_, i) => {
  const t = (i * Math.PI * 2) / 2800
  const x = 180 + 10 * Math.cos(t)
  return [+(x > 180 ? x - 360 : x).toFixed(6), +(5 * Math.sin(t)).toFixed(6)]
})
const t = performance.now()
for (let i = 0; i < 600; i++) assert.equal(cut(comb).stats.pairs, 4)
const batch = performance.now() - t
const t2 = performance.now()
const stress = cut(polygon([...ellipse, ellipse[0]]))
const duration = performance.now() - t2
assert.equal(stress.stats.parts, 2)
lineage(stress)
const rss = process.resourceUsage().maxRSS / 1024
const record = {
  node: process.version,
  platform: process.platform,
  malformed: bad.length,
  altered: changes.length,
  combCuts: 600,
  batchMs: batch,
  vertices: ellipse.length,
  stressMs: duration,
  peakRSSMiB: rss,
}
console.log(JSON.stringify(record))
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(record, null, 2) + '\n')
assert(batch < 10000 && duration < 10000 && rss < 384)
