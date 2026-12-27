// node --experimental-strip-types --test tests/server-catalog.test.mjs
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const hooks = registerHooks({
  resolve(name, context, resolve) {
    return resolve(name.startsWith('.') && !name.endsWith('.ts') ? name + '.ts' : name, context)
  }
})
const { embyCatalog, embyAlbumTracks, embyPlaylistTracks } = await import('../src/main/platforms/api/emby.ts')
const { subsonicCatalog } = await import('../src/main/platforms/api/subsonic.ts')
hooks.deregister()

function fixture(t, id, reply) {
  t.mock.method(globalThis, 'fetch', async input => {
    const { hostname, pathname, searchParams } = new URL(input)
    assert.equal(hostname, 'library.invalid')
    const data = reply(pathname, searchParams)
    if (data instanceof Response) return data
    return Response.json(id === 'navidrome' ? { 'subsonic-response': { status: 'ok', ...data } } : data)
  })
  return { id, baseUrl: 'https://library.invalid', username: 'demo', password: 'test', userId: 'u', token: 'test' }
}

for (const id of ['emby', 'jellyfin']) {
  test(id + ' 依目录类型分页，遵守服务端的单页上限，按原始行数推进', async t => {
    const requests = []
    const cfg = fixture(t, id, (path, query) => {
      assert.equal(path, '/Items')
      assert.equal(query.get('userId'), 'u')
      assert.equal(query.get('Recursive'), 'true')
      assert.equal(query.get('EnableTotalRecordCount'), 'true')
      const offset = Number(query.get('StartIndex'))
      requests.push([query.get('IncludeItemTypes'), offset])
      const Items = [{ Id: 10 }, {}, { Id: 10 }, { Id: 11 }, { Id: 12 }].slice(offset, offset + 2)
      return { Items, TotalRecordCount: 5 }
    })
    for (const [kind, type] of [['songs', 'Audio'], ['albums', 'MusicAlbum'], ['playlists', 'Playlist']]) {
      const entries = await embyCatalog(cfg, id, kind)
      assert.deepEqual(entries.map(item => item.id), ['10', '11', '12'])
      assert.ok(entries.every(item => item.platform === id))
      assert.deepEqual(requests.splice(0), [[type, 0], [type, 2], [type, 4]])
    }
  })

  test(id + ' 专辑和歌单超过 500 首，保留歌单中不同位置的同一首歌', async t => {
    const pages = []
    const metadata = []
    const cfg = fixture(t, id, (path, query) => {
      if (query.has('Ids')) {
        const key = query.get('Ids')
        metadata.push(key)
        return { Items: [{ Id: key, Name: '目录' + key }] }
      }
      const album = path === '/Items'
      if (album) {
        assert.equal(query.get('ParentId'), 'A')
        assert.equal(query.get('SortBy'), 'ParentIndexNumber,IndexNumber,SortName')
      } else assert.equal(path, '/Playlists/P%2F1/Items')
      const offset = Number(query.get('StartIndex'))
      pages.push(offset)
      const count = Math.min(501 - offset, Number(query.get('Limit')))
      const Items = Array.from({ length: count }, (_, i) => ({
        Id: album ? offset + i : i, PlaylistItemId: album ? undefined : 'p' + (offset + i)
      }))
      return { Items }
    })
    const album = await embyAlbumTracks(cfg, id, 'A')
    const playlist = await embyPlaylistTracks(cfg, id, 'P/1')
    assert.deepEqual(metadata, ['A', 'P/1'])
    assert.deepEqual(pages, [0, 500, 0, 500])
    assert.equal(album.name, '目录A')
    assert.equal(playlist.name, '目录P/1')
    assert.equal(album.tracks.length, 501)
    assert.equal(album.tracks.at(-1).id, '500')
    assert.equal(playlist.tracks.length, 501)
    assert.equal(playlist.tracks.at(-1).id, '0')
  })
}

test('Emby 遇到重复页停止，后续分页错误不能伪装成完整结果', async t => {
  let calls = 0
  const cfg = fixture(t, 'emby', () => {
    calls++
    if (calls === 4) return new Response(null, { status: 503 })
    return { Items: [{ Id: 'A' }], TotalRecordCount: 1000 }
  })
  assert.equal((await embyCatalog(cfg, 'emby', 'songs')).length, 1)
  assert.equal(calls, 2)
  await assert.rejects(embyCatalog(cfg, 'emby', 'albums'), /503/)
})

test('Navidrome 歌曲直接分页，专辑按名称分页，歌单一次获取', async t => {
  const calls = []
  const all = Array.from({ length: 501 }, (_, id) => ({ id }))
  const cfg = fixture(t, 'navidrome', (path, query) => {
    calls.push(path)
    if (path === '/rest/getPlaylists.view') return { playlists: { playlist: [...all, all[0]] } }
    if (path === '/rest/getAlbumList2.view') {
      assert.equal(query.get('type'), 'alphabeticalByName')
      const offset = Number(query.get('offset'))
      assert.equal(query.get('size'), '500')
      return { albumList2: { album: all.slice(offset, offset + 300) } }
    }
    assert.equal(path, '/rest/search3.view')
    assert.equal(query.get('query'), '""')
    assert.equal(query.get('artistCount'), '0')
    assert.equal(query.get('albumCount'), '0')
    const offset = Number(query.get('songOffset'))
    assert.equal(query.get('songCount'), '500')
    return { searchResult3: { song: all.slice(offset, offset + 300) } }
  })
  for (const kind of ['songs', 'albums', 'playlists']) {
    const entries = await subsonicCatalog(cfg, cfg.id, kind)
    assert.equal(entries.length, 501)
    assert.equal(entries.at(-1).id, '500')
    assert.equal(calls.splice(0).length, kind === 'playlists' ? 1 : 3)
  }
})

test('Navidrome 旧接口仅回退一次，服务端忽略 offset 时不重复加载', async t => {
  const calls = []
  const cfg = fixture(t, 'navidrome', (path, query) => {
    calls.push([path, query.get('songOffset')])
    if (path === '/rest/search3.view') return new Response(null, { status: 404 })
    return { searchResult2: { song: Array.from({ length: 500 }, (_, id) => ({ id })) } }
  })
  assert.equal((await subsonicCatalog(cfg, cfg.id, 'songs')).length, 500)
  assert.deepEqual(calls, [['/rest/search3.view', '0'], ['/rest/search2.view', '0'], ['/rest/search2.view', '500']])
})
