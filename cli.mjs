import { statSync, readFileSync } from 'node:fs'
import { examples } from './examples.mjs'
import { cut, verify } from './engine.mjs'
const help =
  'node cli.mjs [--demo | --json | --geojson] [comb|fiji|box|local|input.geojson] or node cli.mjs --verify report.json'
function read(path, limit) {
  const s = statSync(path)
  if (!s.isFile() || s.size > limit) throw Error('file type or size')
  return JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(readFileSync(path)))
}
function run([action = '--demo', path, ...rest]) {
  if (rest.length) throw Error(help)
  if (action === '--help') return console.log(help)
  if (action === '--verify' && path) {
    verify(read(path, 16000000))
    return console.log('Verified geometry, seams, area and edge lineage.')
  }
  if (!['--demo', '--json', '--geojson'].includes(action)) throw Error(help)
  path ??= 'fiji'
  const d = cut(Object.hasOwn(examples, path) ? examples[path] : read(path, 1000000))
  if (action !== '--demo')
    return console.log(JSON.stringify(action === '--json' ? d : d.geometry, null, 2))
  const s = d.stats
  console.log('Parts ' + s.parts + ', retained holes ' + s.holes + ', seam pairs ' + s.pairs)
  console.log('Planar area (deg^2) ' + s.before + ' -> ' + s.after)
  for (const e of d.seams)
    if (e.longitude === 180)
      console.log(
        'Latitude ' +
          e.south +
          ' to ' +
          e.north +
          ' | source ' +
          [e.from, e.to].map((x) => [x.polygon, x.ring, x.edge].join('/')).join(' to '),
      )
}
try {
  run(process.argv.slice(2))
} catch (e) {
  console.error(e instanceof SyntaxError ? 'Invalid JSON' : e.code || e.message)
  process.exitCode = 1
}
