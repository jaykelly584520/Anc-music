import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const state = {nasRev:0,authed:true,queue:[],navigate(route){state.route = route}}
globalThis.__favStore = {getState:()=>state,setState:v=>Object.assign(state,typeof v==='function'?v(state):v)}
const hooks = registerHooks({
  resolve(name,ctx,next) {
    if(ctx.parentURL?.endsWith('/favoriteActions.ts') && name==='./store') {
      return {url:'data:text/javascript,export const usePlayer=globalThis.__favStore',shortCircuit:true}
    }
    if (ctx.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
    return next(name,ctx)
  }
})
const fav = await import('../src/renderer/src/favoriteActions.ts')
const { storedLikes,savedTrack,favoritePlaylistId } = await import('../src/renderer/src/favoriteData.ts')
const { setSource } = await import('../src/renderer/src/source.ts')
const { api } = await import('../src/renderer/src/api.ts')
const { toTrack } = await import('../src/renderer/src/platformLibrary.ts')
hooks.deregister()
const liked = fav.hasHeart
const saved = new Map()
const data = (platform,id='7750011151522222222') => ({platform,id,title:'小调',album:'春日',artist:'乐队',duration:190000})
const track = (source,id) => toTrack(data(source,id))
const ok = data=>({ok:true,data})
let providers
let writes
globalThis.localStorage = {
  getItem:key=>saved.get(key) ?? null, setItem:(key,value)=>saved.set(key,value),removeItem:key=>saved.delete(key)
}
const service = {list:async()=>ok(providers)}
globalThis.window = {fn:{platforms:service},localStorage}
async function signIn(id,user) {
  providers=user ? [{id, favoriteScope:user}] : []
  await fav.updateFavoriteAccounts()
}
test.beforeEach(async()=>{
  saved.clear()
  setSource('qishui')
  state.nasRev++
  writes=[]
  service.favorites=async()=>ok({tracks:[]})
  service.setFavorite=async (platform,id,liked,scope,playlist)=>{
    writes.push({platform,id,liked,scope,playlist})
    return ok({id,liked})
  }
  await signIn('qishui','setup'+state.nasRev)
})
test('全部原生账号音源都有读写通道，网页播放器与本地文件不冒充账号',()=>{
  for (const src of ['fnos','qishui','netease','qq','kugou','emby','jellyfin','navidrome','subsonic','audiostation']) {
    assert.equal(fav.supportsAccount(src),true,src)
  }
  for (const src of ['apple','spotify','ytmusic','bodian','local','unknown']) assert.equal(fav.supportsAccount(src),false)
})
test('登录后拉取多页红心并去重，同来源所有曲目副本共用状态，点击双向写入', async()=>{
  const first=track('qishui','11')
  const second=track('qishui','13')
  const calls=[]
  service.favorites=async(platform,page)=>{
    calls.push(page)
    return ok(page===0 ? {tracks:[data(platform,'11'),data(platform,'12')],next:2}
      : {tracks:[data(platform,'12'),data(platform,'13')]})
  }
  await Promise.all([fav.syncFavorites('qishui'),fav.syncFavorites('qishui')])
  assert.deepEqual(calls,[0,2])
  assert.equal(fav.deviceLikes('qishui').size,3)
  assert.ok(liked({...first}))
  assert.ok(liked(second))
  await fav.toggleHeart(first)
  assert.equal(liked({...first}),false)
  assert.equal(fav.deviceLikes('qishui').size,2)
  await fav.toggleHeart(first)
  assert.equal(liked({...first}),true)
  assert.deepEqual(writes.map(w=>[w.id,w.liked]),[['11',false],['11',true]])
  assert.match(fav.heartLabel(track('qishui','62')),/加入本机喜欢.*同步账号/)
  service.favorites=async()=>ok({tracks:[]})
  await fav.syncFavorites('qishui',true)
  assert.equal(liked(first),false,'官网取消后在应用中刷新')
})
test('未登录只保存在这台电脑，登录或切账号后不会把上一人的收藏自动传上去',async()=>{
  await signIn('qishui')
  const row=track('qishui')
  assert.match(fav.heartLabel(row),/加入本机喜欢.*未登录/)
  await fav.toggleHeart(row)
  assert.equal(liked(row),true)
  assert.equal(writes.length,0)
  await signIn('qishui','user1')
  assert.equal(liked(row),false)
  await fav.toggleHeart(row)
  await signIn('qishui','user2')
  assert.equal(liked(row),false)
  assert.equal(writes.length,1)
  assert.equal(writes[0].scope,'user1')
  await signIn('qishui','user1')
  assert.equal(liked(row),true)
  await signIn('qishui')
  assert.equal(liked(row),true)
})
test('写失败或平台回复了其他歌曲时所有界面保持原状，快速双击只写一次',async()=>{
  const row=track('qishui')
  await fav.syncFavorites('qishui')
  let resolve,calls=0
  service.setFavorite=()=>{calls++;return new Promise(res=>resolve=res)}
  const first=fav.toggleHeart(row)
  await fav.toggleHeart({...row})
  assert.equal(calls,1)
  assert.equal(liked(row),false)
  resolve({ok:false,msg:'账号过期'})
  await assert.rejects(first,/过期/)
  assert.equal(liked(row),false)
  service.setFavorite=async()=>ok({id:'other',liked:true})
  await assert.rejects(fav.toggleHeart(row),/确认/)
  assert.equal(liked(row),false)
})
test('旧账号和旧音源迟到的写入或分页不会进入当前曲库',async()=>{
  const row=track('qishui')
  let deferred, reply
  service.favorites=() =>new Promise(resolve=>deferred=resolve)
  service.setFavorite=()=>new Promise(resolve=>reply=resolve)
  const read=fav.syncFavorites('qishui')
  const write=fav.toggleHeart(row)
  await signIn('qishui','new')
  deferred(ok({tracks:[data('qishui')]}))
  reply(ok({id:row.platformId,liked:true}))
  await Promise.all([read,write])
  assert.equal(liked(row),false)
  const old=fav.syncFavorites('qishui')
  setSource('qq')
  setSource('qishui')
  deferred(ok({tracks:[data('qishui')]}))
  await old
  assert.equal(liked(row),false)
})
test('一次刷新期间完成写入时，较早发出的响应不能冲掉新红心',async()=>{
  const row=track('qishui')
  await fav.syncFavorites('qishui')
  let resolve
  service.favorites=()=>new Promise(res=>resolve=res)
  const job=fav.syncFavorites('qishui',true)
  await fav.toggleHeart(row)
  resolve(ok({tracks:[]}))
  await job
  assert.equal(liked(row),true)
})
test('不完整的返回不能清空旧收藏，离线时保留上一次结果',async()=>{
  const row=track('qishui','41')
  service.favorites=async()=>ok({tracks:[data('qishui','41')]})
  await fav.syncFavorites('qishui')
  service.favorites=async()=>ok({tracks:[],note:'未读完整'})
  await fav.syncFavorites('qishui',true)
  assert.ok(liked(row))
  service.favorites=async()=>({ok:false,msg:'离线'})
  await assert.rejects(fav.syncFavorites('qishui',true),/离线/)
  assert.ok(liked(row))
  assert.equal(fav.likesNote('qishui'),'离线')
})
test('来源不匹配和异常路径绝不进入写通道；本地文件只保存编号',async()=>{
  await assert.rejects(fav.toggleHeart(track('qq','123')),/所属音源/)
  const row=track('qishui')
  await assert.rejects(fav.toggleHeart({...row,sourcePlatform:'qq'}),/所属音源/)
  await assert.rejects(fav.toggleHeart(track('qishui','a/../b')),/来源/)
  const local={guid:'local:987',title:'本地',localPath:'C:\\music\\song.flac'}
  await fav.toggleHeart(local)
  assert.equal(liked(local),true)
  assert.doesNotMatch(saved.get(fav.favoriteKey('local')),/song\.flac/)
  assert.equal(writes.length,0)
})
test('飞牛取消同步更新队列的所有副本，旧列表的 isFavorite 不再覆盖新值',async t=>{
  setSource('fnos')
  const row={guid:'nasSong',title:'歌',isFavorite:true}
  state.queue=[row,{...row}]
  t.mock.method(api,'favorites',async()=>({list:[row],total:1}))
  const remove=t.mock.method(api,'favoriteRemove',async()=>{})
  await fav.syncFavorites('fnos')
  await fav.toggleHeart(row)
  assert.equal(remove.mock.callCount(),1)
  assert.equal(liked(row),false)
  assert.ok(state.queue.every(t=>!t.isFavorite))
})
test('群晖无歌单不会写，绑定后随账号发送歌单编号，解绑后不再显示旧列表',async()=>{
  setSource('audiostation')
  await signIn('audiostation','nas-a')
  const row=track('audiostation','music_5')
  await assert.rejects(fav.toggleHeart(row),/个人歌单/)
  assert.equal(state.route.name,'favorites')
  assert.equal(writes.length,0)
  fav.choosePlaylist('playlist_personal_normal/1')
  await fav.syncFavorites('audiostation')
  await fav.toggleHeart(row)
  assert.equal(writes[0].playlist,'playlist_personal_normal/1')
  assert.ok(liked(row))
  fav.choosePlaylist('')
  assert.equal(liked(row),false)
})
test('收藏本地快照不存文件、播放链接、私有封面参数或服务器地址',()=>{
  const row=track('qishui')
  const item={...row,coverId:'https://img.example/a.png?token=demo',streamUrl:'https://example.net/audio',audioSpec:{path:'secret'}}
  const raw=JSON.stringify([savedTrack(item,'qishui')])
  assert.doesNotMatch(raw,/token|streamUrl|secret/)
  assert.equal(storedLikes(raw,'qishui')[0].coverId,'https://img.example/a.png')
  assert.deepEqual(storedLikes(raw,'qq'),[])
  assert.deepEqual(storedLikes('{bad','qishui'),[])
  for(const platform of ['emby','jellyfin','audiostation','subsonic','navidrome']){
    const entry={...track(platform,'12'),coverId:'https://private.example/image?key=secret'}
    assert.doesNotMatch(JSON.stringify(savedTrack(entry,platform)),/private|secret/)
  }
})
test('歌单分享链接只解析本网域数字 ID，不打开任意链接',()=>{
  assert.equal(favoritePlaylistId('qq','https://y.qq.com/n/ryqq/playlist/317'), '317')
  assert.equal(favoritePlaylistId('netease','https://music.163.com/#/playlist?id=42'), '42')
  assert.equal(favoritePlaylistId('kugou','https://www.kugou.com/yy/special/single/300.html'), undefined)
  for(const url of ['https://qq.com.invalid/playlist/12','https://qq.com@other.example/playlist/2','file:///playlist/12','javascript:alert(1)','0','..']) {
    assert.equal(favoritePlaylistId('qq',url),undefined)
  }
})
