import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

const hooks = registerHooks({resolve(name, ctx, next) {
  if (name === 'electron') return { shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
    'export const app = {getPath: () => globalThis.testUserDir}; export const safeStorage = globalThis.testStorage') }
  if (ctx.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
  return next(name,ctx)
}})
const keys = new Map()
let available = true
globalThis.testStorage = {
  isEncryptionAvailable() { return available },
  encryptString(text) { const key = randomUUID(); keys.set(key,text); return Buffer.from(key) },
  decryptString(data) { return keys.get(data.toString()) }
}
const { ConfigStore } = await import('../src/main/store.ts')
const { withoutNas } = await import('../src/renderer/src/logoutQueue.ts')
hooks.deregister()

test.beforeEach(t => {
  const root = mkdtempSync(join(tmpdir(), 'anc-preferences-'))
  globalThis.testUserDir = join(root,'current')
  mkdirSync(testUserDir)
  available = true
  keys.clear()
  t.after(() => rmSync(root,{ recursive:true,force:true }))
})

test('重启后，均衡器、交叉淡入、歌词来源、续播、静态封面和特效参数都保留', () => {
  const data = {eqOn:true,eqBands:[1,2,3,4,5,-6,-7,-8,0,1],crossfadeSec:4.5,
    lyricSource:'local',rememberPlayback:false,collagePaused:true,immersiveParams:{'tune.sun':.62}}
  new ConfigStore().patch(data)
  const actual = new ConfigStore().publicView()
  for (const [key,val] of Object.entries(data)) assert.deepEqual(actual[key], val, key)
  assert.deepEqual(readdirSync(testUserDir),['config.json'])
})

test('两种歌词分别保存样式，重启后恢复最后使用的一种，旧配置默认普通歌词', () => {
  const file = join(testUserDir,'config.json')
  for (const raw of [{}, {lyricsView:'unexpected'}]) {
    writeFileSync(file,JSON.stringify(raw))
    assert.equal(new ConfigStore().publicView().lyricsView,'regular')
  }
  const store = new ConfigStore()
  store.patch({lyricsView:'effect', immersiveStyle:'sonnet'})
  const effect = new ConfigStore().publicView()
  assert.equal(effect.lyricsView,'effect')
  assert.equal(effect.immersiveStyle,'sonnet')
  store.patch({lyricsView:'regular', nowPlayingStyle:'aurora'})
  const regular = new ConfigStore().publicView()
  assert.equal(regular.lyricsView,'regular')
  assert.equal(regular.nowPlayingStyle,'aurora')
  assert.equal(regular.immersiveStyle,'sonnet')
})

test('已移除的玻璃样式迁移到封面流光，其余偏好保持原值', () => {
  const file=join(testUserDir,'config.json')
  for(const key of ['glass','vinyl','aurora','sleeve','prism','mist','spectrum','fluid','echo','missing']){
    writeFileSync(file,JSON.stringify({nowPlayingStyle:key,volume:.36}))
    const prefs=new ConfigStore().publicView()
    assert.equal(prefs.nowPlayingStyle,key==='glass'?'mist':key==='missing'?'vinyl':key)
    assert.equal(prefs.volume,.36)
  }
})

test('不向界面发送机密字段或整份本地索引，关闭加密服务时不会把旧凭据写成明文', () => {
  const store = new ConfigStore()
  store.patch({baseUrl:'https://local.invalid',username:'A',password:'fake-password',token:'fake-token',
    keepLogin:true,accessCode:'fake-code',localTracks:[{localPath:'music.wav'}]})
  const contents = () => readFileSync(join(testUserDir,'config.json'),'utf8')
  const disk = JSON.parse(contents())
  for (const k of ['password','token','accessCode','localTracks']) assert.equal(k in store.publicView(),false)
  assert.doesNotMatch(contents(),/fake-|plain:/)
  available = false
  store.patch({volume:.26})
  assert.equal(JSON.parse(contents()).passwordEnc,disk.passwordEnc)
  assert.throws(() => store.patch({token:'changed-token'}), /安全存储/)
  assert.equal(store.all().token,'fake-token')
  assert.equal(JSON.parse(contents()).tokenEnc,disk.tokenEnc)
  available = true
  const next = new ConfigStore()
  next.hydrate()
  assert.equal(next.all().password,'fake-password')
  next.patch({keepLogin:false,rememberUser:false})
  const clean = JSON.parse(contents())
  assert.equal(clean.username,'')
  assert.equal(clean.baseUrl,'')
  assert.equal(clean.tokenEnc,undefined)
  assert.equal(clean.passwordEnc,undefined)
})

test('写入失败回退内存且不留下半截临时文件', () => {
  const store = new ConfigStore()
  const volume = store.all().volume
  mkdirSync(join(testUserDir,'config.json'))
  assert.throws(() => store.patch({volume:volume === 0 ? 1 : 0}))
  assert.equal(store.all().volume,volume)
  assert.deepEqual(readdirSync(testUserDir),['config.json'])
})

test('升级旧版明文配置后，转为系统凭据并可在下一次启动恢复', () => {
  const p = join(testUserDir,'config.json')
  writeFileSync(p,JSON.stringify({keepLogin:true,passwordEnc:'plain:'+Buffer.from('legacy-example').toString('base64')}))
  const store = new ConfigStore()
  store.hydrate()
  assert.equal(store.all().password,'legacy-example')
  assert.doesNotMatch(readFileSync(p,'utf8'),/plain:|legacy-example/)
  const next = new ConfigStore()
  next.hydrate()
  assert.equal(next.all().password,'legacy-example')
})

test('退出飞牛只移除飞牛歌曲，保留重复条目、随机顺序与当前歌曲身份', () => {
  const local = {guid:'x',localPath:'local.mp3'}, online = {guid:'pl:qishui:t:1'}, nas = {guid:'n'}
  const queue = [nas,online,local,nas,online]
  const order = [1,3,4,0,2]
  assert.deepEqual(withoutNas(queue,4,order),{queue:[online,local,online],index:2,playOrder:[0,2,1],retained:true})
  assert.deepEqual(withoutNas(queue,3,order),{queue:[online,local,online],index:2,playOrder:[0,2,1],retained:false})
  assert.deepEqual(withoutNas([nas],0,[0]),{queue:[],index:-1,playOrder:[],retained:false})
  assert.deepEqual(withoutNas([online,local],1,[0,0,4]),{queue:[online,local],index:1,playOrder:[0,1],retained:true})
})
