import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { appleBounds } from '../src/shared/applePanel.ts'

const procs = []
globalThis.fakeApplePlayer = (exe,args,opts) => {
  const proc = Object.assign(new EventEmitter(),{exe,args,opts,exitCode:null,
    stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),commands:[]})
  proc.stdin.on('data',chunk=>proc.commands.push(chunk.toString().trim()))
  proc.say = text => proc.stdout.write(text+'\n')
  proc.kill = () => { proc.exitCode = 0; proc.emit('exit',0) }
  procs.push(proc)
  return proc
}
const hooks = registerHooks({resolve(name, ctx, next) {
  if(name==='electron')return next('data:text/javascript,export const app={isPackaged:false,getAppPath:()=>"anc",getPath:()=>"test-data"}',ctx)
  if(name==='node:child_process')return next('data:text/javascript,export const spawn=globalThis.fakeApplePlayer',ctx)
  return next(name.startsWith('.')&&!name.endsWith('.ts') ? name+'.ts' : name,ctx)
}})
const {AppleEmbedded} = await import('../src/main/platforms/appleEmbedded.ts')
hooks.deregister()
delete globalThis.fakeApplePlayer
const track = 'https://music.apple.com/cn/song/42'
function fixture(t) {
  procs.length=0
  const events=[], profiles=[]
  const owner=Object.assign(new EventEmitter(),{isDestroyed:()=>false,
    getNativeWindowHandle:()=>Buffer.from([1,2,0,0,0,0,0,0]),
    webContents:Object.assign(new EventEmitter(),{isDestroyed:()=>false,send:(name,event)=>{
      assert.equal(name,'platforms:apple-state')
      events.push(event)
    }})
  })
  const player=new AppleEmbedded(()=>owner,v=>profiles.push(v))
  t.after(()=>{player.close(); for(const p of procs)p.kill()})
  return {owner,player,profiles,events}
}

test('内置框使用相对坐标，异常尺寸一律隐藏', () => {
  const box={left:0,top:.06325,right:1,bottom:1}
  assert.equal(appleBounds(box),'bounds 0 63250 1000000 1000000')
  for(const invalid of [null,{}, {...box,left:-1},{...box,top:NaN},{...box,bottom:1.001},
    {...box,right:.001},{...box,top:'0.3'}]) assert.equal(appleBounds(invalid),'hide')
})

test('Apple Music 在已有窗口内复用子视图，拒收任意链接、脚本和页面内容', t => {
  const {owner,player,profiles,events}=fixture(t)
  assert.throws(()=>player.open('https://example.invalid/'))
  assert.equal(procs.length,0)
  player.open(track+'?return=bad')
  player.open('https://music.apple.com/cn/library/songs')
  assert.equal(procs.length,1)
  const proc=procs[0]
  assert.equal(proc.opts.windowsHide,true)
  assert.deepEqual(proc.args.map(x=>x.replaceAll('\\','/')),['513','test-data/apple-webview'])
  assert.ok(proc.commands.includes('open '+track))
  proc.say('ready')
  proc.say('loaded')
  proc.say('{"account":"someone"}')
  proc.say('signed-in unexpected')
  assert.deepEqual(events,['open','open','ready','loaded'])
  assert.equal(profiles.length,0)
  proc.say('signed-in')
  assert.ok(profiles[0].account)
  proc.say('signed-out')
  assert.equal(profiles[1],null)
  player.command('back')
  player.command('reload\nopen https://example.invalid')
  player.bounds(null)
  owner.emit('resize')
  assert.deepEqual(proc.commands.slice(-3),['back','hide','layout'])
  proc.say('playing')
  assert.equal(events.at(-1),'playing')
  player.stopPlayback()
  assert.equal(events.at(-1),'closed')
  assert.equal(proc.commands.at(-1),'close')
  assert.equal(owner.listenerCount('move'),0)
  assert.equal(owner.webContents.listenerCount('did-start-loading'),0)
  player.open(track)
  proc.say('playing')
  proc.kill()
  assert.equal(events.at(-1),'open')
  owner.webContents.emit('render-process-gone')
  assert.equal(events.at(-1),'closed')
  assert.equal(procs[1].commands.at(-1),'close')
})

test('后台验证不展示页面、不误判订阅，前台接管时保留同一个播放器',async t=>{
  const {player,events}=fixture(t)
  const guest=player.verify('tw')
  assert.ok(procs[0].commands.includes('open https://music.apple.com/tw/library/songs'))
  assert.equal(player.verify(),guest)
  procs[0].say('loaded')
  procs[0].say('signed-out')
  assert.equal(await guest,null)
  assert.deepEqual(events,[])
  assert.equal(procs[0].commands.at(-1),'close')
  const check=player.verify()
  player.open(track)
  const p=procs.at(-1)
  p.say('signed-in')
  assert.ok((await check).account)
  assert.equal(procs.length,2)
  assert.ok(!p.commands.includes('close'))
  const clear=player.logout()
  assert.equal(p.commands.at(-1),'clear')
  p.say('cleared')
  await clear
  assert.equal(events.at(-1),'closed')
  assert.equal(p.commands.at(-1),'close')
})

test('退出失败时保留错误提示，子进程停止后可重新启动',async t=>{
  const {player,events}=fixture(t)
  player.open()
  procs[0].say('no-runtime')
  assert.equal(events.at(-1),'no-runtime')
  player.open(track)
  const clear=player.logout()
  procs[1].say('clear-error')
  await assert.rejects(clear,/未能清除/)
  player.open(track)
  procs.at(-1).kill()
  assert.equal(events.at(-1),'startup-error')
})

test('会员点歌使用内置会话，忽略过期请求且只回传有效播放进度', t => {
  const {player,events,profiles}=fixture(t)
  for (const bad of ['0','42?test','42\nclose','-1']) assert.throws(()=>player.play('cn',bad,12,1))
  player.play('cn','42',12,.75)
  const p = procs[0]
  assert.deepEqual(p.commands,['hide','song 12 cn 42 750'])
  p.say('signed-in')
  p.say('signed-out')
  assert.equal(profiles.length,1)
  assert.ok(profiles[0].account)
  p.say('track 11 playing 300 170000')
  p.say('track 12 playing extra')
  assert.deepEqual(events,[])
  p.say('track 12 playing 5200 169000')
  assert.deepEqual(events.at(-1),{request:12,state:'playing',position:5.2,duration:169})
  player.command({seek:7.25})
  player.command({volume:0})
  player.command({seek:Infinity})
  player.command({volume:1.5})
  player.command('resume\nclose')
  assert.deepEqual(p.commands.slice(-2),['seek 7250','volume 0'])
  player.play('tw','99',13,1)
  p.say('track 12 ended')
  p.say('track 13 restricted')
  assert.equal(events.length,2)
  assert.equal(events[1].state,'restricted')
  player.stopPlayback()
  assert.equal(p.commands.at(-1),'close')
})

test('个人歌单和播放互不抢占，同步去重，拒绝串单和非 Apple 封面', async t => {
  const {player,events}=fixture(t)
  const answer = (i,data) => procs[0].say('library '+i+' '+Buffer.from(JSON.stringify(data)).toString('base64'))
  player.play('cn','42',1,.45)
  await assert.rejects(player.library('cn','p.1/../../test'),/编号/)
  const a=player.library('cn',''), b=player.library('cn','')
  const p=procs[0]
  assert.equal(p.commands.filter(x=>x.startsWith('library ')).length,1)
  p.say('track 1 playing')
  answer(1,{status:'ok',playlists:[{id:'p.a',name:'晨间',cover:'https://bad.invalid/'},{id:'p.a',name:'重复'},{id:'a',name:'无效'}]})
  assert.deepEqual((await a).playlists,[{id:'p.a',name:'晨间',cover:'',platform:'apple'}])
  assert.deepEqual(await a,await b)
  const detail=player.library('cn','p.a')
  assert.equal(p.commands.at(-1),'library 2 cn p.a')
  answer(1,{status:'signin'})
  answer(2,{status:'ok',tracks:[{id:'114',title:'测试曲目'},{id:'114/1',title:'错误编号'}]})
  assert.equal((await detail).tracks.length,1)
  assert.deepEqual(events,[{request:1,state:'playing'}])
  assert.equal(procs.length,1)
  assert.ok(!p.commands.includes('close'))
})

test('官方播放器仅响应所选歌曲的完整播放按钮，试听、订阅和其他歌曲均不点击', () => {
  const source=readFileSync(new URL('../src/main/platforms/appleNative/Transport.js',import.meta.url),'utf8')
  const where={origin:'https://music.apple.com',pathname:'/cn/song/slug/42'}
  let clicks=0
  const button={innerText:'试听',getAttribute:()=>null,querySelector:()=>true,getClientRects:()=>[1],click:()=>clicks++}
  const item={currentTime:8,duration:123,volume:1,readyState:3,paused:false,pause(){this.paused=true}}
  const doc={querySelectorAll:q=>q==='audio,video'?[item]:[button]}
  const run=new Function('location','document','return (\n'+source+'\n)')(where,doc)
  for(const label of ['试听','試聽','Preview','订阅','立即试用','Play Preview']){
    button.innerText=label
    assert.notEqual(run('42','start',0,1),'sent')
  }
  button.innerText='播放'
  button.getAttribute=k=>k==='aria-label'?'播放试听':null
  assert.equal(run('42','start',0,1),'restricted')
  button.getAttribute=()=>null
  assert.equal(run('43','start',0,1),'wait')
  where.origin='https://example.invalid'
  assert.equal(run('42','start',0,1),'wait')
  where.origin='https://music.apple.com'
  button.disabled=true
  assert.notEqual(run('42','start',0,1),'sent')
  assert.equal(clicks,0)
  button.disabled=false
  assert.equal(run('42','start',0,.55),'sent')
  assert.equal(clicks,1)
  assert.equal(item.volume,.55)
  assert.equal(run('42','state',0,.55),'playing 8000 123000')
  run('42','pause',0,.55)
  assert.equal(run('42','seek',150000,.55),'paused 123000 123000')
})
