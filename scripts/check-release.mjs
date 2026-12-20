// Local rehearsal using release bytes. Never contacts GitHub or launches the EXE.
import assert from 'node:assert/strict'
import { createReadStream, mkdtempSync, readFileSync, readdirSync, rmdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { registerHooks } from 'node:module'
const hooks = registerHooks({ resolve(name, ctx, next){
  if (ctx.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
  return next(name,ctx)
}})
const { Updater } = await import('../src/main/update.ts')
const { releaseName, parseRelease, assetUrl, checkBinary, compareVersion } = await import('../src/main/updateFeed.ts')
hooks.deregister()
const json = file => JSON.parse(readFileSync(file,'utf8'))
const channel = json('src/main/update-channel.json')
const {version} = json('package.json')
const current = process.argv[2] || '2.14.9'
assert(compareVersion(version,current)>0)
const src = resolve('release-assets', 'v' + version)
const raw = readFileSync(join(src, 'anc-stable.json'),'utf8')
const release = parseRelease(raw, channel)
const binary = join(src, releaseName(version))
assert.equal(release.version,version)
assert(await checkBinary(binary, release))
const directory = mkdtempSync(resolve('.tmp', 'anc-release-check-'))
const statuses = new Set()
const launches = []
const host = {
  channel, current, directory, notify:({status}) => statuses.add(status),
  launch:async (file, restart) => {
    assert(await checkBinary(file, release))
    launches.push([file, restart])
  },
  fetcher:async url => {
    if (url.href === assetUrl(channel).href) return new Response(raw)
    assert.equal(url.href, assetUrl(channel,version).href)
    return new Response(Readable.toWeb(createReadStream(binary)), {headers:{'Content-Length':String(release.size)}})
  }
}
const updater = new Updater(host)
assert.equal((await updater.action('check')).status,'available')
assert.equal((await updater.action('download')).status,'ready')
const resumed = new Updater(host)
assert.equal(resumed.view().status,'ready')
await resumed.action('atQuit')
await resumed.onExit()
assert.deepEqual(launches,[[join(directory,releaseName(version)),false]])
const upgraded = new Updater({...host,current:version})
assert.equal(upgraded.view().status,'idle')
assert.deepEqual(readdirSync(directory),[])
rmdirSync(directory)
console.log(JSON.stringify({from:current,version,bytes:release.size,sha256:release.sha256,statuses:[...statuses],externalRequests:0,executed:false}))
