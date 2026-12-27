import test from 'node:test'
import assert from 'node:assert/strict'
import { appleAlbumMeta, appleAlbumTracks, appleHome, appleSearch, appleStream } from '../src/main/platforms/api/apple.ts'
import { appleProbe, spotifyProbe } from '../src/main/platforms/globalProfiles.ts'

test('Apple 榜单与用户选择的官方播放地区一致，只接受支持的地区', async t => {
  const regions=[]
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url)
    assert.equal(path.hostname, 'rss.marketingtools.apple.com')
    regions.push(path.pathname.split('/')[3])
    return Response.json({feed:{results:[{id:12,name:'榜单'}]}})
  })
  await appleHome()
  await appleHome('tw')
  await appleHome('../invalid')
  assert.deepEqual(regions,['cn','cn','tw','tw','cn','cn'])
})

test('Apple 搜索正确编码，过滤重复和视频，复用官方试听地址', async t => {
  const song = { trackId: 16, trackName: 'A', kind: 'song', trackTimeMillis: 186251,
    previewUrl: 'https://audio-ssl.itunes.apple.com/a.plus.aac.p.m4a?token=example' }
  const mock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.credentials, 'omit')
    const query = new URL(url).searchParams
    assert.equal(query.get('term'), '夜 & day')
    const rows = query.get('entity') === 'song' ? [song, song, { ...song, trackId: 20, kind: 'music-video' }] : []
    return Response.json({ results: rows })
  })
  const result = await appleSearch(' 夜 & day ')
  assert.deepEqual(result.tracks.map(t => t.id), ['16'])
  const stream = await appleStream('16')
  assert.equal(stream.url, song.previewUrl)
  assert.equal(result.tracks[0].url, undefined)
  for (const item of [result.tracks[0], stream]) {
    assert.equal(item.preview, true)
    assert.equal(item.fullDurationMs, 186251)
    assert.equal(item.duration, 30000)
    assert.equal(item.format, 'm4a')
    assert.equal(item.codec, 'AAC')
    for (const name of ['previewStartMs', 'bitrate', 'bitDepth', 'sampleRate']) assert.equal(item[name], undefined)
  }
  assert.equal(mock.mock.callCount(), 2)
})

test('Apple 榜单保留非正方形封面比例，补全试听信息时不以容器推断编码', async t => {
  const cdn = 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/cover.jpg/'
  const sizes = ['100x100bb.jpg', '100x134bb.jpg', '100x91bb.jpg', '60x60.png', '1600x1600bb.jpg']
  const audio = 'https://audio-ssl.itunes.apple.com/file.m4a?next=.aac.p.m4a'
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('lookup')) return Response.json({ results: [
      { trackId: 81, kind: 'song', trackTimeMillis: 192070, previewUrl: audio }
    ] })
    return Response.json({ feed: { results: sizes.map((size, i) => ({
      id: String(81 + i), name: '曲目', artworkUrl100: cdn + size + '?v=1'
    })) } })
  })
  const home = await appleHome()
  for (const rows of [home.songs, home.albums]) {
    assert.deepEqual(rows.map(x => x.cover), ['1200x1200bb.jpg', '1200x1200bb.jpg', '1200x1200bb.jpg',
      '1200x1200bb.png', '1600x1600bb.jpg'].map(s => cdn + s + '?v=1'))
  }
  assert.equal(home.songs[0].preview, true)
  assert.equal(home.songs[0].format, undefined)
  const stream = await appleStream('81')
  assert.equal(stream.url, audio)
  assert.equal(stream.fullDurationMs, 192070)
  assert.equal(stream.preview, true)
  assert.equal(stream.format, 'm4a')
  assert.equal(stream.codec, undefined)
})

test('Apple 不把未知类型的试听链接当作 M4A，不改写其他图片服务器的路径', async t => {
  const cover = 'https://example.invalid/cover/100x100bb.jpg'
  t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [
    { trackId: 251, trackName: '片段', collectionId: 250, artworkUrl60: cover, trackTimeMillis: 12000,
      previewUrl: 'https://audio-ssl.itunes.apple.com/preview?id=123' }
  ] }))
  const [track] = (await appleAlbumTracks('250')).tracks
  assert.equal(track.cover, cover)
  assert.equal(track.duration, 12000)
  const stream = await appleStream('251')
  assert.equal(stream.format, undefined)
  assert.equal(stream.codec, undefined)
})

test('Apple 区分网络失败和没有匹配项，部分失败保留另一组结果', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.includes('albums.json')) return Response.json({ feed: { results: [{ id: '78', name: '测试专辑' }] } })
    if (url.includes('term=empty')) return Response.json({ results: [] })
    return Response.json({}, { status: 429 })
  })
  assert.equal((await appleHome()).albums.length, 1)
  assert.equal((await appleSearch('empty')).tracks.length, 0)
  await assert.rejects(appleSearch('blocked'), /频繁/)
})

test('Apple 不混入其他专辑和歌曲的试听地址', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [
    { collectionId: 50, collectionName: 'Album', wrapperType: 'collection' },
    { trackId: 20, trackName: 'One', collectionId: 50 },
    { trackId: 21, trackName: 'Other', collectionId: 51, previewUrl: 'https://example.invalid/fake' }
  ] }))
  assert.deepEqual((await appleAlbumTracks('50')).tracks.map(t => t.id), ['20'])
  await assert.rejects(appleStream('20'), /试听片段/)
  await assert.rejects(appleStream('x'), /编号无效/)
})

test('Apple Music 网页未登录和登录状态区分', async () => {
  const html = text => ({ fetch: async () => new Response(text) })
  assert.equal(await appleProbe(html('{"appleId":null}')), null)
  assert.equal((await appleProbe(html('{"appleId":"Sample"}'))).account, 'Sample')
})

test('Spotify 账号和会员状态保留在官方会话，Anc 不提取网页令牌', async () => {
  let reads = 0
  const session = {fetch:async () => { reads++; throw Error('unexpected request') }}
  assert.equal(await spotifyProbe(session), null)
  assert.equal(reads,0)
})

test('Apple 同地区歌曲榜为空时重试小榜，专辑榜无需重取', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname
    calls.push(path)
    return Response.json({feed:{results: path.endsWith('/50/songs.json') ? [] : [{ id: '912', name: '榜单' }]}})
  })
  const data = await appleHome('cn')
  assert.equal(data.songs.length, 1)
  assert.equal(data.albums.length, 1)
  assert.equal(calls.length, 3)
  assert.ok(calls.every(path => path.includes('/cn/')))
  assert.ok(calls.includes('/api/v2/cn/music/most-played/20/songs.json'))
})

test('Apple 中国大陆搜索仅对空分类补充台湾目录，限流时保留其他结果并明确提示', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    const query = new URL(url).searchParams
    const region = query.get('country')
    const kind = query.get('entity')
    calls.push(region + '/' + kind)
    if (kind === 'album') return Response.json({results:[{collectionId:5, collectionName:'专辑'}]})
    if (query.get('term') === 'busy') return Response.json({}, {status:429})
    return Response.json({results: region === 'cn' ? [] : [{trackId:6,trackName:'曲目'}]})
  })
  const result = await appleSearch('曲目', 'cn')
  assert.deepEqual(calls, ['cn/song','cn/album','tw/song'])
  assert.equal(result.tracks[0].id, '6')
  assert.match(result.catalogNote, /台湾/)
  const limited = await appleSearch('busy', 'cn')
  assert.match(limited.trackError, /频繁/)
  assert.equal(limited.albums.length, 1)
  assert.equal(calls.length, 5)
})

test('Apple 专辑头与曲目共享请求，补齐同地区同专辑的公开曲目，忽略非歌曲与异站链接', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url)
    assert.equal(init.credentials, 'omit')
    if (url.includes('/lookup')) {
      assert.equal(new URL(url).searchParams.get('country'), 'cn')
      return Response.json({results:[{wrapperType:'collection',collectionId:97,collectionName:'专辑',trackCount:1}]})
    }
    assert.equal(url, 'https://music.apple.com/cn/album/97')
    const one = { '@type':'MusicRecording', name:'歌曲', url:'https://music.apple.com/cn/song/title/98', duration:'PT3M12S' }
    const info = { '@type':'MusicAlbum', url:'https://music.apple.com/cn/album/name/97', name:'专辑',
      byArtist:[{name:'歌手'}], tracks:[one,one,{...one,url:'https://example.com/cn/song/title/99'},{...one,'@type':'VideoObject'}] }
    return new Response('<script type="application/ld+json">'+JSON.stringify(info)+'</script>')
  })
  const [meta, list] = await Promise.all([appleAlbumMeta('97','cn'),appleAlbumTracks('97','cn')])
  assert.equal(calls.length, 2)
  assert.equal(meta.count, 1)
  assert.deepEqual(list.tracks.map(t => [t.id,t.albumId,t.fullDurationMs]), [['98','97',192000]])
  assert.equal(list.tracks[0].url, undefined)
})

test('Apple 切换音源只读歌曲榜，专辑榜慢也不会卡住歌曲', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(new URL(url).pathname.split('/').at(-1))
    return Response.json({feed:{results:[{ id: '912', name: '榜单' }]}})
  })
  const songs = await appleHome('cn','songs')
  assert.equal(songs.songs.length, 1)
  assert.deepEqual(calls, ['songs.json'])
  const albums = await appleHome('cn','albums')
  assert.equal(albums.albums.length, 1)
  assert.deepEqual(calls, ['songs.json','albums.json'])
})
