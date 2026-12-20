import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { fetchRankedLyrics } from '../src/main/lyrics/ranked.ts'

const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.endsWith('.ts') && id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
    return next(id, ctx)
  }
})
const { searchOnlineLyric } = await import('../src/main/lyrics/online.ts')
hooks.deregister()

test('慢候选超时时保留已取得的歌词，迟到结果不会再改写', async () => {
  const late = Promise.withResolvers()
  const result = await fetchRankedLyrics(Promise.resolve([
    () => late.promise, async () => '已返回', async () => null
  ]), 12)
  assert.deepEqual(result, { candidates: ['已返回'], incomplete: true })
  late.resolve('迟到')
  await late.promise
  assert.deepEqual(result.candidates, ['已返回'])
})

test('一个请求失败时保留原始排名，搜索过期后不再拉正文', async () => {
  const first = Promise.withResolvers()
  const job = fetchRankedLyrics(Promise.resolve([
    () => first.promise, async () => '第三', async () => { throw new Error('offline') }
  ]), 1000)
  await Promise.resolve()
  first.resolve('第一')
  assert.deepEqual(await job, { candidates: ['第一', '第三'], incomplete: true })
  const late = Promise.withResolvers()
  let count = 0
  const timeout = await fetchRankedLyrics(late.promise, 12)
  assert.deepEqual(timeout, { candidates: [], incomplete: true })
  late.resolve([async () => ++count])
  await late.promise
  assert.equal(count, 0)
})

test('正常查无结果和网络中断可区分', async () => {
  assert.deepEqual(await fetchRankedLyrics(Promise.resolve([async () => null]), 1000),
    { candidates: [], incomplete: false })
  assert.deepEqual(await fetchRankedLyrics(Promise.reject(new Error('offline')), 1000),
    { candidates: [], incomplete: true })
})

const query = { title: '试验曲', artist: '演唱甲', durationSec: 180 }
const song = (id, name, artist) => ({ id, name, duration: 180000, artists: [{ name: artist }] })
function netease(t, songs, lineSong) {
  const calls = []
  t.mock.method(globalThis, 'fetch', async url => {
    const req = new URL(url)
    calls.push(req.hostname)
    if (req.hostname.includes('kugou')) return Response.json({ candidates: [] })
    if (req.hostname.includes('qq.com')) return Response.json({ code: 0, data: { song: { list: [] } } })
    if (req.pathname.endsWith('/lyric')) {
      const id = Number(req.searchParams.get('id'))
      if (id === 404) return new Response('', { status: 503 })
      const lrc = '[00:01.00]今天\n[00:04.00]明天\n[02:50.00]后天'
      const krc = '[1000,1000]<0,500,0>今<500,500,0>天\n[4000,1000]<0,500,0>明<500,500,0>天\n[170000,1000]<0,500,0>后<500,500,0>天'
      return Response.json(id === lineSong ? { lrc: { lyric: lrc } } : { klyric: { lyric: krc } })
    }
    return Response.json({ result: { songs } })
  })
  return calls
}

test('同名翻唱的逐字歌词不覆盖原唱，补逐字不查只支持整句的平台', async t => {
  const calls = netease(t, [song(1, query.title, '演唱乙'), song(2, query.title, query.artist)], 2)
  const { hit } = await searchOnlineLyric(query)
  assert.equal(hit?.artist, query.artist)
  assert.equal(hit?.wordLevel, false)
  calls.length = 0
  const result = await searchOnlineLyric({ ...query, wordOnly: true })
  assert.equal(result.hit, null)
  assert.equal(calls.some(host => host.includes('qq.com')), false)
})

test('同歌手同时长也不能套用另一首歌的逐字歌词', async t => {
  netease(t, [song(3, '完全不同', query.artist)])
  assert.equal((await searchOnlineLyric(query)).hit, null)
})

test('繁简检索中一个候选正文报错仍保留有效结果', async t => {
  netease(t, [song(404, query.title, query.artist), song(2, query.title, query.artist)], 2)
  const result = await searchOnlineLyric({ ...query, title: '試驗曲' })
  assert.equal(result.hit?.title, query.title)
  assert.equal(result.incomplete, true)
})
