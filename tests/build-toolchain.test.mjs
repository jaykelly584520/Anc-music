import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Resolve dependencies as their actual consumers do, including nested overrides.
const require = createRequire(import.meta.url)
const builderRequire = createRequire(require.resolve('app-builder-lib/package.json'))
const rebuildRequire = createRequire(builderRequire.resolve('@electron/rebuild'))
const universalRequire = createRequire(builderRequire.resolve('@electron/universal'))
const tar = builderRequire('tar')
const { FileMatcher } = builderRequire('./out/fileMatcher.js')
const tempRoot = fileURLToPath(new URL('../.tmp/toolchain-tests/', import.meta.url))

async function workspace(t) {
  await mkdir(tempRoot, { recursive: true })
  const dir = await mkdtemp(join(tempRoot, 'check-'))
  t.after(async () => {
    assert.equal(dirname(dir), tempRoot.replace(/[\\/]$/, ''))
    await rm(dir, { recursive: true, force: true })
  })
  return dir
}

test('打包器仍正确筛选构建文件、排除规则和目录前缀', async t => {
  const root = await workspace(t)
  const from = join(root, 'source')
  const matcher = new FileMatcher(from, join(root, 'out'), value => value, [
    'out/**', 'build/icon.png', 'package.json', '!**/*.map', '!out/**/debug*'
  ])
  const filter = matcher.createFilter()
  const file = { isDirectory: () => false }
  for (const name of ['out/main/index.js', 'out/renderer/assets/界面.js', 'build/icon.png', 'package.json']) {
    assert.equal(filter(join(from, name), file), true, name)
  }
  for (const name of ['out/main/index.js.map', 'out/main/debug.log', '.env', '.git/config', 'src/main/index.ts']) {
    assert.equal(filter(join(from, name), file), false, name)
  }
  assert.equal(filter(join(from, 'out'), { isDirectory: () => true }), true)
})

test('各打包调用方的匹配库保留 basename 和特殊字符字面匹配行为', () => {
  for (const consumer of [builderRequire, universalRequire]) {
    const { minimatch, escape } = consumer('minimatch')
    assert.equal(minimatch('native/x64/addon.node', '*.node', { matchBase: true }), true)
    assert.equal(minimatch('native/x64/addon.txt', '*.node', { matchBase: true }), false)
    for (const literal of ['cover[1].png', 'app{one,two}.asar', '!release.txt', '#notice.txt']) {
      const options = { nonegate: true, nocomment: true, magicalBraces: true, platform: 'win32' }
      assert.equal(minimatch(literal, escape(literal, options), options), true, literal)
      assert.equal(minimatch('different-' + literal, escape(literal, options), options), false, literal)
    }
  }
})

test('仍使用旧匹配接口的目录比较工具不受升级覆盖，并正确应用筛选规则', async t => {
  const root = await workspace(t)
  const left = join(root, 'left')
  const right = join(root, 'right')
  await mkdir(left)
  await mkdir(right)
  await writeFile(join(left, 'source.js'), 'same content')
  await writeFile(join(right, 'source.js'), 'same content')
  await writeFile(join(left, 'notes.txt'), 'excluded')
  const result = await universalRequire('dir-compare').compare(left, right, {
    compareContent: true, includeFilter: '*.js'
  })
  assert.equal(result.same, true)
})

test('打包器归档接口可带前缀压缩并去除前缀解压，保留中文路径和内容', async t => {
  const root = await workspace(t)
  const source = join(root, 'source')
  const target = join(root, 'target')
  await mkdir(join(source, '子目录'), { recursive: true })
  await mkdir(target)
  await writeFile(join(source, '子目录', 'metadata.json'), '{"name":"Anc test"}')
  const file = join(root, 'app.tar.gz')
  await tar.create({ file, cwd: source, prefix: 'Anc-test', portable: true, gzip: true }, ['.'])
  await tar.extract({ file, cwd: target, strip: 1, strict: true })
  assert.equal(await readFile(join(target, '子目录', 'metadata.json'), 'utf8'), '{"name":"Anc test"}')
})

for (const useTarball of [false, true]) {
  test(`原生构建工具通过${useTarball ? '本地归档' : '下载流'}安装头文件并校验完整下载`, { timeout: 20000 }, async t => {
    const root = await workspace(t)
    const version = process.versions.node
    const source = join(root, 'source')
    const prefix = `node-v${version}`
    await mkdir(join(source, prefix, 'include', 'node'), { recursive: true })
    await writeFile(join(source, prefix, 'include', 'node', 'node.h'), '#pragma once\n')
    await writeFile(join(source, prefix, 'include', 'node', 'config.gypi'), '{}\n')
    await writeFile(join(source, prefix, 'ignored.txt'), 'not a header')
    const archive = join(root, `${prefix}-headers.tar.gz`)
    await tar.create({ file: archive, cwd: source, gzip: true }, [prefix])
    // tar may finish before the download does; node-gyp must still hash all bytes.
    const archiveBytes = Buffer.concat([await readFile(archive), Buffer.alloc(256 * 1024)])
    await writeFile(archive, archiveBytes)
    const library = Buffer.from('test library bytes; not compiled')
    const digest = data => createHash('sha256').update(data).digest('hex')
    const basePath = `/v${version}/`
    const files = new Map([
      [basePath + `${prefix}-headers.tar.gz`, archiveBytes],
      [basePath + 'win-x64/node.lib', library],
      [basePath + 'SHASUMS256.txt', Buffer.from(
        `${digest(archiveBytes)}  ${prefix}-headers.tar.gz\n${digest(library)}  win-x64/node.lib\n`
      )]
    ])
    const requested = []
    const server = createServer((req, res) => {
      requested.push(req.url)
      const data = files.get(req.url)
      res.writeHead(data ? 200 : 404, { 'Content-Length': data?.length ?? 0 })
      res.end(data)
    })
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())))
    const gyp = rebuildRequire('node-gyp')()
    gyp.parseArgv([process.execPath, 'node-gyp', 'install', version,
      `--dist-url=http://127.0.0.1:${server.address().port}`, '--arch=x64',
      ...(useTarball ? [`--tarball=${archive}`] : [])
    ])
    gyp.devDir = join(root, 'headers-cache')
    await gyp.commands.install([version])
    const installed = join(gyp.devDir, version)
    assert.equal(await readFile(join(installed, 'include', 'node', 'node.h'), 'utf8'), '#pragma once\n')
    await assert.rejects(readFile(join(installed, 'ignored.txt')), { code: 'ENOENT' })
    assert.equal(Number((await readFile(join(installed, 'installVersion'), 'utf8')).trim()), gyp.package.installVersion)
    assert.equal(requested.includes(basePath + `${prefix}-headers.tar.gz`), !useTarball)
    if (process.platform === 'win32') {
      assert.deepEqual(await readFile(join(installed, 'x64', 'node.lib')), library)
      assert.ok(requested.includes(basePath + 'SHASUMS256.txt'))
    }
    assert.ok(requested.every(path => files.has(path)), 'Only local fixture URLs may be requested')
  })
}
