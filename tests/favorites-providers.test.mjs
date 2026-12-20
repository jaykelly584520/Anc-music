import { registerHooks } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const hooks = registerHooks({resolve(name,ctx,next) {
  if (ctx.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
  return next(name,ctx)
}})
const { makeSodaLibrary } = await import('../src/main/platforms/api/qishui.ts')
const { netSetFavorite, netFavorites } = await import('../src/main/platforms/api/library.ts')
const { qqFavoritesClient } = await import('../src/main/platforms/api/qqFavorites.ts')
const { kugouFavoritesClient } = await import('../src/main/platforms/api/kugouFavorites.ts')
const { subsonicFavorites, subsonicSetFavorite } = await import('../src/main/platforms/api/subsonic.ts')
const { embyFavorites, embySetFavorite } = await import('../src/main/platforms/api/emby.ts')
const { synoPersonalPlaylists, synoFavorites, synoSetFavorite } = await import('../src/main/platforms/api/syno.ts')
hooks.deregister()
const json = obj => Response.json(obj)
const fakeConfig = {username:'demo',userId:'user1',token:'mock',password:'fixture',baseUrl:'https://example.invalid'}
function mockFetch(t,fn) {
  const original = globalThis.fetch
  globalThis.fetch = (url,init) => fn(new URL(url),init)
  t.after(() => { globalThis.fetch = original })
}
const sodaId = '7888502255313823188'
const song = id => ({id,title:'音乐 '+id,artists:[{name:'歌手'}],durationMs:210000})
function soda(provider,linked=true) {
  return makeSodaLibrary({hasAccount:()=>linked,forget(){},capabilities:{
    'auth@1':{logout:async()=>{}},
    'songs@1':{getSong:async id=>song(id)},
    ...provider
  }})
}

test('汽水只认系统喜欢标记，不能把同名普通歌单当作收藏，64 位歌曲编号不截断',async()=>{
  const api = soda({
    'library@1':{getUserPlaylists:async()=>({items:[{name:'我喜欢',id:'1'},{name:'已赞',isLiked:true,id:'2',trackCount:2}]})},
    'catalog@1':{getPlaylistTracks:async(id,limit,offset) => {
      assert.equal(id,'2')
      return offset ? {items:[song('17')]} : {items:[song(sodaId)],hasMore:true,nextOffset:1}
    }}
  })
  const [a,b] = await Promise.all([api.favorites(),api.favorites()])
  assert.equal(a,b)
  assert.deepEqual(a.tracks.map(x=>x.id),[sodaId,'17'])
  assert.equal(a.total,2)
})
test('汽水歌单缺失时按红心编号分页补详情，去重、保序，并提示缺失曲目',async()=>{
  let reads=0
  const ids=Array.from({length:77},(_,i)=>String(BigInt(sodaId)+BigInt(i)))
  const api=soda({
    'library@1':{getUserPlaylists:async()=>({items:[]}),getLikedSongIds:async()=>({ids:[...ids,ids[0]],whole:true})},
    'songs@1':{getSong: async id=>{reads++; return id===ids[4] ? null : song(id)}}
  })
  const first=await api.favorites()
  assert.equal(reads,36)
  assert.match(first.note,/部分/)
  const pages=[first,await api.favorites(first.next),await api.favorites(72)]
  assert.equal(pages[2].next,undefined)
  assert.deepEqual(pages.flatMap(p=>p.tracks.map(t=>t.id)),ids.filter(id=>id!==ids[4]))
  assert.equal(reads,77)
  await api.logout()
  await assert.rejects(api.favorites(),/登录/)
})
test('汽水取消喜欢只提交 likeSong(id,false)，每次提交后重新读红心',async()=>{
  const calls=[]
  let status=false,reads=0
  const api=soda({
    'library@1':{getLikedSongIds:async()=>{reads++;return {ids:status?[sodaId]:[],whole:true}}},
    'mutations@1':{likeSong:async(id,liked)=>{calls.push([id,liked]);status=liked}}
  })
  await api.setFavorite(sodaId,true)
  await api.setFavorite(sodaId,false)
  assert.deepEqual(calls,[[sodaId,true],[sodaId,false]])
  assert.equal(reads,2)
  await assert.rejects(api.setFavorite('id?1',true),/编号/)
  await assert.rejects(soda({},false).setFavorite(sodaId,true),/登录/)
})
test('汽水写入成功但未回显时只复查，不盲目重复写入',async()=>{
  let writes=0
  const api=soda({'mutations@1':{likeSong:async()=>{writes++}},
    'library@1':{getLikedSongIds:async()=>({ids:[],whole:true})}})
  await assert.rejects(api.setFavorite(sodaId,true),/确认/)
  assert.equal(writes,1)
})
test('网易云用当前账号读取，写后回查，重复意图不会二次提交，切号不写',async t=>{
  let ids = [4,3],writes=0
  mockFetch(t,async url=>{
    assert.equal(url.pathname,'/api/song/detail')
    return json({songs:JSON.parse(url.searchParams.get('ids')).reverse().map(id=>({id,name:'歌'+id}))})
  })
  const send=async(raw,init)=>{
    const url=new URL(raw)
    assert.equal(url.origin,'https://music.163.com')
    if(url.pathname==='/api/nuser/account/get') return json({code:200,profile:{userId:21}})
    if(url.pathname==='/api/song/like/get') {
      assert.equal(url.searchParams.get('uid'),'21')
      return json({code:200,ids})
    }
    assert.equal(url.pathname,'/api/radio/like')
    assert.equal(init.method,'POST')
    writes++
    const body=new URLSearchParams(init.body)
    assert.equal(body.get('trackId'),'17')
    ids = body.get('like')==='true' ? [17,...ids] : ids.filter(x=>x!==17)
    return json({code:200})
  }
  assert.deepEqual((await netFavorites('',send,0)).tracks.map(t=>t.id),['4','3'])
  await netSetFavorite('17',true,'',send)
  await netSetFavorite('17',true,'',send)
  await netSetFavorite('17',false,'',send)
  await assert.rejects(netSetFavorite('17',true,'',send,()=>false),/变更/)
  await assert.rejects(netSetFavorite('17',true,''),/登录/)
  assert.equal(writes,2)
})

test('QQ 音乐读取 201 红心目录，按 mid + 曲库编号双重核验，写入和取消后回读', async()=>{
  const mid='abcDEF01234567'
  const calls=[]
  let liked=false,match=true,allowed=true
  const client = qqFavoritesClient(async(raw,init)=>{
    assert.equal(raw,'https://u.y.qq.com/cgi-bin/musicu.fcg')
    const {method,param} = JSON.parse(init.body).req_0
    let data
    if(method==='GetLoginUserInfo') data={info:{base:{encrypt_uin:'own',nick:'demo'}}}
    else if(method==='CgiGetDiss'){
      assert.deepEqual([param.dirid,param.enc_host_uin,param.song_begin],[201,'own',0])
      data={songlist:[{mid,id:71,name:'Title'}],total_song_num:1}
    }else if(method==='get_song_detail_yqq') data={track_info:{mid:match?mid:'other',id:71}}
    else if(method==='IsSongFanByMid') data={m_fan:{[mid]:liked}}
    else {
      assert.equal(param.dirId,201)
      assert.deepEqual(param.v_songInfo,[{songId:71,songType:0}])
      calls.push(method); liked=method==='AddSonglist'
      data={retCode:allowed?0:5}
    }
    return json({code:0,req_0:{code:0,data}})
  })
  assert.equal((await client.list(0)).tracks[0].id,mid)
  await client.set(mid,true)
  await client.set(mid,true)
  await client.set(mid,false)
  match=false
  await assert.rejects(client.set(mid,true),/核对/)
  assert.deepEqual(calls,['AddSonglist','DelSonglist'])
  match=true; allowed=false
  await assert.rejects(client.set(mid,true),/确认/)
})
test('酷狗只写用户系统喜欢目录，移除使用该目录返回的 fileid，保留其他歌曲',async()=>{
  const hash='AB'.repeat(16), other='CD'.repeat(16), edits=[]
  let rows=[{hash:other,name:'Other',fileid:200}]
  const client=kugouFavoritesClient('test',()=>true,async(cookie,method,data)=>{
    if(method==='lists')return {info:[{listid:8,name:'我喜欢'},{listid:2,name:'系统喜欢',source:1,type:0}]}
    assert.equal(data.listid,2)
    if(method==='songs')return {songs:rows,count:rows.length}
    edits.push(method)
    if(method==='add'){
      assert.equal(data.data[0].hash,hash)
      rows.unshift({hash:hash.toLowerCase(),name:'歌曲',fileid:778})
    }else{
      assert.deepEqual(data.data,[{fileid:778}])
      rows=rows.filter(x=>x.fileid!==778)
    }
    return {}
  })
  await client.set(hash,true,{title:'歌曲'})
  assert.deepEqual((await client.list(0)).tracks.map(t=>t.id),[hash,other])
  await client.set(hash,false)
  await client.set(hash,false)
  assert.deepEqual(edits,['add','remove'])
  assert.equal(rows[0].hash,other)
  await assert.rejects(client.set('bad',true),/编号/)
  await assert.rejects(kugouFavoritesClient('',()=>true).list(0),/扫码/)
})
test('酷狗不写同名自建歌单，不把缺失 fileid 当作歌曲编号',async()=>{
  let mode=0, writes=0
  const client=kugouFavoritesClient('test',()=>true,async(c,method)=>{
    if(method==='lists')return {info:[{listid:mode?2:3,name:'我喜欢'}]}
    if(method==='songs')return {songs:[{hash:'AF'.repeat(16),name:'歌曲'}]}
    writes++
  })
  await assert.rejects(client.set('AF'.repeat(16),false),/我喜欢/)
  mode=1
  await assert.rejects(client.set('AF'.repeat(16),false),/行号/)
  assert.equal(writes,0)
})
for (const platform of ['navidrome','subsonic']) test(platform+' 使用星标 API，同步不改普通歌单',async t=>{
  const paths=[]
  mockFetch(t,async url=>{
    paths.push(url.pathname.split('/').pop().replace(/\.view$/,''))
    assert.equal(url.searchParams.get('u'),'demo')
    if(!url.pathname.includes('getStarred2')) assert.equal(url.searchParams.get('id'),'s01')
    return json({'subsonic-response':{status:'ok',starred2:{song:[{id:'s01',title:'Title'}]}}})
  })
  const cfg={...fakeConfig,id:platform}
  assert.equal((await subsonicFavorites(cfg,platform)).tracks[0].id,'s01')
  await subsonicSetFavorite(cfg,'s01',true)
  await subsonicSetFavorite(cfg,'s01',false)
  assert.deepEqual(paths,['getStarred2','star','unstar'])
})
for(const platform of ['emby','jellyfin']) test(platform+' 只读取当前用户的音频收藏，POST 和 DELETE 只作用于 FavoriteItems',async t=>{
  const paths=[]
  const cfg={...fakeConfig,id:platform}
  mockFetch(t,async(url,init)=>{
    if(url.pathname==='/Items'){
      assert.equal(url.searchParams.get('userId'),'user1')
      assert.equal(url.searchParams.get('Filters'),'IsFavorite')
      assert.equal(url.searchParams.get('IncludeItemTypes'),'Audio')
      return json({Items:[{Id:'s01',Name:'Title',UserData:{IsFavorite:true}}],TotalRecordCount:1})
    }
    assert.equal(init.redirect,'error')
    assert.equal(url.pathname,'/Users/user1/FavoriteItems/s01')
    paths.push(init.method)
    if(paths.length===3) return json({IsFavorite:false})
    return init.method==='POST'?json({IsFavorite:true}):new Response(null,{status:204})
  })
  assert.equal((await embyFavorites(cfg,platform,0)).tracks[0].id,'s01')
  await embySetFavorite(cfg,'s01',true)
  await embySetFavorite(cfg,'s01',false)
  await assert.rejects(embySetFavorite(cfg,'s01',true),/确认/)
  assert.deepEqual(paths,['POST','DELETE','POST'])
})
test('群晖只允许个人普通歌单，移除前核对顺序，不覆盖整单，不修改共享歌单',async t=>{
  const pid='playlist_personal_normal/2'
  const cfg={...fakeConfig,id:'audiostation'}
  let ids=['music_1','music_3'], writes=0, drift=false
  mockFetch(t,async (url,init)=>{
    const params=init.method==='POST'?new URLSearchParams(init.body):url.searchParams
    assert.equal(params.get('library'),'personal')
    const method=params.get('method')
    if(method==='list')return json({success:true,data:{playlists:[
      {id:pid,type:'normal',library:'personal',name:'喜欢'},
      {id:pid+'1',type:'normal',library:'personal',sharing_status:'valid'},
      {id:'playlist_personal_smart/3',type:'smart',library:'personal'},
      {id:'playlist_shared_normal/4',type:'normal',library:'shared'}
    ]}})
    assert.equal(params.get('id'),pid)
    if(method==='getinfo'){
      const songs=ids.map(id=>({id,title:id}))
      if(drift)ids.reverse()
      return json({success:true,data:{playlists:[{id:pid,songs,library:'personal'}]}})
    }
    assert.equal(method,'updatesongs')
    assert.equal(init.method,'POST')
    writes++
    if(params.get('limit')==='0') ids.push(params.get('songs'))
    else {
      assert.equal(params.get('limit'),'1')
      assert.equal(params.get('songs'),'')
      ids.splice(Number(params.get('offset')),1)
    }
    return json({success:true})
  })
  assert.deepEqual(await synoPersonalPlaylists(cfg),[{id:pid,name:'喜欢'}])
  assert.equal((await synoFavorites(cfg,pid)).total,2)
  await synoSetFavorite(cfg,pid,'music_4',true)
  await synoSetFavorite(cfg,pid,'music_3',false)
  assert.deepEqual(ids,['music_1','music_4'])
  await assert.rejects(synoSetFavorite(cfg,pid+'1','music_4',false),/个人歌单/)
  drift=true
  await assert.rejects(synoSetFavorite(cfg,pid,'music_4',false),/顺序/)
  assert.equal(writes,2)
})
