import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Allow Node's TS loader to resolve the same relative extensionless imports as Vite.
const hooks = registerHooks({
  resolve(specifier, ctx, next) {
    if (ctx.parentURL?.endsWith('.ts') && specifier.startsWith('.') && !/\.\w+$/.test(specifier)) specifier += '.ts'
    return next(specifier, ctx)
  }
})
const api = await import('../src/main/platforms/api/library.ts')
const net = await import('../src/main/platforms/api/netease.ts')
const kg = await import('../src/main/platforms/api/kugou.ts')
const qq = await import('../src/main/platforms/api/qq.ts')
const { initApi, lyric } = await import('../src/main/platforms/api/index.ts')
hooks.deregister()
initApi({ get: () => '', set() {} })

function mock(t, handler) {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = await handler(new URL(url), init)
    return body instanceof Response ? body : Response.json(body)
  })
}

test('网易云等待、已扫、过期、授权成功及刷新后的旧轮询', async t => {
  const responses = [
    { unikey: 'first' }, { code: 801 }, { code: 802 }, { code: 800 },
    { data: { unikey: 'second' } }, { code: 803, cookie: 'MUSIC_U=example' },
    { unikey: 'third' }, { code: 803 }
  ]
  mock(t, () => responses.shift())
  const first = await net.qrStart()
  for (const state of ['waiting', 'scanned', 'expired']) {
    assert.equal((await net.qrPoll(first.key)).state, state)
  }
  const second = await net.qrStart()
  assert.equal((await net.qrPoll(first.key)).state, 'expired')
  assert.equal((await net.qrPoll(second.key)).state, 'ok')
  const third = await net.qrStart()
  assert.equal((await net.qrPoll(third.key)).state, 'fail')
})

test('酷狗刷新二维码后拒收旧请求，缺失用户 ID 时不登录', async t => {
  let resolveOld
  const pending = new Promise(resolve => { resolveOld = resolve })
  const data = [{ qrcode: 'a', qrcode_img: 'abcd' }, pending, { qrcode: 'b' }, { status: 4, token: 'example' }]
  mock(t, async () => ({ data: await data.shift() }))
  const a = await kg.qrStart()
  assert.match(a.img, /^data:image\/png;base64,/)
  const old = kg.qrPoll(a.key)
  const b = await kg.qrStart()
  resolveOld({ status: 4, userid: 1, token: 'example' })
  assert.equal((await old).state, 'expired')
  assert.equal((await kg.qrPoll(b.key)).state, 'fail')
})

test('网易云部分接口失败仍显示歌曲，歌单按原始曲序合并歌曲详情', async t => {
  mock(t, url => {
    if (url.pathname.endsWith('/newsong')) return { result: [{ song: { id: 4, name: 'A' } }] }
    if (url.pathname.endsWith('/playlist/detail')) return {
      playlist: { name: 'P', trackIds: [{ id: 1 }, { id: 2 }, { id: 3 }], tracks: [{ id: 2, name: 'B' }] }
    }
    if (url.pathname.endsWith('/song/detail')) {
      assert.equal(url.searchParams.get('ids'), '[1,3]')
      return { songs: [{ id: 3, name: 'C' }, { id: 1, name: 'A' }] }
    }
    throw new Error('offline')
  })
  assert.equal((await api.home('netease')).songs[0].title, 'A')
  assert.deepEqual((await api.playlistTracks('netease', '42')).tracks.map(t => t.title), ['A', 'B', 'C'])
})

test('网易云歌词候选优先匹配歌手与曲名', async t => {
  mock(t, () => ({ result: { songs: [
    { id: 1, name: 'Test', artists: [{ name: 'X' }] },
    { id: 2, name: 'Test', artists: [{ name: 'Jane' }] }
  ] } }))
  assert.equal((await net.searchSong('Jane - Test', '')).id, 2)
})

test('QQ 搜索主接口异常后保留备用接口的专辑和时长', async t => {
  mock(t, url => {
    if (url.hostname === 'c.y.qq.com') throw new Error('offline')
    const list = [{ mid: 'A', name: 'Test', album: { mid: 'B', name: 'Example' }, interval: 120 }]
    return { req_1: { data: { body: { song: { list } } } } }
  })
  const r = await api.search('qq', 'Test')
  assert.equal(r.albums[0].id, 'B')
  assert.equal(r.tracks[0].duration, 120000)
})

test('QQ 歌词兼容带 BOM、转义文本和 Base64 翻译', async t => {
  mock(t, () => ({ lyric: '\ufeff &#91;00:01&#93;L&#39;été', trans: Buffer.from('[00:01]夏天').toString('base64') }))
  const r = await qq.lyricDoc('test')
  assert.equal(r.lrc, "[00:01]L'été")
  assert.equal(r.translation, '[00:01]夏天')
})

test('波点专辑不可用时保留歌曲，第一条试听请求超时时继续尝试', async t => {
  mock(t, url => {
    if (url.searchParams.get('ft') === 'music') return { abslist: [{ rid: 123, name: 'Hello' }] }
    if (url.searchParams.get('type') === 'convert_url3') return new Response('https://example.org/sample.mp3')
    throw new Error('offline')
  })
  const r = await api.search('bodian', 'Hello')
  assert.equal(r.tracks[0].id, '123')
  assert.equal((await api.stream('bodian', '123')).url, 'https://example.org/sample.mp3')
})

test('平台全线失败时不伪装成空搜索', async t => {
  mock(t, () => new Response('offline', { status: 503 }))
  for (const id of ['netease', 'bodian', 'kugou', 'qq']) {
    await assert.rejects(api.search(id, 'Hello'), /搜索暂不可用/)
  }
})

test('网易云曲库上限与真实试听流分开，会员标识不当成音质', async t => {
  mock(t, url => {
    if (url.searchParams.get('type') !== '1') return { result: {} }
    return { result: { songs: [
      { id: 1, fee: 1, name: 'A' },
      { id: 2, name: 'B', hrMusic: { extension: 'flac', bitrate: 2855000, sr: 96000 } },
      { id: 3, name: 'C', hr: { size: 0, br: 3000000 }, h: { br: 320000, sr: 44100 } }
    ] } }
  })
  const [a, b, c] = (await api.search('netease', 'abc')).tracks
  assert.equal(a.format, undefined)
  assert.equal(a.quality, undefined)
  assert.equal(b.catalogOnly, true)
  assert.equal(b.format, 'flac')
  assert.equal(b.sampleRate, 96000)
  assert.equal(c.bitrate, 320000)
  assert.equal(c.format, undefined)
  const session = async () => Response.json({ data: [{
    url: 'http://example.org/audio', type: 'mp3', br: 192000, sr: 48000, freeTrialInfo: { start: 0, end: 30 }
  }] })
  const stream = await api.stream('netease', '2', '', session)
  assert.equal(stream.url, 'https://example.org/audio')
  assert.equal(stream.preview, true)
  assert.equal(stream.format, 'mp3')
  assert.equal(stream.bitrate, 192000)
  assert.equal(stream.sampleRate, 48000)
  assert.equal(stream.catalogOnly, undefined)
})

test('酷狗不同字段大小写和码率单位统一，不用其他可选版本覆盖当前文件', async t => {
  mock(t, () => ({ data: { info: [
    { filename: 'Artist - Track', hash: 'abc', extname: 'mp3', bitrate: 128, sqfilesize: 16000000 }
  ] } }))
  const [song] = (await api.search('kugou', 'abc')).tracks
  assert.equal(song.format, 'mp3')
  assert.equal(song.bitrate, 128000)
  assert.equal(song.catalogOnly, true)
  const session = async () => Response.json({
    url: 'https://example.org/play', extName: 'FLAC', bitRate: 1400000, sampleRate: 44.1, bitDepth: 16
  })
  const stream = await api.stream('kugou', song.id, '', session)
  assert.equal(stream.format, 'flac')
  assert.equal(stream.bitrate, 1400000)
  assert.equal(stream.bitDepth, 16)
  assert.equal(stream.sampleRate, 44100)
})

test('QQ 仅将可选文件标为曲库上限，流地址不预设 128 kbps 或 M4A', async t => {
  mock(t, () => ({ data: { song: { list: [
    { songmid: 'A', songname: 'A', sizeflac: 1234, size128: 900 },
    { mid: 'B', name: 'B', file: { size_flac: 0, size_320mp3: 1000 } }
  ] } } }))
  const [a, b] = (await api.search('qq', 'abc')).tracks
  assert.equal(a.catalogOnly, true)
  assert.equal(a.format, 'flac')
  assert.equal(b.format, 'mp3')
  assert.equal(b.bitrate, 320000)
  const session = info => async () => Response.json({ req_0: { data: {
    sip: ['http://example.org/'], midurlinfo: [info]
  } } })
  const stream = await api.stream('qq', 'A', '', session({ purl: 'audio.ogg?id=1', codec: 'opus' }))
  assert.equal(stream.url, 'https://example.org/audio.ogg?id=1')
  assert.equal(stream.format, 'ogg')
  assert.equal(stream.codec, 'opus')
  assert.equal(stream.bitrate, undefined)
  const unknown = await api.stream('qq', 'B', '', session({ purl: 'audio?name=example.flac' }))
  assert.ok(!unknown.format)
  assert.equal(unknown.bitrate, undefined)
})

test('波点标明试听，忽略曲库可选 FLAC 和请求参数中的码率', async t => {
  mock(t, url => url.searchParams.has('ft')
    ? { abslist: [{ rid: 1, name: 'Track', FORMATS: 'FLAC|MP3' }] }
    : new Response('https://example.org/clip.mp3'))
  const [song] = (await api.search('bodian', 'Track')).tracks
  assert.equal(song.preview, true)
  assert.equal(song.format, undefined)
  const stream = await api.stream('bodian', song.id)
  assert.equal(stream.preview, true)
  assert.equal(stream.format, 'mp3')
  assert.equal(stream.bitrate, undefined)
})

test('网易云和 QQ 音乐按 ID 直接取词，保留译文与毫秒时间', async t => {
  const requests = []
  mock(t, url => {
    requests.push(url)
    if (url.hostname === 'music.163.com') return {
      lrc: { lyric: '[00:01.25]First' }, tlyric: { lyric: '[00:01.250]第一句' }
    }
    return { lyric: '[01:01.012]Second' }
  })
  const a = await lyric('netease', '相同歌名', '1234')
  const b = await lyric('qq', '相同歌名', 'abc012')
  assert.equal(requests.length, 2)
  assert.equal(requests[0].searchParams.get('id'), '1234')
  assert.equal(requests[1].searchParams.get('songmid'), 'abc012')
  assert.equal(a.lines[0].time, 1250)
  assert.equal(a.lines[0].translation, '第一句')
  assert.equal(b.lines[0].time, 61012)
})

test('酷狗按原曲哈希取词，跳过其他版本并将 KRC 相对偏移叠加到绝对毫秒', async t => {
  const hash = 'ab'.repeat(16)
  const requests = []
  mock(t, url => {
    requests.push(url)
    if (url.pathname.endsWith('/search')) return { candidates: [
      { hash: 'cd'.repeat(16), song: 'Other', id: '1', accesskey: 'example' },
      { hash: hash.toUpperCase(), song: 'Song', id: '2', accesskey: 'example' }
    ] }
    const words = '[12000,1000]<125,200,0>相<450,300,0>遇'
    return { contenttype: 1, content: Buffer.from(words).toString('base64') }
  })
  const result = await lyric('kugou', '相同歌名', hash)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].searchParams.get('hash'), hash)
  assert.equal(requests[0].searchParams.get('keyword'), '')
  assert.equal(requests[1].searchParams.get('id'), '2')
  assert.equal(result.wordLevel, true)
  assert.equal(result.lines[0].time, 12000)
  assert.deepEqual(result.lines[0].words, [
    { text: '相', time: 12125, duration: 200 },
    { text: '遇', time: 12450, duration: 300 }
  ])
})

test('原曲无有效歌词时上报失败，无 ID 的设置页仍然可以按关键词搜索', async t => {
  mock(t, url => {
    if (url.pathname.includes('search')) return { result: { songs: [{ id: 99, name: 'Example' }] } }
    if (url.searchParams.get('id') === '99') return { lrc: { lyric: '[00:02]Example' } }
    return { lrc: { lyric: '[00:00]纯音乐，请欣赏' }, lyric: '[ti:元信息]' }
  })
  await assert.rejects(lyric('netease', 'Example', '1'), /同步歌词/)
  await assert.rejects(lyric('qq', 'Example', 'A'), /同步歌词/)
  await assert.rejects(lyric('kugou', 'Example', 'bad-hash'), /哈希/)
  assert.equal((await lyric('netease', 'Example')).lines[0].time, 2000)
})
