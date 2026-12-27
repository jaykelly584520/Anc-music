import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { appleEditorial, applePlaylistTracks } from '../src/main/platforms/api/apple.ts'

const id = 'pl.a12b'
const site = 'https://music.apple.com/cn/'
const art = 'https://is1-ssl.mzstatic.com/art/'
const card = { id, name: '编辑精选', kind: 'playlists', artworkUrl100: art + '100x100SC.DN02.jpg?l=zh-Hans' }
const song = { '@type': 'MusicRecording', url: site + 'song/test/16', name: '曲目', duration: 'PT3M20S' }
const playlist = { '@type': 'MusicPlaylist', name: card.name, url: site + 'playlist/name/' + id, track: [song] }
const page = (json, sections = []) => {
  const state = { data: [{ data: { sections } }] }
  return new Response('<script type="application/ld+json">' + JSON.stringify(json) + '</script>' +
    '<script type="application/json" id="serialized-server-data">' + JSON.stringify(state) + '</script>')
}

test('Apple 官方热门歌单只读所选地区，保留顺序、去重并拒绝无效编号', async t => {
  const paths = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.credentials, 'omit')
    paths.push(url)
    return Response.json({ feed: { results: paths.length === 1 ? [] : [
      card, { ...card, name: '重复' }, { ...card, id: 'pl.2', kind: 'albums' },
      { ...card, id: 'pl.3/?' }, { ...card, id: 'pl.4', artworkUrl100: 'https://example.invalid/image' }
    ] } })
  })
  const cards = await appleEditorial('tw')
  assert.deepEqual(paths, [50, 20].map(n =>
    'https://rss.marketingtools.apple.com/api/v2/tw/music/most-played/' + n + '/playlists.json'))
  assert.deepEqual(cards.map(c => c.id), [id, 'pl.4'])
  assert.equal(cards[0].name, card.name)
  assert.equal(cards[0].cover, art + '600x600SC.DN02.jpg?l=zh-Hans')
  assert.equal(cards[1].cover, '')
})

test('Apple 歌单详情按公开曲目编号合并歌手、专辑与封面，拒绝错误链接、视频和重复单曲', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url)
    assert.equal(init.credentials, 'omit')
    return page({ ...playlist, track: [
      song, { ...song, url: 'https://example.invalid/cn/song/20' }, { ...song, '@type': 'VideoObject', url: site + 'song/21' },
      song, { ...song, url: site + 'song/test/17', byArtist: [{ name: '甲' }, { name: '乙' }] }
    ] }, [
      { id: 'playlist-detail-header-section - ' + id, items: [{ artwork: { dictionary: { url: art + 'cover.jpg' } } }] },
      { id: 'track-list - ' + id, items: [{
        contentDescriptor: { kind: 'song', identifiers: {storeAdamID: '16'}, url: site + 'album/test/15?i=16' },
        duration: 201010, artistName: '歌手', tertiaryLinks: [{ title: '专辑' }],
        artwork: { dictionary: { url: art + '{w}x{h}bb.{f}' } },
        playAction: { url: 'https://example.invalid/private' }
      }] }
    ])
  })
  const result = await applePlaylistTracks(id, 'cn')
  assert.deepEqual(calls, [site + 'playlist/' + id])
  assert.equal(result.cover, art + 'cover.jpg')
  assert.equal(result.name, card.name)
  assert.deepEqual(result.tracks.map(t => [t.id, t.artist, t.album, t.albumId, t.fullDurationMs, t.cover]), [
    ['16', '歌手', '专辑', '15', 201010, art + '1200x1200bb.jpg'],
    ['17', '甲 / 乙', '', undefined, 200000, result.cover]
  ])
  assert.ok(!JSON.stringify(result).includes('example.invalid'))
})

test('Apple 歌单不得把地区重定向或其他歌单当作请求成功，不在限流后追发请求', async t => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    if (calls < 3) return page(playlist)
    return new Response('', {status: 429})
  })
  await assert.rejects(applePlaylistTracks('pl.123/../x', 'cn'), /编号无效/)
  assert.equal(calls, 0)
  await assert.rejects(applePlaylistTracks(id, 'tw'), /地区/)
  await assert.rejects(applePlaylistTracks('pl.diff', 'cn'), /地区/)
  await assert.rejects(appleEditorial('cn'), /频繁/)
  assert.equal(calls, 3)
})
