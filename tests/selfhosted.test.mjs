// node --experimental-strip-types --test tests/selfhosted.test.mjs
import { registerHooks } from 'node:module'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const hooks = registerHooks({
  resolve(name, context, resolve) {
    return resolve(name.startsWith('.') && !name.endsWith('.ts') ? name + '.ts' : name, context)
  }
})
const api = await import('../src/main/platforms/api/selfhosted.ts')
const servers = await import('../src/main/platforms/api/servers.ts')
hooks.deregister()

async function setup(t, id, handler, extra = {}) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    let body = ''
    for await (const chunk of req) body += chunk
    const result = handler(url.pathname, url.searchParams, req.headers, body)
    if (result instanceof Buffer) {
      res.writeHead(206, { 'Content-Type': 'audio/mpeg' })
      res.end(result)
    } else {
      res.writeHead(result?.http ?? (result ? 200 : 404), { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(result || {}))
    }
  })
  // On machines with a low dynamic TCP range, port 0 may pick a port that fetch forbids.
  const restricted = new Set([1719,1720,1723,2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080])
  for (let attempt=0; ; attempt++) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    if (!restricted.has(server.address().port)) break
    await new Promise(resolve=>server.close(resolve))
    if (attempt>=7) throw Error('No fetch-compatible test port available')
  }
  t.after(() => { server.close(); server.closeAllConnections() })
  const data = new Map()
  servers.initServers(data)
  const root = 'http://127.0.0.1:' + server.address().port
  servers.saveServer(id, { username: 'demo', password: 'local&test+', baseUrl: root, ...extra })
  return root
}

const payload = Buffer.from('ID3mock')
async function checkStream(id, track) {
  const stream = await api.shStream(id, track)
  const { url } = stream
  assert.equal(new URL(url).hostname, '127.0.0.1')
  const response = await fetch(url, { headers: { Range: 'bytes=0-6' } })
  assert.equal(response.status, 206)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), payload)
  return stream
}

function quality(row) {
  return [row.format, row.codec, row.bitrate, row.sampleRate, row.bitDepth]
}

for (const id of ['emby', 'jellyfin']) {
  test(id + ' 登录、过期会话并发刷新、曲库读取和播放', async t => {
    let count = 0
    let token = 'expired'
    const song = {
      Id: '42', Name: '流光', Artists: ['甲'], AlbumId: 'A', RunTimeTicks: 321000000,
      MediaSources: [{ Container: 'm4a', Bitrate: 954000, MediaStreams: [
        { Type: 'Video', Codec: 'mjpeg' }, { Type: 'Audio', Codec: 'alac', BitRate: 952000, SampleRate: 96000, BitDepth: 24 }
      ] }]
    }
    await setup(t, id, (path, q, headers, body) => {
      if (path === '/Users/AuthenticateByName' && JSON.parse(body).Pw === 'local&test+') {
        token = 'live-' + ++count
        return { AccessToken: token, User: { Id: 'u', Name: 'demo' } }
      }
      if (path === '/System/Info/Public') return { ServerName: 'Local' }
      if (path === '/Audio/42/stream' && q.get('api_key') === token && q.get('static') === 'true') return payload
      if (headers['x-emby-token'] !== token) return { http: 401 }
      if (q.get('userId') !== 'u' || !['ChildCount', 'MediaSources,MediaStreams'].includes(q.get('Fields'))) return { http: 400 }
      if (q.has('searchTerm') && q.get('searchTerm') !== '流光 & A') return { Items: [] }
      if (path === '/Items' || path === '/Playlists/1/Items') return { Items: [song] }
    })
    assert.equal((await api.shTest(id)).name, 'demo')
    token = 'rotated'
    const home = await api.shHome(id)
    assert.equal(count, 2)
    assert.equal(home.songs[0].duration, 32100)
    assert.deepEqual(quality(home.songs[0]), ['m4a', 'alac', 952000, 96000, 24])
    assert.equal(new URL(home.songs[0].cover).searchParams.get('api_key'), token)
    assert.equal((await api.shSearch(id, '流光 & A')).tracks[0].artist, '甲')
    assert.equal((await api.shAlbumTracks(id, 'A')).tracks[0].title, '流光')
    assert.equal((await api.shPlaylistTracks(id, '1')).tracks[0].id, '42')
    token = 'rotated-again'
    assert.deepEqual(quality(await checkStream(id, '42')), quality(home.songs[0]))
    assert.equal(count, 3)
  })
}

for (const transcoded of [false, true]) {
  const id = 'navidrome'
  test('Navidrome 登录、列表、搜索与特殊字符播放地址 ' + (transcoded ? '转码和 search2 回退' : '原始格式和 search3'), async t => {
    const song = { id: 'a /&?', duration: 23.2, title: '夜', suffix: 'FLAC', bitRate: 941, samplingRate: 44100, bitDepth: 16 }
    if (transcoded) song.transcodedSuffix = 'opus'
    await setup(t, id, (path, q) => {
      if (q.get('u') !== 'demo' || !q.get('t') || !q.get('s') || q.has('p')) return { http: 401 }
      if (path === '/rest/stream.view' && q.get('id') === song.id) return payload
      const key = transcoded ? 'search2' : 'search3'
      const replies = {
        ping: {}, getAlbumList2: { albumList2: { album: [{ id: 'album' }] } },
        getPlaylists: { playlists: { playlist: [{ id: 'playlist', coverArt: 'art' }] } },
        getRandomSongs: { randomSongs: { song: [song] } },
        getSong: { song }, getAlbum: { album: { song: [song] } },
        getPlaylist: { playlist: { entry: [song] } },
        [key]: { ['searchResult' + key.at(-1)]: { song: q.get('query') === '夜' ? [song] : [] } }
      }
      const reply = replies[path.split('/').at(-1).split('.')[0]]
      return reply ? { 'subsonic-response': { status: 'ok', ...reply } } : { http: 404 }
    })
    assert.equal((await api.shTest(id)).name, 'demo')
    const home = await api.shHome(id)
    assert.equal(home.songs[0].duration, 23200)
    assert.deepEqual(quality(home.songs[0]), ['flac', undefined, 941000, 44100, 16])
    assert.match(home.playlists[0].cover, /getCoverArt/)
    assert.equal((await api.shSearch(id, '夜')).tracks[0].id, song.id)
    assert.equal((await api.shAlbumTracks(id, 'a')).tracks[0].title, song.title)
    assert.equal((await api.shPlaylistTracks(id, 'p')).tracks[0].id, song.id)
    assert.deepEqual(quality(await checkStream(id, song.id)), transcoded
      ? ['opus', undefined, undefined, undefined, undefined] : quality(home.songs[0]))
  })
}

test('Navidrome 歌词优先同步主唱，毫秒偏移、无时间行、纯文本', async t => {
  const id = 'navidrome'
  await setup(t, id, (path, q) => {
    if (path !== '/rest/getLyricsBySongId.view') return { http: 404 }
    const tracks = [{ synced: false, line: [{ value: '无时间' }] }]
    if (q.get('id') === 'a /&?') tracks.push(
      { synced: true, kind: 'translation', line: [{ start: 1100, value: '翻译' }] },
      { synced: true, offset: 100, line: [{ start: 61234, value: '后' }, { value: '缺失' }, { start: 0, value: '先' }] }
    )
    return { 'subsonic-response': { status: 'ok', lyricsList: { structuredLyrics: tracks } } }
  })
  assert.equal(await api.shLyrics(id, 'a /&?'), '[00:00.000]先\n[01:01.134]后')
  assert.equal(await api.shLyrics(id, 'unsynced'), '')
})

test('Jellyfin 与 Emby 原生歌词 ticks、空行和无歌词处理', async t => {
  for (const id of ['emby', 'jellyfin']) {
    await setup(t, id, path => {
      if (path === '/Audio/42/Lyrics') return {
        Metadata: { IsSynced: true, Offset: 1000000 },
        Lyrics: [{ Text: '首句', Start: 12450000 }, { Text: '无时间' }, { Text: ' ', Start: 610000000 }]
      }
      if (path === '/Items/empty/Lyrics') return { Lyrics: '纯文本' }
      return { http: 404 }
    }, { token: 'demo', userId: 'user' })
    assert.equal(await api.shLyrics(id, '42'), '[00:01.145]首句')
    assert.equal(await api.shLyrics(id, 'empty'), '')
    assert.equal((await api.shStream(id, 'empty')).format, '')
  }
})

test('停用的服务器账号保留原记录，不能读取、修改、清空或经其他协议发起请求', async () => {
  assert.deepEqual(servers.SERVER_PLATFORMS, ['navidrome', 'emby', 'jellyfin'])
  const saved = { baseUrl: 'http://localhost:4533', username: 'demo' }
  const data = new Map()
  servers.initServers(data)
  for (const id of ['subsonic', 'audiostation']) {
    const key = 'server:' + id
    data.set(key, JSON.stringify(saved))
    assert.equal(api.isServerPlatform(id), false)
    assert.equal(servers.getServer(id), null)
    assert.equal(servers.saveServer(id, { ...saved, username: 'changed' }), null)
    servers.patchServer(id, { checkedAt: 100 })
    servers.clearServer(id)
    assert.equal(data.get(key), JSON.stringify(saved))
    await assert.rejects(api.shHome(id), /不支持/)
    await assert.rejects(api.shStream(id, '42'), /不支持/)
    await assert.rejects(api.shSetFavorite(id, '42', true), /不支持/)
    assert.equal(await api.shLyrics(id, '42'), '')
  }
})

test('无效地址和过期请求不能覆盖保存的配置', async t => {
  assert.equal(servers.normBase('test:1234/rest/'), 'http://test:1234')
  assert.equal(servers.normBase('https://sample.invalid/jellyfin/web/index.html#!/home'), 'https://sample.invalid/jellyfin')
  await setup(t, 'emby', () => ({}))
  const old = servers.getServer('emby')
  servers.saveServer('emby', { ...old, baseUrl: 'ftp://invalid' })
  assert.equal(servers.getServer('emby').baseUrl, old.baseUrl)
  servers.saveServer('emby', { ...old, username: 'changed' })
  servers.patchServer('emby', { token: 'late' }, old)
  assert.equal(servers.getServer('emby').token, undefined)
})
