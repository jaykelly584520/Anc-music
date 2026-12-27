import test from 'node:test'
import assert from 'node:assert/strict'
import { removalFor, trackOrigin } from '../src/renderer/src/trackRemoval.ts'
import { filterPlaybackQueue } from '../src/renderer/src/logoutQueue.ts'

const nas = { guid:'track_01', title:'a' }
const local = { guid:'local:123', localPath:'demo.flac' }
const platforms = ['qishui','netease','kugou','qq','apple','spotify',
  'navidrome','emby','jellyfin']
const plan=(track,queue,source='fnos',index=0)=>removalFor({track,index,fromQueue:true},queue,source)
test('NAS file operations require the NAS library and a NAS track', () => {
  assert.equal(plan(nas,[]).kind,'nas')
  assert.equal(plan(nas,[nas],'qishui').kind,'queue')
  assert.equal(plan(local,[local],'apple').kind,'local')
  for(const t of [{guid:'local:missing'},{guid:'pl:broken'},{...nas,sourcePlatform:'qq'},
    {...nas,onlineOnly:true},{...nas,platformId:'12'},{...local,sourcePlatform:'qq'},
    {...nas,localPath:'path'},{guid:'../vol1/path'}]) {
    assert.ok(!['local','nas'].includes(plan(t,[t]).kind))
  }
})
test('read-only platforms never request server deletion, including mixed queues and repeats', () => {
  for(const p of platforms) {
    const track={guid:'pl:'+p+':t:23',sourcePlatform:p}
    assert.equal(trackOrigin(track),p)
    assert.equal(plan(track,[track],p).kind,'queue')
    assert.equal(plan(track,[track],'fnos').kind,'queue')
    assert.equal(plan(track,[local],'fnos').kind,'unavailable')
    assert.equal(removalFor({track,index:3},[track,track],p).kind,'unavailable')
    assert.equal(removalFor({track,index:3},[nas,track],p).position,1)
    assert.equal(plan(track,[track,nas,track],p,2).position,2)
  }
})
test('retired server entries cannot delete local or NAS tracks', () => {
  for (const id of ['subsonic', 'audiostation']) {
    const track = {guid:'pl:' + id + ':t:23', sourcePlatform:id}
    assert.ok(!['local','nas'].includes(plan(track,[track],'fnos').kind))
  }
})
test('remap exact playback positions, keep shuffle, advance correctly and empty the last slot',()=>{
  const list=[local,nas,local,nas]
  const drop=(current,slot)=>filterPlaybackQueue(list,current,[2,1,3,0],(_,i)=>i!==slot)
  assert.deepEqual(drop(3,1),{queue:[local,local,nas],playOrder:[1,2,0],index:2,retained:true,hasNext:true})
  assert.deepEqual(drop(1,1),{queue:[local,local,nas],playOrder:[1,2,0],index:2,retained:false,hasNext:true})
  assert.equal(drop(0,0).hasNext,false)
  assert.equal(drop(0,0).index,1)
  assert.deepEqual(filterPlaybackQueue([nas],0,[0],()=>false),
    {queue:[],index:-1,playOrder:[],retained:false,hasNext:false})
})
