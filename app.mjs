import { cut } from './engine.mjs'
import { examples } from './examples.mjs'
const $ = (id) => document.getElementById(id)
let zh = false,
  report,
  error,
  mode = 'split',
  selection = 0
const t = (a, b) => (zh ? b : a)
const cases = {
  comb: [
    'Inlets & lagoons',
    '海湾与泻湖',
    'A synthetic coastline crosses 180° six times. One lagoon opens into two notches. The other remains a hole.',
    '模拟海岸线六次跨越 180° 经线。一个泻湖在切分后形成两个凹口，另一个保留为孔洞。',
  ],
  fiji: [
    'Fiji · Natural Earth',
    '斐济 · Natural Earth',
    'We joined two Natural Earth fragments along their shared boundary. Cut them again and inspect the matching endpoints.',
    '将 Natural Earth 的两个片段沿公共边重新接合，再切分并检查端点。',
  ],
  box: [
    'RFC 7946 · rectangle',
    'RFC 7946 · 矩形',
    'A 20° rectangle can look 340° wide. Switch to Raw to see the long edges a planar renderer would draw.',
    '一个 20° 宽的矩形可能显示成 340° 宽。切换到原始视图，观察平面渲染形成的长边。',
  ],
  local: [
    'Local control',
    '局部对照',
    'A synthetic polygon clear of the antimeridian. No seam should appear.',
    '模拟一个没有跨越 180° 经线的多边形。不会生成切口。',
  ],
  invalid: [
    'Self-crossing ring',
    '自交环',
    'An invalid synthetic ring. Check the error and choose another example or edit the geometry.',
    '模拟无效自交环。查看错误后可以编辑坐标或更换示例。',
  ],
  custom: [
    'Your geometry',
    '自定义几何',
    'Check the unwrapped view against the intended region before using the result.',
    '使用结果前，请核对连续展开图与目标区域是否一致。',
  ],
}
const issues = {
  json: ['Invalid JSON. Check commas and brackets.', 'JSON 格式错误，请检查逗号和括号。'],
  geometry: [
    'Use only type and coordinates from a Polygon or MultiPolygon.',
    '请只保留 Polygon 或 MultiPolygon 的 type 和 coordinates。',
  ],
  position: [
    'Use two finite numbers within longitude and latitude bounds. Exclude poles.',
    '坐标需为两个有效经纬度数值，不含两极。',
  ],
  precision: ['Use up to 12 decimal places.', '请保留至多 12 位小数。'],
  size: [
    'Limit of 1 MB, 128 polygons and 3,000 vertices.',
    '上限为 1 MB、128 个多边形和 3,000 个顶点。',
  ],
  closure: ['Repeat the first coordinate exactly to close each ring.', '环的首末坐标必须完全相同。'],
  ring: ['Each ring needs at least four positions.', '每个环至少需要四个位置。'],
  rings: ['Use 1–128 rings per polygon.', '每个多边形需要 1–128 个环。'],
  ambiguous: [
    'A 180° edge has no unique short direction. Add a waypoint.',
    '边的经度跨度为 180°，请增加中间点明确方向。',
  ],
  extent: ['Unwrapped width must be less than 180°.', '展开后宽度应小于 180°。'],
  'self-intersection': [
    'The ring crosses or touches itself. Check the order of vertices.',
    '环有自交或自接触，请检查顶点顺序。',
  ],
  degenerate: [
    'A ring has zero signed area. Check for crossed edges.',
    '环的有向面积为零，请检查是否自交。',
  ],
  repeated: ['Consecutive positions coincide.', '存在重复的连续顶点。'],
  backtrack: ['Two adjacent edges double back.', '相邻边发生折返。'],
  contact: ['Boundaries touch or intersect. Separate the rings.', '边界接触或相交，请分开各环。'],
  overlap: ['Polygon interiors overlap.', '多边形内部重叠。'],
  hole: [
    'A hole must lie strictly within one shell, outside other holes.',
    '孔洞需完全位于外环内，且不能嵌套。',
  ],
  resolution: ['Two cuts coincide after rounding.', '舍入后两个切点重合。'],
}
function intro() {
  const [, , a, b] = cases[$('example').value]
  $('caption').textContent = t(a, b)
}
function language() {
  document.documentElement.lang = t('en', 'zh-CN')
  $('lang').textContent = t('简体中文', 'English')
  for (const el of document.querySelectorAll('[data-z]')) {
    el.dataset.en ??= el.textContent
    el.textContent = t(el.dataset.en, el.dataset.z)
  }
  for (const o of $('example').options) o.textContent = t(...cases[o.value])
  $('next').ariaLabel = t('Next seam', '下一处切口')
  $('prev').ariaLabel = t('Previous seam', '上一处切口')
  intro()
  render()
}
function solve() {
  error = null
  report = null
  selection = 0
  mode = 'split'
  try {
    if (new Blob([$('input').value]).size > 1000000) throw Error('size')
    report = cut(JSON.parse($('input').value))
  } catch (e) {
    error = e instanceof SyntaxError ? 'json' : e.message
  }
  render()
}
function preset(name) {
  $('example').value = name
  $('input').value = JSON.stringify(examples[name])
    .replaceAll('],[', '],\n[')
    .replace('"coordinates":', '"coordinates":\n')
  intro()
  solve()
}
const ref = (e) => [e.polygon, e.ring, e.edge].join(' / ')
function draw(pair) {
  const raw = mode === 'world',
    split = mode === 'split'
  const source = report.input
  const polys = raw
    ? source.type === 'Polygon'
      ? [source.coordinates]
      : source.coordinates
    : split
      ? report.geometry.coordinates
      : report.unwrapped
  const focus = pair?.polygon
  // Keep the cut faces on the same continuous sheet as their source,
  // inserting a screen-space gutter at 180°. Other polygons can be distant.
  const shift = polys.map((p, i) => {
    if (raw) return 0
    const index = split ? report.lineage[i][0].find((e) => e.polygon !== undefined).polygon : i
    const orig = report.unwrapped[index][0]
    const near = orig.some(([x]) => x > 180)
    if (near) return split && p[0].some(([x]) => x < 0) ? 360 : 0
    if (pair && orig.every(([x]) => x < 0)) return 360
    return 0
  })
  const W = Math.max(260, $('canvas').clientWidth),
    height = Math.max(245, Math.min(380, W * 0.58))
  const gutter = split && pair ? Math.min(63, W * 0.12) : 0
  const spatial = polys.map((p, i) => p.map((r) => r.map(([x, y]) => [x + shift[i], y])))
  const pts = spatial.flat(2)
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1])
  const l = raw ? -180 : Math.min(...xs),
    r = raw ? 180 : Math.max(...xs),
    b = Math.min(...ys),
    u = Math.max(...ys)
  const scale = Math.min((W - 48 - gutter) / (r - l), (height - 66) / (u - b))
  const mid = (l + r) / 2
  const X = (x) => W / 2 + (x - mid) * scale
  const Y = (y) => height / 2 + ((u + b) / 2 - y) * scale
  const path = (points, g) =>
    points.map(([x, y], i) => (i ? 'L' : 'M') + (X(x) + g) + ',' + Y(y)).join('')
  const parts = []
  const line = (x, y, a, c, color, width, dash = '') =>
    '<path d="M' +
    x +
    ' ' +
    y +
    'L' +
    a +
    ' ' +
    c +
    '" stroke="' +
    color +
    '" stroke-width="' +
    width +
    '" stroke-dasharray="' +
    dash +
    '"/>'
  for (let i = 0; i < 9; i++) parts.push(line((W * i) / 8, 0, (W * i) / 8, height, '#244653', 1))
  for (let i = 0; i < 7; i++) parts.push(line(0, (height * i) / 6, W, (height * i) / 6, '#244653', 1))
  const label = (x, y, s) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="12" text-anchor="middle" fill="#f4e6d4">' +
    s +
    '</text>'
  if (pair && !raw) {
    for (const side of gutter ? [-1, 1] : [0]) {
      const x = X(180) + (side * gutter) / 2
      parts.push(
        line(x, 24, x, height - 14, '#acbec7', 1, '4 5'),
        label(x + side * 12, 15, side === 1 ? '−180°' : side === -1 ? '+180°' : '180°'),
      )
    }
  }
  const overlay = []
  spatial.forEach((rings, i) => {
    const east = rings[0].some(([x]) => x > 180)
    const g = east ? gutter / 2 : -gutter / 2
    const fill = raw ? '#eb9788' : split && east ? '#7fb6fb' : '#5fdbc5'
    parts.push(
      '<path fill-rule="evenodd" d="' +
        rings.map((r) => path(r, g) + 'Z').join('') +
        '" fill="' +
        fill +
        '" fill-opacity=".42" stroke="' +
        fill +
        '" stroke-width="2" stroke-linejoin="round"/>',
    )
    if (split && pair)
      for (const [j, row] of report.lineage[i].entries())
        for (const [k, e] of row.entries()) {
          const s = report.seams[e.seam]
          const active = s === pair || s === report.seams[pair.mate]
          const trace =
            !s &&
            e.polygon === focus &&
            [pair, report.seams[pair.mate]].some(
              (side) => ref(e) === ref(side.from) || ref(e) === ref(side.to),
            )
          if (s || trace) {
            const [a, c] = rings[j].slice(k, k + 2)
            overlay.push(
              line(
                X(a[0]) + g,
                Y(a[1]),
                X(c[0]) + g,
                Y(c[1]),
                active ? '#ffb05c' : trace ? '#ffffff' : '#b3d4db',
                active ? 5 : trace ? 3 : 2,
              ),
            )
            if (active)
              for (const [x, y] of [a, c])
                overlay.push(
                  '<circle cx="' +
                    (X(x) + g) +
                    '" cy="' +
                    Y(y) +
                    '" r="4.5" fill="#ffb05c" stroke="#0e2631"/>',
                )
          }
        }
  })
  parts.push(...overlay)
  if (raw) parts.push(label(27, height - 4, '−180°'), label(W - 27, height - 4, '+180°'))
  $('canvas').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + height + '">' + parts.join('') + '</svg>'
  $('legend').textContent = raw
    ? t('Input as written · long edges may invert the region', '原始经度直接连接，长边可能颠倒区域')
    : split && pair
      ? t(
          'Orange · selected pair     White · adjoining source edges     Gap enlarged',
          '橙色为所选切口，白色为相邻来源边。间隙已放大。',
        )
      : t('Local longitude / latitude plane · no basemap', '局部经纬度平面，无底图')
}
function render() {
  $('status').dataset.ready = String(!!report)
  $('error').hidden = !error
  if (error)
    $('error').textContent =
      t(
        ...(issues[error] || [
          'Cannot form separate, closed faces at this seam.',
          '无法在切口生成相互独立的闭合面。',
        ]),
      ) +
      ' [' +
      error +
      ']'
  $('json').disabled = $('geojson').disabled = $('result').hidden = !report
  if (!report) {
    $('status').textContent = error
      ? t('Check the geometry', '请检查几何')
      : t('Apply your edits', '请应用修改')
    return
  }
  const { stats: s, seams, geometry } = report
  $('status').innerHTML =
    '<b id="count">' + s.parts + '</b> ' + t(s.parts === 1 ? 'polygon' : 'polygons', '个多边形')
  for (const k of ['vertices', 'pairs', 'holes']) $(k).textContent = s[k]
  $('delta').textContent = s.delta ? s.delta.toExponential(2) : '0'
  const pair = seams.filter((x) => x.longitude === 180)[selection]
  $('inspect').hidden = !pair
  if (pair) {
    $('cursor').textContent = selection + 1
    $('total').textContent = s.pairs
    $('next').disabled = $('prev').disabled = s.pairs === 1
    $('range').textContent = pair.south + '° → ' + pair.north + '°'
    $('edges').innerHTML = [pair, seams[pair.mate]]
      .map(
        (e) =>
          '<div><b>' + e.longitude + '°</b><span>' + ref(e.from) + ' → ' + ref(e.to) + '</span></div>',
      )
      .join('')
  }
  for (const k of ['split', 'whole', 'world']) $(k).setAttribute('aria-pressed', String(mode === k))
  $('title').textContent =
    mode === 'split'
      ? t('Output', '输出')
      : mode === 'whole'
        ? t('Continuous', '连续展开')
        : t('Raw longitude', '原始经度')
  draw(pair)
  $('pieces').innerHTML = geometry.coordinates
    .map((p, i) => {
      const xs = p[0].map((q) => q[0])
      return (
        '<div class="line"><b>#' +
        (i + 1) +
        '</b><span>' +
        Math.min(...xs) +
        '° … ' +
        Math.max(...xs) +
        '°</span><span>' +
        t('Holes ', '孔洞 ') +
        (p.length - 1) +
        '</span></div>'
      )
    })
    .join('')
  $('area').textContent =
    t('Planar area in square degrees ', '经纬度平面面积（平方度）') +
    Number(s.before.toPrecision(15)) +
    ' → ' +
    Number(s.after.toPrecision(15)) +
    t('. Not ground area.', '。不可用作地表面积。')
}
function download(data, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2) + '\n'], {
      type: type === 'json' ? 'application/json' : 'application/geo+json',
    }),
  )
  a.download = 'seamtrace.' + type
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 15000)
}
$('lang').onclick = () => {
  zh = !zh
  language()
}
$('solve').onclick = solve
$('example').onchange = (e) => preset(e.target.value)
$('reset').onclick = () => preset('comb')
$('input').oninput = () => {
  report = null
  error = null
  $('example').value = 'custom'
  intro()
  render()
}
for (const id of ['split', 'whole', 'world'])
  $(id).onclick = () => {
    mode = id
    render()
  }
for (const [id, step] of [
  ['prev', -1],
  ['next', 1],
])
  $(id).onclick = () => {
    const n = report.stats.pairs
    selection = (selection + step + n) % n
    mode = 'split'
    render()
  }
$('json').onclick = () => download(report, 'json')
$('geojson').onclick = () => download(report.geometry, 'geojson')
window.addEventListener('resize', () => {
  if (report) render()
})
language()
preset('comb')
