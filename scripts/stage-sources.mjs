// Ship the editable renderer, source adapters and their build inputs together.
// Keep the archive self-contained for offline demonstrations. Its file list is
// deliberately narrow: never follow links, enumerate the install dir or copy profiles.
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'

const output = 'build/stage-notices'
const vendor = 'vendor/folia-0.8.4'
const sourceModule = 'vendor/folium-qishui-1.0.2'
const files = Object.create(null)
const read = path => { files[path] = readFileSync(path) }
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = dir + '/' + entry.name
    if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue
    // The 0.7-era experimental wrappers have been superseded. The year-ring
    // extension still uses Default.tsx, PacedFolia and the common helpers.
    if (path.endsWith('/immersive/folia/vendor') || path.endsWith('/folia/registry.tsx')) continue
    if (path.includes('/immersive/folia/styles/') && !path.endsWith('/Default.tsx')) continue
    if (entry.isDirectory()) walk(path)
    else if (entry.isFile() && (path.startsWith(vendor + '/') || path.startsWith(sourceModule + '/') ||
             /\.(?:cs|js|jsx|ts|tsx|json|mjs|cjs|html|css|png|jpg|svg|txt|md|webp|woff2?)$/i.test(path))) read(path)
  }
}
for (const dir of [vendor, sourceModule, 'src/renderer', 'src/shared', 'src/main', 'src/preload', 'tests/visual']) walk(dir)
for (const file of [
  'package.json', 'package-lock.json', 'electron.vite.config.ts', 'electron-builder.yml',
  'tsconfig.json', 'tsconfig.node.json', 'tsconfig.web.json', 'build/icon.png', 'build/icon.ico',
  'scripts/build-apple.mjs', 'scripts/folia-css.mjs', 'scripts/stage-sources.mjs', 'scripts/clean-out.mjs', 'scripts/clean-package.cjs'
]) read(file)
for (const name of ['LICENSE', 'LICENSE-api.txt', 'NOTICE.md', 'sources-0.8.2.zip', 'qishui/index.cjs']) {
  assert(files[sourceModule + '/' + name], name)
}
for (const name of Object.keys(files)) {
  assert(!/(?:^|\/)(?:\.\.?|\.env[^/]*|signing|node_modules)(?:\/|$)|\.(?:key|dpapi|pem|pfx|log|sqlite)$/i.test(name), name)
}
for (const name of ['LICENSE','NOTICE.md','stage-sources.json','licenses/tune/fusion-pixel-OFL.txt']) {
  assert(files[vendor + '/' + name], name)
}
mkdirSync(output, { recursive: true })
for (const name of ['LICENSE','NOTICE.md','licenses','stage-sources.json']) {
  cpSync(vendor + '/' + name, output + '/' + name, { recursive: true })
}
mkdirSync(output + '/qishui', { recursive: true })
for (const name of ['LICENSE', 'LICENSE-api.txt', 'NOTICE.md']) {
  writeFileSync(output + '/qishui/' + name, files[sourceModule + '/' + name])
}
const zip = zipSync(files,{level:5})
const check = unzipSync(zip)
for (const [name, data] of Object.entries(files)) assert(data.equals(check[name]), name)
writeFileSync(output + '/stage-source.zip', zip)
console.log('Stage sources:', Object.keys(files).length, 'files,', zip.length, 'bytes')
