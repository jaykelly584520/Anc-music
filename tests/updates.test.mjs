import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
const hook = registerHooks({resolve(name, ctx, next) {
  if (ctx.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
  return next(name,ctx)
}})
const { Updater } = await import('../src/main/update.ts')
const { assetUrl, releaseName, parseRelease, fetchRelease, validRedirect, compareVersion, downloadBinary, checkBinary } =
  await import('../src/main/updateFeed.ts')
hook.deregister()

const {privateKey,publicKey} = generateKeyPairSync('ed25519')
const channel = {repository:'test/anc', publicKey:publicKey.export({type:'spki',format:'der'}).toString('base64')}
const binary = Buffer.from('safe test fixture, never executed')
const release = {schema:1, target:'anc-win-x64', version:'2.14.10', size:binary.length,notes:'新版',
  sha256:createHash('sha256').update(binary).digest('hex')}
function signed(patch = {}) {
  const payload = JSON.stringify({...release,...patch})
  return JSON.stringify({payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')})
}
function setup(t, overrides = {}) {
  const directory = mkdtempSync(join(tmpdir(),'anc-update-'))
  t.after(() => rmSync(directory,{force:true,recursive:true}))
  const events = [], launches = [], files = {manifest:signed(), bytes:binary}
  const host = {directory, current:'2.14.9',channel,
    notify:s => events.push(s), launch:async (...args) => {launches.push(args)},
    fetcher:async u => new Response(u.pathname.endsWith('.json') ? files.manifest : files.bytes),...overrides}
  const updater = new Updater(host)
  return {updater,host,directory,events,launches,files}
}

test('更新地址仅使用固定 HTTPS 仓库、限定版本的发布标签和 GitHub 资源域名', async () => {
  assert.equal(compareVersion('2.14.10','2.14.9'),1)
  const src = assetUrl(channel)
  assert.equal(src.href,'https://github.com/test/anc/releases/latest/download/anc-stable.json')
  assert.equal(assetUrl(channel,'2.14.10').href,'https://github.com/test/anc/releases/download/v2.14.10/anc-win-x64-2.14.10.exe')
  const tag = 'https://github.com/test/anc/releases/download/v2.14.10/anc-stable.json'
  const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/abc?token=test'
  for (const url of ['http://release-assets.githubusercontent.com/file','https://evil.invalid/file', tag.replace('test/','other/'),
    'https://github.com/test/anc/comments','https://release-assets.githubusercontent.com:8443/test',tag.replace('github.com','user@github.com')]) {
    assert.equal(validRedirect(new URL(url),src,channel),false,url)
  }
  const chain=[src.href,tag,cdn]
  const raw=signed()
  const body=await fetchRelease(channel,new AbortController().signal, async (url,opts) => {
    assert.equal(url.href,chain.shift())
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.redirect,'manual')
    return chain.length ? Response.redirect(chain[0]) : new Response(raw)
  })
  assert.equal(body,raw)
  assert.deepEqual(parseRelease(raw,channel),release)
  assert.throws(() => releaseName('../../bad'))
})

test('拒绝未签名、被改动、其他平台、错版及超限的清单，不接受任意 CSS', async () => {
  assert.throws(() => parseRelease('{}',channel))
  assert.throws(() => parseRelease(signed().replace('新版','改版'),channel))
  for (const p of [{size:-1},{target:'arm64'},{version:'../bin'},{sha256:'bad'}, {size: 1024**3},
    {hot:{revision:1,values:{accent:'url(test)'}}}, {hot:{revision:1,values:{fontSize:100}}},
    {hot:{revision:2,values:{lyricFocus:.1}}},{hot:{revision:0,values:{accent:'#123456'}}}]) {
    assert.throws(() => parseRelease(signed(p),channel))
  }
  await assert.rejects(fetchRelease(channel,new AbortController().signal, async () => new Response(' '.repeat(32769))),/size/)
  await assert.rejects(fetchRelease(channel,new AbortController().signal, async () => Response.redirect('https://invalid.example/')), /redirect/)
})

test('新版本下载后跨重启保留，再次校验后仅启动固定文件，外部传入安装参数无效',async t => {
  const {updater,host,launches,directory} = setup(t)
  assert.equal((await updater.action('check')).status,'available')
  assert.equal((await updater.action('download')).status,'ready')
  const file = join(directory,releaseName(release.version))
  assert.deepEqual(readFileSync(file),binary)
  assert.equal(await checkBinary(file,release),true)
  const next = new Updater(host)
  assert.equal(next.view().status,'ready')
  await next.action({file:'alternate'})
  assert.equal(launches.length,0)
  await next.action('restart')
  assert.deepEqual(launches,[[file,true]])
  const installed = new Updater({...host,current:release.version})
  assert.equal(installed.view().status,'idle')
  assert.deepEqual(readdirSync(directory),[])
})

test('已暂存的文件被改动后，重启前阻止启动并允许重新下载',async t => {
  const {updater,directory,launches} = setup(t)
  await updater.action('check')
  await updater.action('download')
  writeFileSync(join(directory,releaseName(release.version)),Buffer.alloc(binary.length))
  const result=await updater.action('restart')
  assert.equal(result.status,'available')
  assert.match(result.error,/校验/)
  assert.deepEqual(launches,[])
  assert.equal((await updater.action('download')).status,'ready')
})

test('下载中断、长度错误、摘要错误都不留下可用的安装文件',async t => {
  const {directory} = setup(t)
  for (const data of [Buffer.alloc(1),Buffer.alloc(binary.length),Buffer.alloc(binary.length + 1)]) {
    await assert.rejects(downloadBinary(channel,release,directory,new AbortController().signal,()=>{}, async()=>new Response(data)))
    assert.deepEqual(readdirSync(directory),[])
  }
  const controller = new AbortController()
  await assert.rejects(downloadBinary(channel,release,directory,controller.signal,()=>controller.abort(),async()=>new Response(binary)))
  assert.deepEqual(readdirSync(directory),[])
})

test('网络不可达、尚未发布和检测到回退版本时不会误报当前最新', async t => {
  for (const [out,fetcher] of [['unpublished',async()=>new Response(null,{status:404})],
    ['error',async()=>{throw Error('network')}], ['error',async()=>new Response(signed({version:'2.0.1'}))],
    ['latest',async()=>new Response(signed({version:'2.14.9'}))]]) {
    const {updater} = setup(t,{fetcher})
    assert.equal((await updater.action('check')).status,out)
  }
})

test('下载时连续点击只发出一个请求，可取消并重新下载，不打断播放', async t => {
  let count = 0
  const {updater,launches} = setup(t,{fetcher:async (url,{signal}) => {
    if(url.pathname.endsWith('.json')) return new Response(signed())
    if(++count === 1) return new Promise((_,reject) => {
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
    })
    return new Response(binary)
  }})
  await updater.action('check')
  const waiting = updater.action('download')
  while(!count) await new Promise(resolve=>setImmediate(resolve))
  assert.equal((await updater.action('download')).status,'downloading')
  await updater.action('cancel')
  assert.equal((await waiting).status,'available')
  assert.equal(count,1)
  assert.equal((await updater.action('download')).status,'ready')
  assert.equal(launches.length,0)
  await updater.action('atQuit')
  await updater.action('defer')
  await updater.onExit()
  assert.equal(launches.length,0)
  await updater.action('atQuit')
  await updater.onExit()
  assert.equal(launches.length,1)
  assert.equal(launches[0][1],false)
})

test('外观热更新无需重启，持久化、回退、跨版本隔离及禁止重复推送', async t => {
  const {updater,host,events,files,launches} = setup(t)
  const values = {accent:'#645dec',translation:.76,heroPeriod:90}
  files.manifest=signed({version:host.current,hot:{revision:1,values}})
  assert.equal((await updater.action('check')).visualOnly,true)
  assert.equal((await updater.action('download')).status,'available')
  assert.deepEqual((await updater.action('apply')).style,values)
  assert.deepEqual(events.at(-1).style,values)
  assert.deepEqual(new Updater(host).view().style,values)
  assert.equal(new Updater({...host,current:'2.15.0'}).view().style,undefined)
  await updater.action('restore')
  const after = new Updater(host)
  assert.equal(after.view().style,undefined)
  assert.equal((await after.action('check')).status,'latest')
  files.manifest=signed({version:host.current,hot:{revision:2,values}})
  assert.equal((await after.action('check')).status,'available')
  assert.equal(launches.length,0)
  assert.equal(after.view().auto,false)
  after.setAuto(true)
  assert.equal(new Updater(host).view().auto,true)
})
