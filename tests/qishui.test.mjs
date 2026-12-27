import assert from 'node:assert/strict'
import { test } from 'node:test'
import { registerHooks } from 'node:module'
const hook=registerHooks({resolve(name, ctx, next) {
  if (ctx.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name+='.ts'
  return next(name,ctx)
}})
const {makeSodaLibrary,collectSodaPages,sodaLines,sodaTrack} = await import('../src/main/platforms/api/qishui.ts')
const {validClipStart,platformLines,rebaseLyrics} = await import('../src/renderer/src/platformPlayback.ts')
const {coverUrl} = await import('../src/renderer/src/utils.ts')
const {connectFoliumQishui} = await import('../src/main/platforms/api/foliumQishui.ts')
hook.deregister()

const song={id:'7888502255313823188',title:'雾色',durationMs:180000,artists:[{id:'456',name:'一'},{name:'二'}],
  album:{name:'青山',coverUrl:'https://img.byteimg.com/cover.jpg'}}
function source(over={}) {
  const caps={
    'auth@1':{logout:async()=>{}},
    'catalog@1':{},'search@1':{searchSongs:async()=>({items:[song]}),searchPlaylists:async()=>({items:[]})},
    'explore@1':{getFeed:async()=>({sections:[{items:[{kind:'song',song}]}]})},
    'recommendations@1':{getPersonalFmCatalog:async()=>({scenes:[{id:'1',label:'爵士'}]}),
      getPersonalFm:async()=>[song,song]},
    'playback.audio@1':{getAudioSource:async()=>({url:'media',preview:true,clipStartMs:46000})},...over
  }
  return makeSodaLibrary({capabilities:caps,hasAccount:()=>false,takeMedia:m=>m==='media',forget(){}})
}

test('汽水编号逐位保留，拒绝无效编号和未知封面域名',() => {
  assert.equal(sodaTrack(song).id,song.id)
  assert.equal(sodaTrack(song).artist,'一 / 二')
  assert.equal(sodaTrack(song).cover,song.album.coverUrl)
  assert.equal(sodaTrack({...song,album:{coverUrl:'https://invalid.org/p.png'}}).cover,'')
  assert.throws(()=>sodaTrack({...song,id:'1/2'}),/编号/)
})

test('推荐页并发读合并，电台可播放，游客不请求私人歌单',async()=>{
  const api=source()
  const [one,two]=await Promise.all([api.home(),api.home()])
  assert.equal(one,two)
  assert.equal(one.songs[0].id,song.id)
  assert.equal(one.playlists[0].id,'scene-1')
  const station=await api.playlistTracks('scene-1')
  assert.equal(station.name,'爵士')
  assert.equal(station.tracks.length,1)
  await assert.rejects(api.playlistTracks('scene-0'),/电台/)
  assert.equal((await api.search('青山')).tracks[0].album,'青山')
  assert.equal((await api.search('   ')).tracks.length,0)
  assert.deepEqual(await api.stream(song.id),{url:'media',preview:true,clipStartMs:46000})
})

test('汽水按实际可播音质择优，同档选高码率，优先整首，保留试听标记',async()=>{
  // Exercise the bundled provider with metadata fixtures only. No network or audio.
  const base='https://test.douyinvod.com/'
  const item=(quality,bitrate,locked=false)=>({
    main_url:base+quality+'-'+bitrate,video_meta:{quality,bitrate},encrypt_info:{encrypt:locked}
  })
  const variant=(...video_list)=>({video_model_info:{video_model:{video_list}}})
  const standard=item('medium',64000), high=item('higher',128000), higher=item('highest',256000)
  const lossless=item('lossless',800000), hires=item('hi_res',1400000)
  let full
  const preview={...variant(hires),duration:{start_ms:12000}}
  const api=makeSodaLibrary(connectFoliumQishui({get:()=>'',set(){},clear(){}},{available:()=>false},
    async url=>{
      if (url.pathname.endsWith('/client/token/get/')) return Response.json({client_token:'fixture'})
      assert.ok(url.pathname.endsWith('/media/mget/'))
      return Response.json({data:{media_list:[{media_id:song.id,track_entity:{player_info:{full,preview}}}]}})
    }))
  for(const candidates of [[standard,high,higher,lossless,hires],[standard,higher,lossless],[standard,high,higher],[standard]]) {
    full=variant(...candidates,item('hi_res',2000000,true))
    assert.deepEqual(await api.stream(song.id),{url:candidates.at(-1).main_url,preview:false})
  }
  full=variant(item('hi_res',2000000,true))
  assert.deepEqual(await api.stream(song.id),{url:hires.main_url,preview:true,clipStartMs:12000})
})

test('汽水电台图案按编号固定，不能注入 HTML，也不依赖 NAS',()=>{
  const id='pl:qishui:p:scene-1'
  const uri=coverUrl(0,id)
  assert.match(uri,/^data:image\/svg\+xml/)
  assert.equal(uri,coverUrl(12345,id))
  assert.notEqual(uri,coverUrl(12345,id+'1'))
  assert.equal(coverUrl(12345,id+'<bad>'),null)
  assert.equal(coverUrl(12345,'pl:qishui:t:33'),null)
})

test('汽水歌单按游标读取，处理短页、去重和不前进的分页',async()=>{
  const keys=[]
  const list=await collectSodaPages(async offset=>{
    keys.push(offset)
    return offset ? {items:[{id:'1'},{id:'2'}],hasMore:false} :
      {items:[{id:'1'}],nextOffset:100,hasMore:true}
  })
  assert.deepEqual(keys,[0,100])
  assert.deepEqual(list.map(x=>x.id),['1','2'])
  await assert.rejects(collectSodaPages(async()=>({items:[song],nextOffset:0,hasMore:true})),/分页/)
})

test('汽水逐字与翻译按时间而非行号匹配，试听中段只保留跨越起点的歌词',()=>{
  const raw = sodaLines({format:'krc',text:'[1000,1000]<0,1000,0>一\n[45000,3000]<0,1500,0>二<1500,1500,0>三\n[48000,1000]<0,1000,0>四',
    translationText:'[00:45.12]two and three\n[00:48.00]four', translationFormat:'lrc'})
  assert.equal(raw[0].translation,undefined)
  assert.equal(raw[1].translation,'two and three')
  const lines=rebaseLyrics(platformLines(raw),46000)
  assert.equal(lines.length,2)
  assert.equal(lines[0].time,0)
  assert.equal(lines[0].words[0].end,.5)
  assert.equal(lines[1].time,2)
  assert.equal(lines[1].translation,'four')
  assert.equal(validClipStart(0),true)
  for(const bad of [-1,null,undefined,NaN,Infinity,253000,'0']) assert.equal(validClipStart(bad,253000),false)
})

test('汽水不使用过期、未授权的播放地址，不让已退出账号的旧请求启动',async()=>{
  const stream = result => source({'playback.audio@1':{getAudioSource:async()=>result}}).stream(song.id)
  await assert.rejects(stream({url:'unapproved'}),/可用/)
  await assert.rejects(stream({url:'media',expiresAt:Date.now()-1000}),/失效/)
  const slow=Promise.withResolvers()
  const api=source({'playback.audio@1':{getAudioSource:()=>slow.promise}})
  const result=api.stream(song.id)
  await api.logout()
  slow.resolve({url:'media'})
  await assert.rejects(result,/账号已切换/)
})

test('汽水二维码过期及取消不会在迟到的回调中变成已登录',async()=>{
  const slow = Promise.withResolvers()
  const auth = {startLogin:async()=>'opaque',createQr:async()=>'data:image/png;base64,YWJj',cancelLogin:async()=>{},
    checkLogin:()=>slow.promise,getLoginStatus:async()=>({id:'123',nickname:'测试'})}
  const api=source({'auth@1':auth})
  const code=await api.qrStart()
  assert.notEqual(code.key,'opaque')
  const poll=api.qrPoll(code.key)
  await api.cancel(code.key)
  slow.resolve({state:'confirmed'})
  assert.equal((await poll).state,'expired')
  assert.equal(api.hasAccount(),false)
  assert.equal((await api.qrPoll('missing')).state,'expired')
})

test('汽水推荐模式与电台分类透传，去重并拒绝旧会话返回', async()=>{
  const calls=[]
  const pending=Promise.withResolvers()
  const api=source({'recommendations@1':{
    getPersonalFmCatalog:async()=>({categories:[{id:'mood',label:'心情'}],scenes:[{id:'12',category:'mood',label:'快乐'}]}),
    getPersonalFm:async opts=>{calls.push(opts);return calls.length===5?pending.promise:[song,song,{id:'invalid'}]}
  }})
  assert.equal((await api.home()).playlists[0].radioGroup,'心情')
  for(const mode of ['DEFAULT','EXPLORE','FAMILIAR','scene-12']) {
    assert.deepEqual((await api.radio(mode)).map(row=>row.id),[song.id])
    assert.deepEqual(calls.at(-1),mode==='scene-12'?{mode:'SCENE_RCMD',submode:'12'}:{mode,submode:''})
  }
  await assert.rejects(api.radio('scene-wrong'),/电台/)
  const previous=api.radio('DEFAULT')
  await api.logout()
  pending.resolve([song])
  await assert.rejects(previous,/账号已切换/)
})

test('汽水场景目录只读一次，首页、详情与曲目列表共用图标，异常或缺图时保留本地图案', async t=>{
  const direct='https://img.douyinpic.com/jazz.png'
  const base='https://img.douyinpic.com/'
  const scene=(id,text,url_info)=>({entity:{feed_mode:{scene_mode:{scene_mode_id:id},text,url_info}}})
  const feed_mode=[
    scene(1,'爵士',direct),
    scene(1,'重复',base+'second.png'),
    scene(2,'夜晚',{urls:['https://invalid.example/',base],uri:'icons/night',template_prefix:'thumb'}),
    scene(3,'通勤',{urls:[base+'commute.png']}),
    scene(4,'缺图'),
    scene(5,'非安全地址','http://img.douyinpic.com/icon.png'),
    scene(6,'仿冒地址',{urls:['https://img.douyinpic.com.invalid/icon.png']}),
    scene(7,'缺少路径',{urls:[base]}),
    scene(8,'异常端口', 'https://img.douyinpic.com:8080/icon.png')
  ]
  const network=t.mock.method(globalThis,'fetch',async()=>{throw new Error('测试不允许联网')})
  let catalogReads=0
  const bridge=connectFoliumQishui({get:()=>'',set(){},clear(){}},{available:()=>false},async url=>{
    if (url.pathname.endsWith('/client/token/get/')) return Response.json({client_token:'fixture'})
    assert.ok(url.pathname.endsWith('/feed/mode/'))
    catalogReads++
    return Response.json({data:{feed_mode_block:[{title:'情景',feed_mode}]}})
  })
  const calls=[]
  const api=makeSodaLibrary({...bridge,capabilities:{
    ...bridge.capabilities,
    'explore@1':{getFeed:async()=>({sections:[{items:[{kind:'song',song}]}]})},
    'recommendations@1':{...bridge.capabilities['recommendations@1'],
      getPersonalFm:async opts=>{calls.push(opts);return [song,song]}}
  }})
  // Folium caches the scene catalog at module scope. Clear it on this mock connection only.
  t.after(()=>api.logout())
  const {playlists}=await api.home()
  assert.deepEqual(playlists.map(p=>p.id),Array.from({length:8},(_,i)=>'scene-'+(i+1)))
  assert.equal(playlists[0].name,'爵士')
  assert.ok(playlists.every(p=>p.radioGroup==='情景'))
  assert.deepEqual(playlists.map(p=>p.cover),[
    direct,base+'icons/night~thumb-image.image',base+'commute.png','','','','',''
  ])
  for(const p of playlists) {
    const meta=await api.playlistMeta(p.id)
    const list=await api.playlistTracks(p.id)
    assert.equal(meta.cover,p.cover)
    assert.equal(list.cover,p.cover)
    assert.deepEqual(list.tracks.map(track=>track.cover),[song.album.coverUrl])
    if(!p.cover) assert.match(coverUrl(0,'pl:qishui:p:'+p.id),/^data:image\/svg\+xml/)
  }
  assert.deepEqual(calls,playlists.map(p=>({mode:'SCENE_RCMD',submode:p.id.slice(6)})))
  assert.deepEqual((await api.home()).playlists,playlists)
  assert.equal(catalogReads,1)
  assert.equal(network.mock.callCount(),0)
})
