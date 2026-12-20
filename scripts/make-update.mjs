// 仅准备本地发布资产。始终由维护者另行决定是否上传。
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync } from 'node:fs'
import { join,resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { registerHooks } from 'node:module'
import assert from 'node:assert/strict'
import { signManifest } from './release-key.mjs'
const hook = registerHooks({ resolve(name, ctx, next){
  if (ctx.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
  return next(name,ctx)
}})
const { parseRelease, releaseName, checkBinary } = await import('../src/main/updateFeed.ts')
hook.deregister()
const {version} = JSON.parse(readFileSync('package.json','utf8'))
const channel = JSON.parse(readFileSync('src/main/update-channel.json','utf8'))
const build = readFileSync('electron-builder.yml','utf8')
const buildDir = build.match(/^ +output: (dist-exe\d+)\s*$/m)?.[1]
assert(buildDir, '请检查打包输出目录')
const installer = join(buildDir,'Anc-' + version + '-安装包.exe')
const [notesPath, hotPath] = process.argv.slice(2)
if (!notesPath) throw Error('请指定本次更新的简短说明文件。')
const notes = readFileSync(notesPath,'utf8').trim()
assert(notes && notes.length <= 1200,'请使用 1 至 1200 字的说明。')
const hot = hotPath ? JSON.parse(readFileSync(hotPath,'utf8')) : undefined
const bytes = readFileSync(installer)
assert(bytes.length > 1024**2 && bytes.toString('ascii',0,2) === 'MZ', '找不到打包的 Windows 安装程序')
const sha256 = createHash('sha256').update(bytes).digest('hex')
const payload = JSON.stringify({ schema:1, target:'anc-win-x64', version, size:bytes.length, sha256, notes, hot })
const raw = signManifest(payload)
const manifest = parseRelease(raw,channel)
const output = resolve('release-assets','v'+version)
const file = join(output,releaseName(version))
const feed = join(output,'anc-stable.json')
mkdirSync(output,{recursive:true})
if (existsSync(file) && !await checkBinary(file,manifest)) {
  throw Error('本地已有同版本的不同安装包，请先递增版本号。')
}
if (!existsSync(file)) copyFileSync(installer,file)
assert(await checkBinary(file,manifest),'安装文件校验失败。')
writeFileSync(feed,raw+'\n')
assert.deepEqual(parseRelease(readFileSync(feed,'utf8'),channel),manifest)
console.log('已签名并验证',version,sha256)
console.log('仅在本地生成',output)
