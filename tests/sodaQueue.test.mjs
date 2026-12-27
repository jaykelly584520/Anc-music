import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createSodaQueue} from '../src/renderer/src/sodaQueue.ts'
import {isSodaStation,playlistStation} from '../src/shared/sodaRadio.ts'

const song = id => ({guid:'pl:qishui:t:'+id, sourcePlatform:'qishui'})
const batch = n => Array.from({length:20},(_, i)=>song(n*20+i))
function fixture(fetch) {
  const state={queue:batch(0),index:0,playOrder:batch(0).map((_,i)=>i)}
  const radio=createSodaQueue('EXPLORE',fetch)
  const ensure=()=>radio.ensure(()=>state,change=>Object.assign(state,change),true)
  return {state,ensure}
}

test('汽水连续推荐合并并发请求，数百首后仍能补歌、保留当前曲目和有效顺序',async()=>{
  let calls=0
  const {state:s,ensure}=fixture(async mode=>{
    assert.equal(mode,'EXPLORE')
    const fresh=batch(++calls)
    return [song(0),...fresh,...fresh,{...song('alien'),sourcePlatform:'qq'}]
  })
  await Promise.all([ensure(),ensure(),ensure()])
  assert.equal(calls,6)
  assert.equal(s.queue.length,140)
  assert.deepEqual(s.playOrder.slice(0,20),batch(0).map((_,i)=>i))
  const played=new Set()
  for(let i=0;i<450;i++){
    const current=s.queue[s.index]
    assert.ok(current && !played.has(current.guid))
    played.add(current.guid)
    await ensure()
    assert.equal(s.queue[s.index],current)
    assert.ok(s.queue.length<310)
    assert.equal(new Set(s.playOrder).size,s.queue.length)
    const pos=s.playOrder.indexOf(s.index)
    assert.ok(pos>=0 && pos<s.playOrder.length-1)
    s.index=s.playOrder[pos+1]
  }
  assert.ok(calls>20)
})

test('汽水补歌期间保留用户的下一首，废弃的队列不接收迟到的返回',async()=>{
  const pending=Promise.withResolvers()
  let calls=0
  const {state,ensure}=fixture(()=>++calls===1?pending.promise:Promise.resolve([]))
  const done=ensure()
  state.queue.push(song(29))
  state.playOrder.splice(1,0,20)
  pending.resolve(batch(1))
  await done
  assert.equal(state.playOrder[1],20)
  assert.equal(state.queue[20].guid,song(29).guid)
  assert.equal(state.queue.length,40)
  const delayed=Promise.withResolvers()
  let active=true, writes=0
  const radio=createSodaQueue('DEFAULT',()=>delayed.promise)
  const job=radio.ensure(()=>active?state:undefined,()=>writes++,false)
  active=false
  delayed.resolve(batch(2))
  await job
  assert.equal(writes,0)
})

test('汽水推荐连续重复、空批次、断网均停止刷请求，保留原队列',async()=>{
  for(const [response,limit] of [[()=>batch(0),2],[()=>[],1],[()=>{throw Error('offline')},1]]) {
    let calls=0
    const {state,ensure}=fixture(async()=>{calls++;return response()})
    await ensure()
    await ensure()
    assert.equal(calls,limit)
    assert.deepEqual(state.queue,batch(0))
  }
})

test('只有汽水推荐和场景电台支持续播，个人歌单和其他平台不混入',()=>{
  for (const mode of ['DEFAULT','EXPLORE','FAMILIAR','scene-123']) assert.equal(isSodaStation(mode),true)
  for (const bad of ['toString','scene-','scene-a',null,'1','scene-12/34']) assert.equal(isSodaStation(bad),false)
  assert.equal(playlistStation('pl:qishui:p:scene-21'),'scene-21')
  for(const guid of ['pl:qq:p:scene-21','pl:qishui:p:123','pl:qishui:r:scene-21']) assert.equal(playlistStation(guid),undefined)
})

test('仅默认随机在推荐大量重复时使用目录里的其他电台，用户选的频道始终独立',async()=>{
  for(const [station,shuffle,blended] of [['DEFAULT',true,true],['DEFAULT',false,false],['scene-4',true,false],['FAMILIAR',true,false],['EXPLORE',true,false]]){
    const channels=[]
    let state={queue:batch(0),index:0,playOrder:batch(0).map((_,i)=>i)}
    const sessions=createSodaQueue(station,async mode=>{
      channels.push(mode)
      return mode===station?batch(0):batch(channels.length)
    },async()=>['scene-60','scene-62','scene-48'])
    await sessions.ensure(()=>state,next=>{state=next},shuffle)
    if(blended){
      assert.equal(state.queue.length,140)
      assert.equal(new Set(channels.slice(1,4)).size,3)
      assert.ok(channels.slice(1).every(s=>s.startsWith('scene-')))
    }else{
      assert.deepEqual(channels,[station,station])
      assert.equal(state.queue.length,20)
    }
  }
})
