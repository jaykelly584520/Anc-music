import { registerHooks } from 'node:module'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spotifyBounds, spotifyItem, spotifyNavigation, spotifyTarget } from '../src/shared/spotify.ts'

const opened = []
let last, loading
class View {
  constructor(options){
    last=this
    this.options=options
    const wc=new EventEmitter()
    this.webContents=Object.assign(wc,{
      session:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}},
      isDestroyed:()=>!!wc.destroyed,getURL:()=>wc.url || '',
      setWindowOpenHandler:fn=>{wc.popup=fn},setAudioMuted:value=>{wc.muted=value},setZoomFactor:n=>{wc.zoom=n},
      close(){wc.destroyed=true},stop(){},
      loadURL(url){return loading(wc,url)}
    })
  }
  setVisible(value){this.visible=value}
  getVisible(){return this.visible}
  setBackgroundColor(){}
  setBounds(rect){this.rect=rect}
}
globalThis._spotifyFixture={View,opened}
const hooks = registerHooks({resolve(name,context,next){
  if(name==='electron') return {shortCircuit:true,url:'data:text/javascript,export const WebContentsView=globalThis._spotifyFixture.View; export const shell={openExternal:async x=>globalThis._spotifyFixture.opened.push(x)}'}
  if(context.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name))name += '.ts'
  return next(name,context)
}})
const { SpotifyPlayer } = await import('../src/main/platforms/spotifyPlayer.ts')
hooks.deregister()
function windowMock() {
  const contentView={view:null,addChildView(v){this.view=v},removeChildView(v){assert.equal(this.view,v);this.view=null}}
  const webContents=Object.assign(new EventEmitter(),{getZoomFactor:()=>1.25,send(){}})
  return Object.assign(new EventEmitter(),{contentView,webContents,isDestroyed:()=>false,getContentSize:()=>[1050,720]})
}
const commit=(wc,url,code=200)=>{
  wc.url=url
  wc.emit('did-navigate',{},url,code)
  wc.emit('dom-ready')
}
test('Spotify 「喜欢的歌曲」直达官网，分享链接去掉跟踪参数，限制第三方导航',()=>{
  const item='https://open.spotify.com/track/'+'1'.repeat(22)
  assert.equal(spotifyTarget('favorites'),'https://open.spotify.com/collection/tracks')
  assert.equal(spotifyTarget('search',item+'?si=test'),item)
  assert.equal(spotifyItem(item.replace('/track/','/intl-zh/track/')),item)
  assert.equal(spotifyTarget('search','a/b?c'),'https://open.spotify.com/search/a%2Fb%3Fc')
  for(const url of ['http://open.spotify.com','https://open.spotify.com.invalid','https://x@open.spotify.com','javascript:alert(1)','file:///a']) {
    assert.equal(spotifyNavigation(url),false)
    assert.equal(spotifyItem(url),undefined)
  }
  assert.throws(()=>spotifyTarget('__proto__'))
  assert.ok(spotifyNavigation(spotifyTarget('login')))
  assert.equal(spotifyBounds({x:0,y:0,width:Infinity,height:360},1,1000,800),null)
})
test('Spotify 的 DOM 已显示时，无需等待慢图片。切换到遮挡状态会静音，退出销毁',async()=>{
  const host=windowMock(), player=new SpotifyPlayer('test')
  loading=(wc,url)=>{commit(wc,url);return new Promise(()=>{})}
  await player.prepare(host)
  assert.equal(last.webContents.muted,true)
  assert.deepEqual([last.options.webPreferences.sandbox,last.options.webPreferences.nodeIntegration,last.options.webPreferences.preload],[true,false,undefined])
  player.bounds(host,{x:50,y:80,width:1040,height:680})
  assert.deepEqual(last.rect,{x:63,y:100,width:987,height:620})
  assert.ok(last.visible && !last.webContents.muted)
  await player.load(host,'favorites')
  assert.equal(last.webContents.getURL(),spotifyTarget('favorites'))
  await player.browser('favorites',undefined,true)
  assert.equal(opened.at(-1),spotifyTarget('favorites'))
  player.bounds(host,null)
  assert.ok(!last.visible && last.webContents.muted)
  host.webContents.emit('did-start-loading')
  assert.ok(last.webContents.isDestroyed() && !host.contentView.view)
})
test('Spotify 被拦截时保留上一个来源，延迟响应不能重建已关闭的播放器',async()=>{
  const host=windowMock(), player=new SpotifyPlayer('test')
  loading=async(wc,url)=>commit(wc,url,403)
  await assert.rejects(player.prepare(host),/无法加载/)
  assert.equal(host.contentView.view,null)
  let finish
  loading=(wc,url)=>new Promise(resolve=>{finish=()=>{commit(wc,url);resolve()}})
  const job=player.load(host,'home')
  player.close()
  finish()
  await assert.rejects(job,/无法加载/)
  assert.equal(host.contentView.view,null)
})
