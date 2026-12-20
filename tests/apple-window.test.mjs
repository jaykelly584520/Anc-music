import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { EventEmitter } from 'node:events'
import { registerHooks } from 'node:module'
import { appleAccount, applePlayerTarget, isAppleMusicPage, isApplePersonalResponse } from '../src/main/platforms/appleAccount.ts'

const official = 'https://music.apple.com/cn/'
const personal = {
  method: 'GET', webContentsId: 12, statusCode: 200, fromCache: false,
  url: 'https://amp-api.music.apple.com/v1/me/library/playlists?limit=2'
}

test('Apple 仅接受同一窗口中来自官方个人资料库的成功应答', () => {
  assert.equal(isApplePersonalResponse(personal, 12), true)
  for (const change of [
    { webContentsId: 17 }, { webContentsId: undefined }, { statusCode: 401 }, { statusCode: 403 },
    { fromCache: true }, { method: 'OPTIONS' }, { method: 'POST' },
    { url: 'https://api.music.apple.com/v1/catalog/cn/songs/23' },
    { url: 'https://api.music.apple.com/v1/me/storefront' },
    { url: 'https://api.music.apple.com.example.org/v1/me/library' },
    { url: 'http://api.music.apple.com/v1/me/library' }
  ]) assert.equal(isApplePersonalResponse({ ...personal, ...change }, 12), false)
})

test('Apple 公开标题、单独的个人菜单、正在登录、旧占位名均不证明登录', () => {
  for (const s of [{}, { name:'artist' }, { library:true }, { name:'登录',library:true },
    { library:true, name:'Apple Music' }, { name:'登录', signIn:true, library:true }]) {
    assert.equal(appleAccount(s, false), null)
  }
  assert.equal(appleAccount({ signIn:true }, true), null)
  assert.equal(appleAccount({ name:'账号显示名', library:true }, false).account, '账号显示名')
  assert.equal(appleAccount({ name:'user@example.invalid' }, true).account, 'Apple Music 网页用户')
})

test('Apple 网页播放器仅允许官方曲目及搜索页面，不允许任意跳转或转发附加参数', () => {
  assert.equal(applePlayerTarget(),official)
  for (const page of ['song/314','album/24','library/songs','login']) {
    assert.equal(applePlayerTarget(official+page+'?next=x'),official+page)
  }
  assert.equal(applePlayerTarget(official+'album/12?i=1&redirect=x'), official+'album/12?i=1')
  assert.equal(applePlayerTarget(official+'search?term=Janji%20Song&ref=x'), official+'search?term=Janji%20Song')
  for (const url of [official+'account', official+'album/x?i=123', 'https://example.invalid/', 'app://abc',
    'https://music.apple.com@example.invalid/cn/search?term=test', 'https://music.apple.com:8123/cn/search?term=abc',
    'https://name@music.apple.com/cn/search?term=test']) assert.throws(()=>applePlayerTarget(url))
  assert.equal(isAppleMusicPage('https://idmsa.apple.com/'), false)
})

const windows = []
let listener
class Window extends EventEmitter {
  constructor(options) {
    super()
    windows.push(this)
    this.options=options
    this.visible=options.show
    this.destroyed=false
    this.state={}
    this.webContents=Object.assign(new EventEmitter(), {
      id:12, getURL:()=>this.url, setUserAgent(){}, setAudioMuted:m=>{this.muted=m},
      setWindowOpenHandler(){}, isDestroyed:()=>this.destroyed, isCurrentlyAudible:()=>false,
      session:{webRequest:{onCompleted:(filter, cb)=>{listener=cb}}},
      executeJavaScriptInIsolatedWorld: async ()=> this.state
    })
  }
  async loadURL(url) {this.url=url;this.webContents.emit('did-navigate');this.webContents.emit('dom-ready')}
  isVisible(){return this.visible}
  isMinimized(){return false}
  show(){this.visible=true}
  focus(){}
  isDestroyed(){return this.destroyed}
  destroy(){if(!this.destroyed){this.destroyed=true;this.emit('closed')}}
}
globalThis.appleMusicTestWindow=Window
const hooks = registerHooks({resolve(name, ctx, next) {
  if(name==='electron')return next('data:text/javascript,export const BrowserWindow=globalThis.appleMusicTestWindow',ctx)
  if(name.startsWith('.')&&!name.endsWith('.ts'))name+='.ts'
  return next(name,ctx)
}})
const { AppleMusicWindow } = await import('../src/main/platforms/appleWindow.ts')
hooks.deregister()
delete globalThis.appleMusicTestWindow
const flush=()=>new Promise(resolve=>setImmediate(resolve))

function setup(t) {
  windows.length=0
  listener=undefined
  t.mock.timers.enable({apis:['setTimeout']})
  const updates=[]
  const player = new AppleMusicWindow('persist:anc-plat-apple', profile=>updates.push(profile))
  t.after(()=>player.close())
  return {player,updates,tick:async ms=>{t.mock.timers.tick(ms);await flush()}}
}

test('Apple 窗内登录后自动识别，不在验证成功后关闭正在使用的网页播放器', async t=>{
  const {player,updates,tick}=setup(t)
  player.open()
  const w=windows[0]
  assert.equal(w.options.webPreferences.partition,'persist:anc-plat-apple')
  assert.ok(w.options.webPreferences.sandbox)
  await tick(300)
  assert.deepEqual(updates,[])
  listener(personal)
  w.state={name:'用户一',library:true}
  await tick(300)
  assert.equal(updates[0].account,'用户一')
  assert.ok(!w.destroyed)
  player.open(official+'album/11?i=33')
  assert.equal(windows.length,1)
  assert.equal(w.url,official+'album/11?i=33')
  w.state={name:'用户二',library:true}
  await tick(300)
  assert.equal(updates.at(-1).account,'用户二')
  w.state={signIn:true}
  for(let i=0;i<3;i++)await tick(5500)
  assert.equal(updates.at(-1),null)
})

test('切换音源只停止正在播放的官方窗口，保留登录或已暂停的页面',t=>{
  const {player}=setup(t)
  player.open(official+'login')
  const w=windows[0]
  player.stopPlayback()
  assert.equal(w.destroyed,false)
  player.open(official+'song/123')
  w.webContents.emit('media-started-playing')
  w.webContents.emit('media-paused')
  player.stopPlayback()
  assert.equal(w.destroyed,false)
  w.webContents.emit('media-started-playing')
  player.stopPlayback()
  assert.equal(w.destroyed,true)
})

test('Apple 合并多个验证请求，验证完成后只销毁临时页面',async t=>{
  const {player,updates,tick}=setup(t)
  const p=player.verify()
  assert.equal(player.verify(),p)
  const w=windows[0]
  assert.equal(w.visible,false)
  assert.equal(w.muted,true)
  listener(personal)
  await tick(300)
  assert.equal((await p).account,'Apple Music 网页用户')
  assert.equal(updates.length,1)
  assert.ok(w.destroyed)
  assert.equal(listener,undefined)
  const p2=player.verify()
  player.open()
  assert.ok(windows[1].visible)
  assert.ok(!windows[1].muted)
  windows[1].state={name:'已登录',library:true}
  await tick(1)
  assert.ok(await p2)
  assert.ok(!windows[1].destroyed)
})

test('Apple 关窗、退出、超时、跳转登录域均不能让旧页面重新写回账号',async t=>{
  const {player,updates,tick}=setup(t)
  let resolve
  const pending=player.verify()
  windows[0].state=new Promise(r=>{resolve=r})
  await tick(1)
  player.close()
  assert.equal(await pending,null)
  resolve({name:'过期',library:true})
  await flush()
  assert.deepEqual(updates,[])
  const pending2=player.verify()
  const win=windows.at(-1)
  await win.loadURL('https://idmsa.apple.com/')
  listener(personal)
  await tick(25001)
  assert.equal(await pending2,null)
  assert.ok(win.destroyed)
  assert.deepEqual(updates,[])
})
