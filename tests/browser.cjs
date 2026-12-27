const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { execFileSync } = require('node:child_process')
const { chromium } = require('playwright')

const here = path.resolve(__dirname, '..')
const root = process.env.STATIC_ROOT || here
const capture = process.env.CAPTURE
const prefix = '/seamtrace/'
const files = new Set([
  'index.html',
  'style.css',
  'app.mjs',
  'engine.mjs',
  'examples.mjs',
  '.nojekyll',
  'LICENSE',
  'NOTICE.md',
])
const mime = {
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
}
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname
  const file = pathname.slice(prefix.length) || 'index.html'
  if (req.method !== 'GET' || !pathname.startsWith(prefix) || !files.has(file))
    return res.writeHead(404).end()
  fs.readFile(path.join(root, file), (err, buf) => {
    if (err) return res.writeHead(404).end()
    res.setHeader('Content-Type', (mime[path.extname(file)] || 'text/plain') + '; charset=utf-8')
    res.end(buf)
  })
})

// Check the geometry download directly, without using the browser's report fields.
// These are planar areas in square degrees, never estimates of ground area.
function inspect(geometry) {
  assert.equal(geometry.type, 'MultiPolygon')
  assert(geometry.coordinates.length > 0)
  let area = 0
  let holes = 0
  const seam = new Map([
    [180, 0],
    [-180, 0],
  ])
  for (const polygon of geometry.coordinates) {
    assert(polygon.length > 0)
    holes += polygon.length - 1
    for (const [i, ring] of polygon.entries()) {
      assert(ring.length >= 4)
      assert.deepEqual(ring[0], ring.at(-1))
      let twice = 0
      const [x0, y0] = ring[0]
      for (let j = 0; j + 1 < ring.length; ++j) {
        const [x, y] = ring[j],
          [u, v] = ring[j + 1]
        assert(Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90)
        assert(Math.abs(u - x) < 180, 'long longitudinal jump after cutting')
        assert(x !== u || y !== v, 'zero-length edge')
        if (x === u && seam.has(x)) seam.set(x, seam.get(x) + v - y)
        twice += (x - x0) * (v - y0) - (u - x0) * (y - y0)
      }
      assert(i === 0 ? twice > 0 : twice < 0, 'orientation')
      area += twice / 2
    }
  }
  return { parts: geometry.coordinates.length, holes, area, east: seam.get(180), west: seam.get(-180) }
}

async function exercise(browser, url, width, model, cli) {
  const mobile = width < 500
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 940 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  page.setDefaultTimeout(20000)
  const get = (id) => page.locator('#' + id)
  const click = (el) => (mobile ? el.tap() : el.click())
  const save = (name, bytes) => {
    if (capture) fs.writeFileSync(path.join(capture, width + '-' + name), bytes)
  }
  const errors = [],
    issues = [],
    requests = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('requestfailed', (r) => errors.push([r.url(), r.failure()?.errorText]))
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push([r.status(), r.url()])
  })
  page.on('request', (r) => requests.push([r.method(), r.url()]))
  async function checkView(label) {
    assert.deepEqual(
      await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth <= innerWidth]),
      [width, true],
      label + ' viewport or overflow',
    )
    const violations = await page.evaluate(async () => {
      const report = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
      return report.violations.map((v) => [v.id, v.nodes.map((n) => [n.target, n.failureSummary])])
    })
    if (violations.length) issues.push({ label, violations })
    if (capture) save(label + '.png', await page.screenshot({ fullPage: true, animations: 'disabled' }))
  }
  const inactive = async (id) => (await get(id).isHidden()) || (await get(id).isDisabled())
  async function ready(count, cursor) {
    await page.waitForFunction(
      ([n, index]) => {
        const el = (id) => document.getElementById(id)
        return (
          el('status')?.dataset.ready === 'true' &&
          el('count')?.textContent.trim() === n &&
          (!index || el('cursor')?.textContent.trim() === index)
        )
      },
      [String(count), cursor == null ? null : String(cursor)],
    )
  }
  async function stale() {
    assert(await inactive('json'), 'stale report download is enabled')
    assert(await inactive('geojson'), 'stale geometry download is enabled')
  }
  async function rejection() {
    await get('error').waitFor({ state: 'visible' })
    assert.equal(await get('error').getAttribute('role'), 'alert')
    assert((await get('error').innerText()).trim())
    await stale()
  }
  async function download(id) {
    // Pace repeated downloads below Chromium burst limits.
    await new Promise((resolve) => setTimeout(resolve, 180))
    const pending = page.waitForEvent('download')
    await click(get(id))
    const file = await pending
    assert(
      file
        .suggestedFilename()
        .toLowerCase()
        .endsWith('.' + id),
    )
    return fs.readFileSync(await file.path(), 'utf8')
  }

  async function verify(label, source) {
    const input = JSON.parse(await get('input').inputValue())
    if (source) assert.deepEqual(input, source)
    const expected = JSON.parse(JSON.stringify(model.cut(input)))
    await ready(expected.geometry.coordinates.length)
    const report = await download('json')
    const data = await download('geojson')
    const geometry = JSON.parse(data)
    assert.deepEqual(JSON.parse(report), expected, label + ' browser vs Node')
    assert.deepEqual(geometry, expected.geometry, label + ' geometry vs report')
    if (label === 'demo') assert.deepEqual(expected, cli, 'demo vs CLI')
    save(label + '.json', report)
    save(label + '.geojson', data)
    return inspect(geometry)
  }
  try {
    const count = cli.geometry.coordinates.length
    await page.goto(url)
    await ready(count, 1)
    assert.equal(await get('example').inputValue(), 'comb')
    assert.match(await page.locator('html').getAttribute('lang'), /^en/)
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
    await checkView('demo')
    await verify('demo')
    const views = new Set()
    for (const id of ['world', 'whole', 'split']) {
      await click(get(id))
      assert.equal(await get(id).getAttribute('aria-pressed'), 'true')
      views.add(await get('canvas').innerHTML())
      if (id !== 'split') await checkView(id)
    }
    assert.equal(views.size, 3)
    if (mobile) await click(get('next'))
    else await get('next').press('Enter')
    await ready(count, 2)
    await click(get('lang'))
    await ready(count, 2)
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
    assert.match(await page.locator('body').innerText(), /[一-鿿]{4}/)
    await checkView('zh')

    for (const name of ['fiji', 'box', 'local']) {
      await get('example').selectOption(name)
      const checked = await verify(name)
      if (name === 'fiji') await checkView(name)
      if (name === 'box') assert.equal(checked.parts, 2)
      if (name === 'local') assert.equal(checked.parts, 1)
    }

    // One retained hole, one hole opened into both sides of the seam.
    const custom = {
      type: 'Polygon',
      coordinates: [
        [
          [174, -4],
          [-172, -4],
          [-172, 6],
          [174, 6],
          [174, -4],
        ],
        [
          [175, -3],
          [175, -1],
          [176, -1],
          [176, -3],
          [175, -3],
        ],
        [
          [177, 0],
          [177, 3],
          [-178, 3],
          [-178, 0],
          [177, 0],
        ],
      ],
    }
    await get('input').fill(JSON.stringify(custom))
    await stale()
    await click(get('solve'))
    await ready(2)
    assert.deepEqual(await verify('custom', custom), {
      parts: 2,
      holes: 1,
      area: 123,
      east: 7,
      west: -7,
    })
    await checkView('custom')
    await get('input').fill('{"type":"Polygon","coordinates":[')
    await stale()
    await click(get('solve'))
    await rejection()
    await checkView('malformed')
    await click(get('reset'))
    await ready(count, 1)
    assert(await get('error').isHidden())
    await get('example').selectOption('invalid')
    await rejection()
    await checkView('invalid')
    await page.reload()
    await ready(count, 1)
    assert.equal(await get('example').inputValue(), 'comb')
    assert(await get('error').isHidden())
    assert(
      requests.every(([method, u]) => {
        if (method !== 'GET' || !u.startsWith(url)) return false
        const resource = new URL(u).pathname.slice(prefix.length)
        return resource === '' || files.has(resource)
      }),
    )
    assert.deepEqual(errors, [])
    assert.deepEqual(issues, [])
  } finally {
    console.log(JSON.stringify({ width, requests: requests.length, errors, issues }))
    await page.close()
  }
}

async function main() {
  const model = await import('../engine.mjs')
  const cli = JSON.parse(
    execFileSync(process.execPath, ['cli.mjs', '--json', 'comb'], { cwd: here, encoding: 'utf8' }),
  )
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  try {
    let url = process.argv[2]
    if (!url) {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
      url = 'http://127.0.0.1:' + server.address().port + prefix
    }
    assert.equal(new URL(url).pathname, prefix)
    if (capture) fs.mkdirSync(capture, { recursive: true })
    for (const width of [1280, 390]) await exercise(browser, url, width, model, cli)
  } finally {
    await browser.close()
    if (server.listening) server.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
