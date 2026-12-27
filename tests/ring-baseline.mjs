// Deliberately simple. Each ring returns one ring per side, even when
// a hole opens into a notch or the intersection is disconnected.
export function clipRing(ring, west) {
  const path = []
  const inside = (p) => (west ? p[0] <= 180 : p[0] >= 180)
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1],
      b = ring[i]
    if (inside(a) !== inside(b)) path.push([180, a[1] + ((b[1] - a[1]) * (180 - a[0])) / (b[0] - a[0])])
    if (inside(b)) path.push(b)
  }
  if (path.length) path.push(path[0])
  return path
}
