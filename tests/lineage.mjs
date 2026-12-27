import assert from 'node:assert/strict'
export function lineage(d) {
  const polys = d.input.type === 'Polygon' ? [d.input.coordinates] : d.input.coordinates
  for (const [i, p] of polys.entries())
    for (const [j, r] of p.entries())
      for (const [k, [x, y]] of r.entries()) {
        const [u, v] = d.unwrapped[i][j][k]
        assert.equal(y, v)
        assert(Math.abs(x - u - 360 * Math.round((x - u) / 360)) < 1e-10)
      }
  const edges = new Map(),
    seams = new Set()
  for (const [i, p] of d.geometry.coordinates.entries())
    for (const [j, r] of p.entries()) {
      const row = d.lineage[i][j]
      assert.equal(r.length, row.length + 1)
      for (const [k, e] of row.entries()) {
        let [a, b] = r.slice(k, k + 2)
        if ('seam' in e) {
          assert(!seams.has(e.seam))
          seams.add(e.seam)
          const s = d.seams[e.seam],
            t = d.seams[s.mate]
          assert.equal(t.mate, e.seam)
          assert.deepEqual(
            [s.south, s.north, s.longitude, s.polygon],
            [t.south, t.north, -t.longitude, t.polygon],
          )
          assert.deepEqual(s.from, row[(k + row.length - 1) % row.length])
          assert.deepEqual(s.to, row[(k + 1) % row.length])
          if (s.longitude < 0) [a, b] = [b, a]
          assert.deepEqual(
            [a, b],
            [
              [s.longitude, s.south],
              [s.longitude, s.north],
            ],
          )
          continue
        }
        let [u, v] = d.unwrapped[e.polygon][e.ring].slice(e.edge, e.edge + 2)
        if (e.reverse) [u, v] = [v, u]
        const dx = v[0] - u[0],
          dy = v[1] - u[1],
          len = Math.hypot(dx, dy)
        function project([x, y]) {
          x += 360 * Math.round((u[0] - x) / 360)
          assert(Math.abs((x - u[0]) * dy - (y - u[1]) * dx) / len < 1e-10)
          return ((x - u[0]) * dx + (y - u[1]) * dy) / len
        }
        const key = [e.polygon, e.ring, e.edge].join('/')
        if (!edges.has(key)) edges.set(key, [])
        edges.get(key).push([project(a), project(b), len])
      }
    }
  assert.equal(seams.size, d.seams.length)
  assert.equal(edges.size, d.stats.vertices)
  for (const segments of edges.values()) {
    let at = 0
    for (const [start, end] of segments.sort((a, b) => a[0] - b[0])) {
      assert(Math.abs(start - at) < 1e-10 && end > start)
      at = end
    }
    assert(Math.abs(at - segments[0][2]) < 1e-10)
  }
}
