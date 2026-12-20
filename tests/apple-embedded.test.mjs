import { strict as assert } from 'node:assert'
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
  const guest=player.verify()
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
