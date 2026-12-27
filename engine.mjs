// Coordinates are integer picodegrees internally.  Cross products and divisions use BigInt.
const S = 1e12,
  H = 180 * S,
  W = 360 * S
const point = ([x, y]) => [x / S, y / S]
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
const key = (p) => p.join(',')
const det = (x, y, u, v) => BigInt(x) * BigInt(v) - BigInt(y) * BigInt(u)
const cross = (a, b, c) => det(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1])
function check(ok, code) {
  if (!ok) throw Error(code)
}
function signed(r) {
  let n = 0n
  for (let i = 1; i < r.length; i++) n += det(...r[i - 1], ...r[i])
  return n
}
function read(p) {
  check(
    Array.isArray(p) &&
      p.length === 2 &&
      p.every(Number.isFinite) &&
      Math.abs(p[0]) <= 180 &&
      Math.abs(p[1]) < 90,
    'position',
  )
  return p.map((x) => {
    const y = Math.round(x * S)
    check(y / S === x, 'precision')
    return y || 0
  })
}
function bounds(r) {
  let l = Infinity,
    h = -Infinity
  for (const [x] of r) {
    l = Math.min(x, l)
    h = Math.max(h, x)
  }
  return [l, h]
}
function shift(r, by) {
  return r.map(([x, y]) => [x + by, y])
}
function unwrap(r) {
  const points = r.map(read)
  check(same(points[0], points.at(-1)), 'closure')
  for (let i = 1; i < points.length; i++) {
    const d = points[i][0] - points[i - 1][0]
    points[i][0] -= W * Math.round(d / W)
    check(Math.abs(points[i][0] - points[i - 1][0]) < H, 'ambiguous')
    check(Math.abs(points[i][0] - points[0][0]) < H, 'extent')
  }
  const [lo, hi] = bounds(points)
  check(hi - lo < H && same(points[0], points.at(-1)), 'extent')
  return points
}
function prepare(poly) {
  const outer = unwrap(poly[0])
  const [lo] = bounds(outer)
  const base = shift(outer, lo < -H ? W : 0)
  const anchor = base[0][0]
  const rings = [
    base,
    ...poly.slice(1).map((r) => {
      const hole = unwrap(r)
      return shift(hole, W * Math.round((anchor - hole[0][0]) / W))
    }),
  ]
  validate(rings)
  return rings
}
function hit(a, b, c, d) {
  for (let k = 0; k < 2; k++)
    if (Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.max(c[k], d[k]) < Math.min(a[k], b[k]))
      return false
  return cross(a, b, c) * cross(a, b, d) <= 0n && cross(c, d, a) * cross(c, d, b) <= 0n
}
function simple(r) {
  check(r.length >= 4 && same(r[0], r.at(-1)) && signed(r) !== 0n, 'degenerate')
  for (let i = 1; i < r.length; i++) check(!same(r[i - 1], r[i]), 'repeated')
  for (let i = 0; i < r.length - 1; i++) {
    const a = r[i],
      b = r[i + 1],
      c = r[(i + 2) % (r.length - 1)]
    if (cross(a, b, c) === 0n)
      check((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) > 0, 'backtrack')
    for (let j = i + 2; j < r.length - 1; j++) {
      if (i === 0 && j === r.length - 2) continue
      check(!hit(a, b, r[j], r[j + 1]), 'self-intersection')
    }
  }
}
function disjoint(a, b) {
  for (let i = 1; i < a.length; i++)
    for (let j = 1; j < b.length; j++) check(!hit(a[i - 1], a[i], b[j - 1], b[j]), 'contact')
}
function inside(r, p) {
  let yes = false
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1],
      b = r[i]
    if (a[1] > p[1] !== b[1] > p[1] && cross(a, b, p) > 0n === b[1] > a[1]) yes = !yes
  }
  return yes
}
function validate(poly) {
  poly.forEach(simple)
  for (let i = 1; i < poly.length; i++) {
    for (let j = 0; j < i; j++) {
      disjoint(poly[j], poly[i])
      const a = inside(poly[j], poly[i][0])
      check(j === 0 ? a : !a && !inside(poly[i], poly[j][0]), 'hole')
    }
  }
}
function contains(poly, p) {
  return inside(poly[0], p) && !poly.slice(1).some((h) => inside(h, p))
}
function intersection(a, b) {
  if (a[0] > b[0]) return intersection(b, a)
  const dx = BigInt(b[0] - a[0])
  const y = BigInt(a[1]) * dx + BigInt(H - a[0]) * BigInt(b[1] - a[1])
  const mag = y < 0n ? -y : y
  return [H, Number((y < 0n ? -1n : 1n) * ((2n * mag + dx) / (2n * dx)))]
}
function trace(edges, side, seams, polygon) {
  const entries = new Map(),
    exits = new Map()
  function add(e) {
    const x = key(e.a),
      y = key(e.b)
    check(x !== y && !entries.has(y) && !exits.has(x), 'nonmanifold')
    entries.set(y, e)
    exits.set(x, e)
  }
  edges.forEach(add)
  const ports = []
  for (const [k, e] of entries) if (!exits.has(k)) ports.push({ p: e.b, start: true, source: e.source })
  for (const [k, e] of exits) if (!entries.has(k)) ports.push({ p: e.a, start: false, source: e.source })
  ports.sort((a, b) => a.p[1] - b.p[1])
  check(ports.length % 2 === 0, 'unpaired')
  for (let i = 0; i < ports.length; i += 2) {
    const low = ports[i],
      high = ports[i + 1]
    const [from, to] = side === 0 ? [low, high] : [high, low]
    check(
      low.p[0] === H && high.p[0] === H && low.p[1] < high.p[1] && from.start && !to.start,
      'unpaired',
    )
    const id = seams.length
    seams.push({ polygon, south: low.p[1] / S, north: high.p[1] / S, from: from.source, to: to.source })
    add({ a: from.p, b: to.p, source: { seam: id } })
  }
  const outer = [],
    holes = []
  while (exits.size) {
    const first = exits.values().next().value.a
    let p = first
    const coords = [p],
      sources = []
    do {
      const k = key(p),
        e = exits.get(k)
      check(e, 'nonmanifold')
      exits.delete(k)
      p = e.b
      coords.push(p)
      sources.push(e.source)
    } while (!same(first, p))
    const area = signed(coords)
    check(area !== 0n, 'degenerate')
    const ring = { coords: shift(coords, side ? -W : 0), sources }
    if (area > 0n) outer.push([ring])
    else holes.push(ring)
  }
  for (const h of holes) {
    const probe = h.coords.find(([x]) => Math.abs(x) !== H)
    const owners = outer.filter(([o]) => inside(o.coords, probe))
    check(owners.length === 1, 'hole')
    owners[0].push(h)
  }
  return outer
}
function split(rings, polygon, seams) {
  const lists = [[], []]
  // No new intersection may round onto another port or an existing vertex.
  const seen = new Set()
  for (const ring of rings) for (const [x, y] of ring) if (x === H) seen.add(y)
  for (const [ring, r] of rings.entries()) {
    const reverse = signed(r) > 0n !== (ring === 0)
    for (let i = 0; i < r.length - 1; i++) {
      const source = { polygon, ring, edge: i, reverse }
      const a = r[i + Number(reverse)],
        b = r[i + Number(!reverse)]
      if ((a[0] < H && b[0] > H) || (a[0] > H && b[0] < H)) {
        const m = intersection(a, b)
        check(!seen.has(m[1]), 'resolution')
        seen.add(m[1])
        lists[Number(a[0] > H)].push({ a, b: m, source })
        lists[Number(b[0] > H)].push({ a: m, b, source })
      } else {
        // A boundary on the meridian belongs on its interior-left side.
        const east = a[0] === H && b[0] === H ? b[1] < a[1] : a[0] > H || b[0] > H
        lists[Number(east)].push({ a, b, source })
      }
    }
  }
  const n = seams.length
  const west = trace(lists[0], 0, seams, polygon)
  const count = seams.length - n
  const east = trace(lists[1], 1, seams, polygon)
  check(seams.length === n + 2 * count, 'unpaired')
  for (let j = 0; j < count; j++) {
    const a = seams[n + j],
      b = seams[n + count + j]
    check(a.south === b.south && a.north === b.north, 'unpaired')
    a.mate = n + count + j
    b.mate = n + j
    a.longitude = 180
    b.longitude = -180
  }
  return [...west, ...east]
}
export function cut(input) {
  check(
    input &&
      ['Polygon', 'MultiPolygon'].includes(input.type) &&
      Object.keys(input).sort().join(',') === 'coordinates,type',
    'geometry',
  )
  const polys = input.type === 'Polygon' ? [input.coordinates] : input.coordinates
  check(Array.isArray(polys) && polys.length > 0 && polys.length <= 128, 'size')
  let vertices = 0
  for (const p of polys) {
    check(Array.isArray(p) && p.length > 0 && p.length <= 128, 'rings')
    for (const r of p) {
      check(Array.isArray(r) && r.length >= 4, 'ring')
      vertices += r.length - 1
      check(vertices <= 3000, 'size')
    }
  }
  const seams = [],
    pieces = [],
    unwrapped = []
  let before = 0n,
    after = 0n
  for (const [i, poly] of polys.entries()) {
    const r = prepare(poly)
    unwrapped.push(r.map((ring) => ring.map(point)))
    r.forEach((ring, k) => {
      const a = signed(ring)
      before += (a < 0n ? -a : a) * (k === 0 ? 1n : -1n)
    })
    pieces.push(...split(r, i, seams))
  }
  const result = pieces.map((p) => p.map((r) => r.coords))
  for (const [i, p] of result.entries()) {
    validate(p)
    for (const r of p) {
      after += signed(r)
      for (const [x, y] of r) check(Math.abs(x) <= H && Math.abs(y) < 90 * S, 'bounds')
    }
    for (let j = 0; j < i; j++) {
      const q = result[j]
      for (const a of p) for (const b of q) disjoint(a, b)
      check(!contains(p, q[0][0]) && !contains(q, p[0][0]), 'overlap')
    }
  }
  const diff = before - after
  check(before > 0n && after > 0n && (diff < 0n ? -diff : diff) <= BigInt(vertices) * BigInt(H), 'area')
  return {
    format: 'seamtrace/1',
    input: structuredClone(input),
    unwrapped,
    geometry: { type: 'MultiPolygon', coordinates: result.map((p) => p.map((r) => r.map(point))) },
    lineage: pieces.map((p) => p.map((r) => r.sources)),
    seams,
    stats: {
      vertices,
      parts: pieces.length,
      pairs: seams.length / 2,
      holes: result.reduce((n, p) => n + p.length - 1, 0),
      before: Number(before) / 2e24,
      after: Number(after) / 2e24,
      delta: -Number(diff) / 2e24,
    },
  }
}
export function verify(report) {
  check(report?.format === 'seamtrace/1', 'report')
  const expected = cut(report.input)
  function sameObject(a, b) {
    if (!a || typeof a !== 'object') return a === b
    return (
      !!b &&
      typeof b === 'object' &&
      Array.isArray(a) === Array.isArray(b) &&
      Object.keys(a).length === Object.keys(b).length &&
      Object.keys(a).every((k) => Object.hasOwn(b, k) && sameObject(a[k], b[k]))
    )
  }
  check(sameObject(expected, report), 'report')
  return true
}
