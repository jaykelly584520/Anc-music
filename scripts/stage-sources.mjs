// Only notices and the permanent, versioned source location ship with the app.
import { cpSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import pkg from '../package.json' with { type: 'json' }
import { projectLinks } from '../src/shared/projectLinks.ts'

const output = 'build/stage-notices'
const vendor = 'vendor/folia-0.8.4'
const sourceModule = 'vendor/folium-qishui-1.0.2'
const links = projectLinks(pkg.version)
assert.equal(pkg.license, 'AGPL-3.0-only', '整合发行版必须标明 AGPL-3.0-only')
for (const name of ['sources-0.8.2.zip', 'qishui/index.cjs']) {
  assert(statSync(sourceModule + '/' + name).size > 0, name)
}
mkdirSync(output + '/qishui', { recursive: true })
cpSync('LICENSE', output + '/DISTRIBUTION-LICENSE')
cpSync('NOTICE.md', output + '/DISTRIBUTION-NOTICE.md')
for (const name of ['LICENSE', 'NOTICE.md', 'licenses', 'stage-sources.json']) {
  cpSync(vendor + '/' + name, output + '/' + name, { recursive: true })
}
for (const name of ['LICENSE', 'LICENSE-api.txt', 'NOTICE.md']) {
  cpSync(sourceModule + '/' + name, output + '/qishui/' + name)
}
writeFileSync(output + '/SOURCE.txt', [
  'Anc ' + pkg.version + ' · ' + pkg.author,
  '整合发行版许可 / Distribution license: ' + pkg.license,
  '',
  '本版完整源码（ZIP，免费，无需登录）',
  links.source,
  '对应发行页 / Release',
  links.release,
  '',
  '源码包含 Anc、Folia 歌词舞台与汽水音源的适配代码、上游模组、构建脚本和依赖清单。',
  '构建步骤见源码中的 README.md。各组件的许可与署名保留在本目录及其子目录中。',
  'See DISTRIBUTION-NOTICE.md, NOTICE.md and qishui/NOTICE.md for licensing and attribution.',
  ''
].join('\r\n'))
console.log('Source for this version:', links.source)
