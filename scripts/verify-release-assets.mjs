import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const hooks = registerHooks({ resolve(name, context, next) {
  if (context.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
  return next(name, context)
} })
const { checkBinary, parseRelease, releaseName } = await import('../src/main/updateFeed.ts')
hooks.deregister()

export async function verifyReleaseAssets(tag, directory, channel) {
  assert(tag?.startsWith('v'), '需要 v 开头的发布 tag')
  const version = tag.slice(1)
  const installer = join(directory, releaseName(version))
  const manifest = join(directory, 'anc-stable.json')
  const info = lstatSync(manifest, { throwIfNoEntry: false })
  assert(info?.isFile() && info.size <= 32 * 1024, '缺少有效的 anc-stable.json')
  const release = parseRelease(readFileSync(manifest, 'utf8'), channel)
  assert.equal(release.version, version, '签名清单版本与 tag 不一致')
  assert(lstatSync(installer, { throwIfNoEntry: false })?.isFile(), '缺少对应版本的 Windows 安装包')
  assert(await checkBinary(installer, release), '安装包大小或 SHA-256 与签名清单不一致')
  return release
}

async function verifyDraft(tag, channel) {
  assert(tag.startsWith('v'), '需要 v 开头的发布 tag')
  const name = releaseName(tag.slice(1))
  const gh = args => execFileSync('gh', [...args, '--repo', channel.repository], { encoding: 'utf8' })
  const metadata = JSON.parse(gh(['release', 'view', tag, '--json', 'isDraft,tagName']))
  assert(metadata.isDraft && metadata.tagName === tag, '只校验指定版本的 Release 草稿')
  const directory = mkdtempSync(join(tmpdir(), 'anc-verify-draft-'))
  try {
    gh(['release', 'download', tag, '--dir', directory, '--pattern', 'anc-stable.json', '--pattern', name])
    return await verifyReleaseAssets(tag, directory, channel)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [tag, directory] = process.argv.slice(2)
    assert(tag && directory, '用法：verify-release-assets.mjs <v版本> <产物目录或 --draft>')
    const channel = JSON.parse(readFileSync(new URL('../src/main/update-channel.json', import.meta.url), 'utf8'))
    const release = directory === '--draft'
      ? await verifyDraft(tag, channel)
      : await verifyReleaseAssets(tag, directory, channel)
    console.log(`已校验 ${tag} 的签名与安装包：SHA-256 ${release.sha256}`)
  } catch (error) {
    console.error(`发布校验失败：${error.code?.startsWith('ERR_') ? error.message : error.code ?? error.message}`)
    process.exitCode = 1
  }
}
