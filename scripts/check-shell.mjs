// A lazy library can still own a statically imported Vite helper. Walk the
// actual entry graph and compare with the generated service-worker precache.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const manifest = JSON.parse(readFileSync('dist/.vite/manifest.json', 'utf8'))
const worker = readFileSync('dist/sw.js', 'utf8')
const visited = new Set()
function visit(id) {
  if (visited.has(id)) return
  visited.add(id)
  const { file, imports = [], css = [] } = manifest[id]
  for (const asset of [file, ...css]) {
    assert.ok(worker.includes(`url:"${asset}"`), `Offline shell is missing ${asset}`)
    assert.doesNotMatch(asset, /\/pdf-/, 'PDF generation must stay lazy')
  }
  imports.forEach(visit)
}
visit('index.html')
console.log('Offline entry graph precached:', visited.size, 'modules')
