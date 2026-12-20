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

for (const id of ['navidrome', 'subsonic']) {
  test(id + ' 登录、列表、搜索回退与特殊字符播放地址', async t => {
    const song = { id: 'a /&?', duration: 23.2, title: '夜', suffix: 'FLAC', bitRate: 941, samplingRate: 44100, bitDepth: 16 }
    if (id === 'subsonic') song.transcodedSuffix = 'opus'
    await setup(t, id, (path, q) => {
      if (q.get('u') !== 'demo' || !q.get('t') || !q.get('s') || q.has('p')) return { http: 401 }
      if (path === '/rest/stream.view' && q.get('id') === song.id) return payload
      const key = id === 'navidrome' ? 'search3' : 'search2'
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
    assert.deepEqual(quality(await checkStream(id, song.id)), id === 'subsonic'
      ? ['opus', undefined, undefined, undefined, undefined] : quality(home.songs[0]))
  })
}

test('群晖登录表单、过期续签、嵌套标签、歌单和播放', async t => {
  const id = 'audiostation'
  let count = 0
  let sid
  const song = { id: 'music/1', additional: { song_tag: { artist: '甲', title: '旧时光', album: '歌' },
    song_audio: { duration: '42', bitrate: 975000, container: 'flac', codec: 'flac', frequency: 44100 } } }
  await setup(t, id, (path, q, headers, body) => {
    if (path === '/webapi/entry.cgi' && !q.has('passwd') && new URLSearchParams(body).get('passwd') === 'local&test+') {
      sid = 'sid-' + ++count
      return { success: true, data: { sid } }
    }
    if (q.get('_sid') !== sid) return { success: false, error: { code: 119 } }
    if (path.endsWith('/stream.cgi') && q.get('id') === song.id) return payload
    if (path.endsWith('/playlist.cgi') && q.get('method') === 'getinfo') {
      return { success: true, data: { playlists: [{ additional: { songs: [song] } }] } }
    }
    return { success: true, data: { songs: [song] } }
  })
  await api.shTest(id)
  sid = 'expired'
  assert.equal((await api.shHome(id)).songs[0].duration, 42000)
  assert.deepEqual(quality((await api.shHome(id)).songs[0]), ['flac', 'flac', 975000, 44100, undefined])
  assert.equal(count, 2)
  assert.equal((await api.shSearch(id, '甲')).tracks[0].artist, '甲')
  assert.equal((await api.shPlaylistTracks(id, 'p')).tracks[0].title, '旧时光')
  sid = 'expired-again'
  assert.deepEqual(quality(await checkStream(id, song.id)), ['flac', 'flac', 975000, 44100, undefined])
  assert.equal((await api.shStream(id, 'different')).format, '')
  assert.equal(count, 3)
})

test('Navidrome 与 Subsonic 歌词优先同步主唱，毫秒偏移、无时间行、纯文本', async t => {
  for (const id of ['navidrome', 'subsonic']) {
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
  }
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

test('Audio Station 获取本机歌词时保留 LRC，纯文本留给在线播放回退', async t => {
  await setup(t, 'audiostation', (path, q) => {
    if (!path.endsWith('/lyrics.cgi') || q.get('method') !== 'getlyrics') return { http: 404 }
    return { success: true, data: { lyrics: q.get('id') === '42' ? '[00:00.01]凌晨' : '没有时间' } }
  }, { token: 'demo' })
  assert.equal(await api.shLyrics('audiostation', '42'), '[00:00.01]凌晨')
  assert.equal(await api.shLyrics('audiostation', 'empty'), '')
})

test('群晖无权访问曲库时不能当作空库', async t => {
  await setup(t, 'audiostation', path => path.endsWith('/entry.cgi')
    ? { success: true, data: { sid: 'mock' } } : { success: false, error: { code: 105 } })
  await assert.rejects(api.shTest('audiostation'), /105/)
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
