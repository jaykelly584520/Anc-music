// node --experimental-strip-types --test tests/source-switch.test.mjs
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const hooks = registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.endsWith('.ts') && name.startsWith('.') && !/\.\w+$/.test(name)) name += '.ts'
    return next(name, context)
  }
})
const { canSwitchSource, getSource, isPlatformSource, loadSource, setSource, sourceMode } =
  await import('../src/renderer/src/source.ts')
const { api, canEditNas, resetLibraryCache, prepareLibrary, primeLibrary } = await import('../src/renderer/src/api.ts')
const { SELF_HOSTED } = await import('../src/renderer/src/platformLibrary.ts')
const { LIBRARY_PLATFORMS } = await import('../src/main/platforms/api/library.ts')
const { SERVER_PLATFORMS } = await import('../src/main/platforms/api/servers.ts')
const { DEF_BY_ID } = await import('../src/main/platforms/defs.ts')
hooks.deregister()

const saved = new Map()
const nasCalls = []
const storageKey = 'anc:source'
const ok = data => ({ ok: true, data })
const track = (platform, id) => ({ platform, id, title: id, artist: 'Singer', duration: 152000 })

test('平台歌曲、专辑和歌单按页切片，统计总数不变，翻页不重复请求首页', async () => {
  setSource('qq')
  let count = 0
  const items = ['a','b','c'].map(id => ({ ...track('qq', id), name: id }))
  window.fn.platforms.libHome = async () => {
    count++
    return ok({ songs: items, albums: items, playlists: items })
  }
  for (const get of [api.tracks,api.albums,api.playlists]) {
    assert.equal((await get(1,1)).list.length,1)
    const next = await get(2,2)
    assert.equal(next.total,3)
    assert.equal(next.list.length,1)
    assert.match(next.list[0].guid,/:c$/)
    assert.equal((await get(3,2)).list.length,0)
  }
  assert.equal(count,1)
})
const storage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: key => saved.delete(key)
}

test.beforeEach(t => {
  // Stub only the external boundaries. Real renderer code handles routing, mapping and caching.
  const originals = ['window', 'localStorage'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
  const fn = {
    platforms: {},
    call: async request => {
      nasCalls.push(request)
      return ok({ list: [] })
    }
  }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { fn } })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  saved.clear()
  nasCalls.length = 0
  loadSource()
  resetLibraryCache()
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
})

test('飞牛旧分页在切源后不继续，即使用户立即切回也不会返回过时数据', async () => {
  const pending = Promise.withResolvers()
  let pages=0
  window.fn.call=async()=>{pages++;return pending.promise}
  const old=api.allTracks()
  setSource('qishui')
  setSource('fnos')
  pending.resolve(ok({list:[{guid:'old'}],total:500}))
  assert.deepEqual(await old,[])
  assert.equal(pages,1)
})

test('可选音源与主进程曲库、自建服务器和网页平台清单一致', () => {
  const all = Object.keys(sourceMode)
  assert.deepEqual(all.sort(), ['fnos', ...DEF_BY_ID.keys()].sort())
  assert.deepEqual(all.filter(canSwitchSource), ['fnos', 'spotify', ...LIBRARY_PLATFORMS].sort())
  assert.deepEqual(all.filter(id => sourceMode[id] === 'server'), [...SERVER_PLATFORMS].sort())
  assert.deepEqual([...SELF_HOSTED].sort(), [...SERVER_PLATFORMS].sort())
  assert.deepEqual(all.filter(id => sourceMode[id] === 'official'), ['spotify'])
  for (const id of ['fnos', 'spotify', ...LIBRARY_PLATFORMS]) {
    setSource(id)
    assert.equal(saved.get(storageKey), id)
    assert.equal(loadSource(), id)
    assert.equal(isPlatformSource(), id !== 'fnos')
  }
})

test('已移除音源及未知键不能覆盖当前音源，启动时清理旧值并回退飞牛', () => {
  for (const id of ['ytmusic', 'bodian', 'soda', 'subsonic', 'audiostation', 'unknown', '__proto__', 'constructor']) {
    setSource('qq')
    setSource(id)
    assert.equal(getSource(), 'qq')
    assert.equal(saved.get(storageKey), 'qq')
    saved.set(storageKey, id)
    assert.equal(loadSource(), 'fnos')
    assert.equal(saved.has(storageKey), false)
  }
})

test('首页和同词搜索分别复用在途请求，关键词与音源间互不串用', async t => {
  setSource('qq')
  const home = t.mock.fn(async id => ok({ songs: [track(id, 'home')] }))
  const search = t.mock.fn(async (id, kw) => ok({
    tracks: [track(id, kw)],
    albums: [{ platform: id, id: 'A', name: 'Album', artist: 'Singer' }],
    playlists: [{ platform: id, id: 'top:26', name: 'List' }]
  }))
  Object.assign(window.fn.platforms, { libHome: home, libSearch: search })
  const pages = await Promise.all([api.tracks(), api.albums(), api.playlists(), api.allTracks()])
  assert.equal(home.mock.callCount(), 1)
  assert.equal(pages[0].list[0].guid, 'pl:qq:t:home')
  assert.deepEqual(pages[3], pages[0].list)
  const result = await Promise.all([api.searchTracks('one'), api.searchAlbums('one'), api.searchPlaylists('one')])
  assert.deepEqual(result.map(r => r.list[0].guid), ['pl:qq:t:one', 'pl:qq:a:A', 'pl:qq:p:top:26'])
  await api.searchTracks('one')
  await api.searchTracks('two')
  setSource('netease')
  assert.equal((await api.searchTracks('one')).list[0].guid, 'pl:netease:t:one')
  assert.deepEqual(search.mock.calls.map(c => c.arguments), [['qq', 'one'], ['qq', 'two'], ['netease', 'one']])
  assert.equal(nasCalls.length, 0)
})

test('同一请求失败后所有等待者都收到错误，下一次立即重试', async t => {
  setSource('apple')
  const search = t.mock.fn(async id => ok({ tracks: [track(id, 'success')] }))
  search.mock.mockImplementationOnce(async () => ({ ok: false, msg: 'offline' }))
  window.fn.platforms.libSearch = search
  await Promise.all([
    assert.rejects(api.searchTracks('abc'), /offline/),
    assert.rejects(api.searchAlbums('abc'), /offline/)
  ])
  assert.equal(search.mock.callCount(), 1)
  assert.equal((await api.searchTracks('abc')).list[0].title, 'success')
  assert.equal(search.mock.callCount(), 2)
})

test('清空缓存后重取首页、搜索和最近加入，旧请求失败不驱逐新的成功结果', async t => {
  setSource('kugou')
  const old = Promise.withResolvers()
  const search = t.mock.fn(async id => ok({ tracks: [track(id, 'new')] }))
  search.mock.mockImplementationOnce(() => old.promise)
  let revision = 0
  const home = t.mock.fn(async id => ok({ songs: [track(id, String(++revision))] }))
  Object.assign(window.fn.platforms, { libHome: home, libSearch: search })
  assert.equal((await api.recentAdded(7))[0].title, '1')
  const first = assert.rejects(api.searchTracks('abc'), /closed/)
  resetLibraryCache()
  assert.equal((await api.recentAdded(7))[0].title, '2')
  assert.equal((await api.searchTracks('abc')).list[0].title, 'new')
  old.reject(new Error('closed'))
  await first
  await api.searchTracks('abc')
  assert.equal(search.mock.callCount(), 2)
  assert.equal(home.mock.callCount(), 2)
})

test('非飞牛音源不读取飞牛专属数据，也不能写入歌单、收藏和播放记录', async () => {
  window.fn.platforms.libHome = async id => { assert.equal(id, 'qishui'); return ok({ songs: [] }) }
  for (const id of LIBRARY_PLATFORMS) {
    setSource(id)
    assert.equal(canEditNas(), false)
    assert.equal(canEditNas('nas-song'), false)
    window.fn.platforms.favorites = async (source,offset) => { assert.equal(source,id); assert.equal(offset,0); return ok({ tracks:[] }) }
    for (const read of [api.favorites, api.artists, api.history]) assert.deepEqual((await read()).list, [])
    await assert.rejects(api.favoriteAdd('nas-song'), /飞牛曲库/)
    await assert.rejects(api.favoriteRemove('nas-song'), /飞牛曲库/)
    await assert.rejects(api.playlistCreate('demo'), /飞牛曲库/)
    await assert.rejects(api.playlistDelete('nas-list'), /飞牛曲库/)
    await assert.rejects(api.playlistAddTracks('nas-list', ['nas-song']), /飞牛曲库/)
    await api.reportPlay('nas-song')
  }
  assert.equal(nasCalls.length, 0)
})

test('切回飞牛时仍拒绝跨源队列写入，合法的飞牛请求可以通过', async () => {
  setSource('fnos')
  assert.equal(canEditNas(''), false)
  for (const guid of ['pl:qq:t:1', 'pl:emby:t:2', 'local:3']) {
    assert.equal(canEditNas('nas-song', guid), false)
    await assert.rejects(api.favoriteAdd(guid), /飞牛曲库/)
    await assert.rejects(api.playlistAddTracks('nas-list', ['nas-song', guid]), /飞牛曲库/)
    await api.reportPlay(guid)
  }
  await assert.rejects(api.playlistDelete('pl:qq:p:top:26'), /飞牛曲库/)
  assert.equal(nasCalls.length, 0)
  assert.equal(canEditNas('nas-song'), true)
  await api.favoriteAdd('nas-song')
  await api.favoriteRemove('nas-song')
  await api.playlistCreate('local: 歌单名不是曲目 ID')
  await api.playlistAddTracks('nas-list', ['nas-song'])
  await api.playlistDelete('nas-list')
  await api.reportPlay('nas-song')
  assert.ok(nasCalls.every(c => c.method === 'POST'))
  assert.deepEqual(nasCalls.map(c => c.path), [
    '/favorite-track/create', '/favorite-track/delete', '/playlist/create',
    '/playlist/add-track', '/playlist/delete', '/event/report'
  ])
})

test('旧队列专辑与歌单根据 GUID 读取原音源，保留含冒号的原始 ID', async t => {
  setSource('fnos')
  const read = t.mock.fn(async (id, raw) => ok({ tracks: [track(id, raw)] }))
  Object.assign(window.fn.platforms, { libAlbumTracks: read, libPlaylistTracks: read })
  await api.albumTracks('pl:apple:a:123')
  await api.playlistTracks('pl:qq:p:top:26')
  assert.deepEqual(read.mock.calls.map(c => c.arguments), [['apple', '123', 'cn'], ['qq', 'top:26']])
  assert.equal(nasCalls.length, 0)
})

test('Apple 仅有专辑时阻止切源，成功检查后复用榜单，按地区隔离同词搜索与首页', async t => {
  setSource('qq')
  const home = t.mock.fn(async (id, region) => ok({ songs: [track(id, region)] }))
  home.mock.mockImplementationOnce(async () => ok({ songs: [], albums: [{ platform:'apple',id:'10',name:'A',artist:'B' }] }))
  const search = t.mock.fn(async (id, kw, region) => ok({ tracks: [track(id, region + kw)] }))
  Object.assign(window.fn.platforms, { libHome: home, libSearch: search })
  await assert.rejects(prepareLibrary('apple'), /歌曲榜/)
  assert.equal(getSource(), 'qq')
  const seed = await prepareLibrary('apple')
  setSource('apple')
  primeLibrary(seed)
  assert.equal((await api.allTracks())[0].title, 'cn')
  assert.equal((await api.searchTracks('one')).list[0].title, 'cnone')
  saved.set('anc.apple.region','tw')
  assert.equal((await api.allTracks())[0].title, 'tw')
  assert.equal((await api.searchTracks('one')).list[0].title, 'twone')
  assert.equal(home.mock.callCount(), 3)
  assert.equal(search.mock.callCount(), 2)
})

test('个人曲库的全部列表独立于首页，切换音源丢弃旧目录', async () => {
  for(const id of SELF_HOSTED){
    setSource(id)
    window.fn.platforms.libHome = async () => ok({songs:[track(id,'preview')]})
    window.fn.platforms.serverCatalog = async (platform,kind) => {
      assert.equal(platform,id)
      return ok(Array.from({length:320},(_,i)=>({...track(id,kind+i),name:kind+i})))
    }
    assert.equal((await api.tracks(1,20)).list.length,1)
    assert.equal((await api.allTracks())[319].title,'songs319')
    assert.equal((await api.allAlbums())[319].name,'albums319')
    assert.equal((await api.allPlaylists())[319].name,'playlists319')
    const pending=api.allTracks()
    setSource('fnos')
    assert.deepEqual(await pending,[])
  }
})
