import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Exercise the production store and HTMLMediaElement event handlers, with no network, real audio or user profile.
const clocks = new Map()
const mediaKeys = {}
const media = []
const storage = new Map()
const events = new EventTarget()
let emitNasSpec
let emitWordLevel
let now = 1000
let timer = 0
const schedule = (fn, ms = 0, interval = 0) => {
  clocks.set(++timer, { fn, at: now + ms, interval })
  return timer
}
function tick(ms) {
  const end = now + ms
  for (;;) {
    let next
    for (const [id, item] of clocks) {
      if (item.at <= end && (!next || item.at < next.at)) next = { id, ...item }
    }
    if (!next) break
    now = next.at
    if (next.interval) clocks.get(next.id).at += next.interval
    else clocks.delete(next.id)
    next.fn()
  }
  now = end
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
class FakeMedia extends EventTarget {
  #src = ''
  constructor() {
    super()
    this.muted = false
    this.volume = 1
    this.plays = 0
    this.load()
    media.push(this)
  }
  get src() { return this.#src }
  set src(value) { this.#src = value; this.load() }
  hasAttribute(k) { return k === 'src' && !!this.src }
  removeAttribute(k) { if (k === 'src') this.src = '' }
  emit(event) { this.dispatchEvent(new Event(event)) }
  load() {
    this.paused = true
    this.readyState = 0
    this.ended = false
    this.error = null
    this.currentTime = 0
    this.duration = NaN
  }
  metadata(duration = 184) {
    this.duration = duration
    this.readyState = 4
    this.emit('durationchange')
    this.emit('loadedmetadata')
  }
  async play() {
    if (!this.src) throw new Error('empty media')
    if (!this.paused) return
    this.plays++
    this.paused = false
    this.ended = false
    this.emit('play')
    if (this.readyState) this.emit('playing')
  }
  pause() {
    if (this.paused) return
    this.paused = true
    this.emit('pause')
  }
  end() {
    this.currentTime = this.duration
    this.ended = true
    this.pause()
    this.emit('ended')
  }
  fail(code) {
    this.error = { code }
    this.pause()
    this.emit('error')
  }
}
const empty = async () => ({ ok: false })
const emptyList = async () => ({ list: [], total: 0 })
globalThis.Audio = FakeMedia
globalThis.MediaMetadata = class { constructor(props) { Object.assign(this, props) } }
globalThis.location = { search: '' }
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key,value) => storage.set(key,value),
  removeItem: key => storage.delete(key)
}
Object.defineProperty(navigator, 'mediaSession', { value: {
  setActionHandler: (key, fn) => { mediaKeys[key] = fn }
} })
globalThis.window = {
  fn: {
    info: async () => ({ proxyPort: 3500 }),
    authAuto: async () => ({ ok: true, data: { config: { volume: 15, playMode: 'bad' } } }),
    patchConfig: empty,
    logout: async () => ({ok:true,data:{config:{}}}),
    forget: async () => ({ok:true,data:{config:{}}}),
    onNasAudioSpec(cb) { emitNasSpec = cb },
    lyrics: { onWordLevel(cb) { emitWordLevel = cb }, online: empty, sibling: empty, wordbank: empty },
    platforms: { onAudioSpec() {}, lyric: empty },
    deskLyric: { onOpen() {}, push() {} }
  },
  addEventListener: events.addEventListener.bind(events),
  setTimeout: schedule, setInterval: (fn, ms) => schedule(fn, ms, ms),
  clearTimeout: id => clocks.delete(id), clearInterval: id => clocks.delete(id)
}
Object.defineProperty(performance, 'now', { value: () => now })
Date.now = () => 1_700_000_000_000 + now
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.endsWith('.ts') && id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
    return next(id, ctx)
  }
})
const { usePlayer, audio, liveAudioPlaying, orderedQueueRows, onAppleTrack } = await import('../src/renderer/src/store.ts')
const { api } = await import('../src/renderer/src/api.ts')
const { platformLibrary } = await import('../src/renderer/src/platformLibrary.ts')
hooks.deregister()
const state = usePlayer.getState
const song = guid => ({ guid, title: guid, duration: 184000 })
const remote = id => ({ ...song('pl:netease:t:' + id), sourcePlatform: 'netease' })
const local = id => ({ ...song('local:' + id), localPath: 'E:/music/' + id + '.wav' })
const resolved = { url: 'https://media.invalid/test.mp3', spec: { format: 'mp3' } }
const reset = () => {
  Object.assign(api, { history: emptyList, tracks: emptyList, lyricRaw: empty, reportPlay: empty })
  platformLibrary.stream = async () => resolved
  usePlayer.setState({ mode: 'order', muted: false, source: 'fnos', crossfadeSec: 0, lyricSourceMode: 'auto' })
}
await state().init()
reset()
afterEach(async () => {
  usePlayer.setState({queue:[],index:-1,playOrder:[]})
  await state().logout()
  await flush()
  clocks.clear()
  storage.clear()
  reset()
})

test('异常偏好不会阻止启动，重复按系统播放和暂停键不会反转', async () => {
  assert.equal(state().volume, 1)
  assert.equal(audio.volume, 1)
  assert.equal(state().mode, 'order')
  state().playQueue([song('a')], NaN)
  assert.equal(state().index, 0)
  audio.metadata()
  mediaKeys.play()
  tick(500)
  assert.equal(audio.paused, false)
  mediaKeys.pause()
  tick(300)
  mediaKeys.pause()
  tick(300)
  assert.equal(audio.paused, true)
  assert.equal(state().playing, false)
  mediaKeys.play()
  mediaKeys.play()
  await flush()
  assert.equal(liveAudioPlaying(), true)
  state().jumpTo(NaN)
  assert.equal(state().index, 0)
})

test('重复点播同一队列不重新取流，暂停后从原位置续播', async t => {
  const ready = Promise.withResolvers()
  const stream = t.mock.method(platformLibrary, 'stream', () => ready.promise)
  const queue = [remote('repeat'), remote('next')]
  state().playQueue(queue)
  state().seek(36)
  state().playQueue(queue.map(track => ({ ...track })))
  state().jumpTo(0)
  assert.equal(stream.mock.callCount(), 1)
  assert.equal(state().pendingPlay, true)
  state().toggle()
  state().playQueue(queue)
  assert.equal(state().pendingPlay, true)
  assert.equal(stream.mock.callCount(), 1)
  ready.resolve(resolved)
  await flush()
  audio.metadata()
  assert.equal(audio.currentTime, 36)
  const plays = audio.plays
  const order = state().playOrder
  state().playQueue(queue)
  state().jumpTo(0)
  assert.equal(audio.currentTime, 36)
  assert.equal(audio.plays, plays)
  assert.equal(state().playOrder, order)
  state().toggle()
  state().jumpTo(0)
  tick(400)
  assert.equal(audio.paused, false, '重新点播取消未完成的淡出暂停')
  state().toggle()
  tick(400)
  assert.equal(audio.paused, true)
  state().playQueue(queue)
  await flush()
  assert.equal(audio.paused, false)
  assert.equal(audio.currentTime, 36)
  assert.equal(stream.mock.callCount(), 1)
})

test('重复点播可重试失败或已播完的曲目，新队列仍替换旧队列', async t => {
  const stream = t.mock.method(platformLibrary, 'stream', async () => resolved)
  const track = remote('retry')
  state().playQueue([track])
  await flush()
  audio.metadata()
  audio.end()
  state().playQueue([track])
  await flush()
  assert.equal(stream.mock.callCount(), 2)
  audio.metadata()
  assert.equal(audio.currentTime, 0)
  usePlayer.setState({ audioError: '需要重新加载', playing: false, pendingPlay: false })
  state().jumpTo(0)
  await flush()
  assert.equal(stream.mock.callCount(), 3)
  state().playQueue([track, remote('new-tail')])
  await flush()
  assert.equal(stream.mock.callCount(), 4)
  assert.deepEqual(state().queue.map(t => t.guid), [track.guid, remote('new-tail').guid])
})

test('重新点播当前歌曲可取消尚未返回的歌单加载', async () => {
  const queue = [song('current')]
  state().playQueue(queue)
  audio.metadata()
  audio.currentTime = 28
  const late = Promise.withResolvers()
  const job = state().playCollection(() => late.promise)
  state().playQueue(queue)
  late.resolve({ list: [song('late-collection')] })
  await job
  assert.equal(state().queue[0].guid, 'current')
  assert.equal(audio.currentTime, 28)
  const later = Promise.withResolvers()
  const secondJob = state().playCollection(() => later.promise)
  state().jumpTo(0)
  later.resolve({ list: [song('another-late-collection')] })
  await secondJob
  assert.equal(state().queue[0].guid, 'current')
})

test('Apple 内置会话重复点播保留请求与进度，暂停时只发继续命令', async t => {
  const calls = [], commands = []
  storage.set('anc.apple.playback', 'window')
  window.fn.platforms.playApple = async (...args) => { calls.push(args); return { ok: true } }
  window.fn.platforms.appleCommand = command => commands.push(command)
  t.after(() => { delete window.fn.platforms.playApple; delete window.fn.platforms.appleCommand })
  const queue = [{ ...song('pl:apple:t:238'), sourcePlatform: 'apple' }]
  state().playQueue(queue)
  state().playQueue(queue)
  state().jumpTo(0)
  assert.equal(calls.length, 1)
  const request = calls[0][2]
  onAppleTrack({ request, state: 'playing', duration: 184, position: 42 })
  state().playQueue(queue)
  assert.equal(state().currentTime, 42)
  assert.equal(calls.length, 1)
  assert.deepEqual(commands, [])
  state().toggle()
  state().jumpTo(0)
  assert.deepEqual(commands, ['pause', 'resume'], '暂停回执未到时重新点播也要明确发继续命令')
  onAppleTrack({ request, state: 'paused', duration: 184, position: 42 })
  state().jumpTo(0)
  assert.deepEqual(commands, ['pause', 'resume', 'resume'])
  assert.equal(calls.length, 1)
  onAppleTrack({ request, state: 'failed' })
  state().playQueue(queue)
  assert.equal(calls.length, 2)
})

test('等待单曲补队列时重新点播当前曲，迟来的下一首不能抢播', async () => {
  const queue = [song('single')]
  state().playQueue(queue)
  audio.metadata()
  audio.currentTime = 42
  for (const reselect of [() => state().playQueue(queue), () => state().jumpTo(0)]) {
    const late = Promise.withResolvers()
    api.history = () => late.promise
    state().next(false)
    reselect()
    late.resolve({ list: [queue[0], song('late-next')] })
    await flush()
    assert.equal(state().queue[state().index].guid, 'single')
    assert.equal(audio.currentTime, 42)
  }
})

test('汽水电台重新点当前曲保留后台补歌，但取消等待补歌的切歌操作', async t => {
  const batch = Promise.withResolvers()
  const soda = id => ({ ...song('pl:qishui:t:' + id), sourcePlatform: 'qishui' })
  const stream = t.mock.method(platformLibrary, 'stream', async () => resolved)
  let batches = 0
  t.mock.method(platformLibrary, 'sodaRadio', () => ++batches === 1 ? batch.promise : Promise.resolve([]))
  usePlayer.setState({ source: 'qishui' })
  const queue = [soda('current')]
  state().playQueue(queue, 0, 'scene-1')
  await flush()
  audio.metadata()
  audio.currentTime = 34
  state().next(false)
  state().playQueue(queue, 0, 'scene-1')
  state().jumpTo(0)
  batch.resolve([soda('next')])
  await flush()
  assert.deepEqual(state().queue.map(t => t.guid), [soda('current').guid, soda('next').guid])
  assert.equal(state().index, 0)
  assert.equal(audio.currentTime, 34)
  assert.equal(stream.mock.callCount(), 1)
})

test('慢平台加载时可暂停和定位，过期的成功与失败都不会操作下一首', async () => {
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const third = Promise.withResolvers()
  const requests = [first,second,third]
  platformLibrary.stream = () => requests.shift().promise
  state().playQueue([song('old')])
  audio.metadata()
  audio.currentTime = 48
  state().playQueue([remote('a')])
  assert.equal(liveAudioPlaying(),false)
  assert.equal(audio.src,'')
  assert.equal(state().pendingPlay,true)
  state().seek(48)
  state().toggle()
  first.resolve(resolved)
  await flush()
  audio.metadata(158)
  assert.equal(state().pendingPlay,false)
  assert.equal(audio.currentTime,48)
  assert.equal(audio.paused,true)
  state().toggle()
  await flush()
  assert.equal(state().playing,true)
  state().playQueue([remote('b')])
  state().playQueue([remote('c')])
  state().playQueue([song('new')])
  const url = audio.src
  second.reject(new Error('already cancelled'))
  third.resolve(resolved)
  await flush()
  assert.equal(audio.src,url)
  assert.equal(state().audioError,null)
  assert.equal(state().queue[0].guid,'new')
  assert.equal(state().playing,true)
})

test('迟来的旧源事件、休眠定时器和淡出回调不会误停新歌', async () => {
  state().playQueue([song('a')])
  audio.metadata()
  state().toggle()
  state().playQueue([song('b')])
  audio.emit('error')
  tick(450)
  await flush()
  assert.equal(state().playing,true)
  assert.equal(state().audioError,null)
  audio.metadata()
  state().setSleepTimer(1 / 60)
  tick(1150)
  state().playQueue([song('c')])
  tick(2000)
  await flush()
  assert.equal(state().sleepEndsAt,null)
  assert.equal(state().queue[0].guid,'c')
  assert.equal(state().playing,true)
  assert.equal(audio.paused,false)
  state().toggle()
  tick(30)
  state().toggle()
  tick(450)
  assert.equal(audio.paused,false)
})

test('音源加载中定时停止，切回飞牛再退出后迟到的地址不会复活播放', async () => {
  const slow = Promise.withResolvers()
  platformLibrary.stream = () => slow.promise
  state().playQueue([remote('timer')])
  state().setSleepTimer(0.01)
  tick(1150)
  slow.resolve(resolved)
  await flush()
  assert.equal(audio.paused,true)
  assert.equal(state().pendingPlay,false)
  const old = Promise.withResolvers()
  platformLibrary.stream = () => old.promise
  state().playQueue([remote('logout')])
  state().playQueue([song('nas-logout')])
  await state().logout()
  old.resolve(resolved)
  await flush()
  assert.equal(audio.src,'')
  assert.equal(state().queue.length,0)
  assert.equal(state().audioError,null)
  assert.equal(state().lyricLoading,false)
})

test('单曲列表循环从头播放，顺序模式最后一首自动停，单曲循环不会跳歌', async () => {
  state().setMode('repeat-all')
  state().playQueue([song('a')])
  audio.metadata()
  audio.end()
  await flush()
  assert.equal(audio.currentTime,0)
  assert.equal(state().playing,true)
  state().setMode('order')
  audio.end()
  assert.equal(state().currentTime,0)
  assert.equal(state().playing,false)
  state().playQueue([song('a'),song('b')])
  state().setMode('repeat-one')
  audio.metadata()
  audio.end()
  await flush()
  assert.equal(state().index,0)
  assert.equal(audio.paused,false)
  state().next(false)
  tick(350)
  assert.equal(state().index,1)
  state().setMode('order')
  audio.metadata()
  audio.end()
  assert.equal(state().playing,false)
})

test('补歌请求切换音源或替换队列后失效，手动插队不丢失', async () => {
  const history = Promise.withResolvers()
  api.history = () => history.promise
  state().playQueue([song('first')])
  state().next()
  state().playQueue([song('replacement')])
  history.resolve({ list: [song('first'),song('wrong')] })
  await flush()
  assert.deepEqual(state().queue.map(t=>t.guid),['replacement'])
  const probe = Promise.withResolvers()
  api.tracks = async (_,limit) => limit === 1 ? probe.promise : { list: [song('bad')], total: 5 }
  const job = state().ensureShufflePool(3)
  state().playNext([song('inserted')])
  assert.deepEqual(state().queue.map(t=>t.guid),['replacement','inserted'])
  state().setSource('netease')
  probe.resolve({ list: [], total: 5 })
  await job
  assert.deepEqual(state().queue,[])
  state().setSource('fnos')
  assert.deepEqual(state().queue,[])
  state().playQueue([song('replacement')])
  state().playNext([song('inserted')])
  api.tracks = async () => ({ list: [song('replacement'),song('added'),remote('wrong'),song('other')], total: 4 })
  await Promise.all([state().ensureShufflePool(3),state().ensureShufflePool(3)])
  assert.deepEqual(state().queue.map(t=>t.guid),['replacement','inserted','added'])
  assert.deepEqual(state().playOrder,[0,1,2])
})

test('按队列中看到的行号拖动，跨越原列表首尾不偏移，当前曲目始终置顶', () => {
  const ids = ['a','b','c','d','e']
  const queue = ids.map(song)
  const rows = () => orderedQueueRows(state().queue, state().playOrder, state().index)
  for (const mode of ['order','repeat-one','repeat-all','shuffle']) {
    const playOrder = mode === 'shuffle' ? [1,4,3,0,2] : [0,1,2,3,4]
    for (let index=0; index<ids.length; index++) {
      for (let from=0; from<ids.length; from++) for (let to=0; to<ids.length; to++) {
        usePlayer.setState({queue, mode, index, playOrder, currentTime: 38})
        const before = rows()
        const expected = before.map(r=>r.track.guid)
        if (from !== 0) expected.splice(Math.max(to,1),0,expected.splice(from,1)[0])
        state().moveInQueue(before[from].qIndex, before[to].qIndex)
        assert.deepEqual(rows().map(r=>r.track.guid),expected,mode+' '+index+' '+from+' '+to)
        assert.equal(state().queue[state().index],queue[index])
        assert.equal(state().currentTime,38)
        assert.equal(rows().filter(r=>r.current).length,1)
        if (mode==='shuffle') assert.equal(state().queue,queue)
      }
    }
  }
})

test('跨首尾拖到当前歌曲，下一首确实播放拖入的歌，上一首可退回', () => {
  const queue = ['a','b','c','d','e'].map(local)
  for (const mode of ['order','shuffle']) {
    usePlayer.setState({queue, mode, index:3, playOrder:[0,1,2,3,4], currentTime:12})
    state().moveInQueue(1,3)
    state().next(false)
    assert.equal(state().queue[state().index].guid,queue[1].guid)
    state().prev()
    assert.equal(state().queue[state().index].guid,queue[3].guid)
  }
})

test('恢复超长队列时保留当前曲和相邻顺序，拖动优先于旧断点', async () => {
  state().playQueue(Array.from({ length: 380 }, (_, i) => song(String(i))),240)
  audio.metadata()
  audio.currentTime = 50.25
  events.dispatchEvent(new Event('pagehide'))
  const saved = storage.get('anc:last-session')
  const parsed = JSON.parse(saved)
  assert.equal(parsed.queue.length,200)
  assert.equal(parsed.queue[parsed.index].guid,'240')
  assert.equal(parsed.queue[parsed.index+1].guid,'241')
  await state().logout()
  storage.set('anc:last-session',saved)
  state().restoreLastSession()
  assert.equal(state().currentTime,50.25)
  state().seek(13.5)
  audio.metadata()
  tick(600)
  assert.equal(audio.currentTime,13.5)
  assert.equal(audio.paused,true)
  assert.equal(state().pendingPlay,false)
  state().seek(500)
  assert.equal(audio.currentTime,184)
  state().prev()
  assert.equal(audio.currentTime,0)
})

test('暂停后连续拖动，重开记住最后一次位置且不会自动播放，也能退回零秒', async () => {
  state().playQueue([song('p'), song('b'), song('c')])
  audio.metadata(241)
  audio.currentTime = 5
  audio.pause()
  const saved = () => JSON.parse(storage.get('anc:last-session'))
  assert.equal(saved().time, 5)
  for (const target of [156, 12, 88, 195.2]) {
    state().seek(target)
    audio.emit('timeupdate')
    audio.emit('seeked')
    tick(20)
  }
  assert.equal(saved().time, 5)
  tick(350)
  assert.equal(saved().time, 195.2)
  const raw = storage.get('anc:last-session')
  await state().logout()
  storage.set('anc:last-session', raw)
  state().restoreLastSession()
  audio.metadata(241)
  assert.equal(audio.currentTime, 195.2)
  assert.equal(audio.paused, true)
  state().prev()
  tick(350)
  assert.equal(saved().time, 0)
})

test('暂停中切循环模式、插队、拖放、追加后，重开保留歌曲和新顺序', async () => {
  state().playQueue([song('a'),song('b'),song('c')])
  audio.metadata()
  audio.currentTime = 12
  audio.pause()
  state().setMode('repeat-all')
  tick(350)
  assert.equal(JSON.parse(storage.get('anc:last-session')).mode, 'repeat-all')
  state().moveInQueue(2, 1)
  tick(350)
  assert.equal(JSON.parse(storage.get('anc:last-session')).queue[1].guid, 'c')
  state().playNext([song('d')])
  state().enqueue([song('e')])
  tick(350)
  const raw = storage.get('anc:last-session')
  await state().logout()
  storage.set('anc:last-session', raw)
  state().restoreLastSession()
  audio.metadata()
  assert.equal(state().mode, 'repeat-all')
  assert.deepEqual(state().queue.map(t => t.guid), ['a','d','c','b','e'])
  assert.equal(audio.currentTime, 12)
  assert.equal(audio.paused, true)
})

test('未就绪时拖进度，以元数据实际长度为准，切歌或退出不会留下旧曲的延迟写入', async () => {
  state().playQueue([song('first'),song('second')])
  audio.pause()
  state().seek(173)
  tick(500)
  audio.metadata(124)
  tick(350)
  const saved = () => JSON.parse(storage.get('anc:last-session'))
  assert.equal(saved().time, 124)
  state().seek(105)
  state().next()
  tick(350)
  assert.equal(saved().track.guid, 'first')
  assert.equal(saved().time, 124)
  audio.metadata()
  audio.emit('playing')
  tick(350)
  assert.equal(saved().track.guid, 'second')
  assert.equal(saved().time, 0)
  state().seek(50)
  await state().logout()
  tick(500)
  assert.equal(storage.has('anc:last-session'), false)
})

test('恢复事件尚在排队时再次定位，以手动选择为准，立即关窗也能保存', () => {
  const track = song('resume')
  storage.set('anc:last-session', JSON.stringify({track, time: 8}))
  state().restoreLastSession()
  audio.duration = 200
  audio.readyState = 1
  state().seek(62.25)
  audio.emit('loadedmetadata')
  assert.equal(audio.currentTime, 62.25)
  events.dispatchEvent(new Event('pagehide'))
  assert.equal(JSON.parse(storage.get('anc:last-session')).time, 62.25)
  audio.currentTime = 62.3
  audio.emit('seeked')
  tick(300)
  assert.equal(JSON.parse(storage.get('anc:last-session')).time, 62.3)
  assert.equal(audio.paused, true)
})

test('交叉淡入的两路音频同时服从静音、零音量和拖动取消', async () => {
  state().setVolume(0.8)
  state().setCrossfadeSec(3)
  state().playQueue([song('a'),song('b')])
  audio.metadata(60)
  tick(750)
  state().toggleMute()
  audio.currentTime = 58
  audio.emit('timeupdate')
  tick(450)
  const x = media[2]
  assert.equal(x.paused,false)
  assert.equal(x.muted,true)
  assert.equal(audio.muted,true)
  state().setVolume(0)
  tick(300)
  assert.equal(x.volume,0)
  assert.equal(audio.volume,0)
  state().seek(15)
  tick(3000)
  assert.equal(state().index,0)
  assert.equal(x.paused,true)
  assert.equal(audio.volume,0)
  state().setVolume(0.4)
  assert.equal(audio.volume,0.4)
})

test('快进触发的远程交叉淡入如果已回拖，不得抢播', async () => {
  state().setCrossfadeSec(3)
  const slow = Promise.withResolvers()
  platformLibrary.stream = () => slow.promise
  state().playQueue([song('a'),remote('b')])
  audio.metadata(64)
  audio.currentTime = 62
  audio.emit('timeupdate')
  state().seek(13)
  slow.resolve(resolved)
  await flush()
  tick(4000)
  assert.equal(state().index,0)
  assert.equal(audio.currentTime,13)
  assert.equal(media[2]?.paused ?? true,true)
})

test('暂停恢复本地不兼容格式只准备转码，不能自行播放或跳到下一首', async () => {
  const file = local('test')
  storage.set('anc:last-session', JSON.stringify({ track: file, time: 36, mode: 'repeat-all', queue: [file,local('other')], index: 0 }))
  state().restoreLastSession()
  audio.fail(4)
  assert.match(audio.src,/force=1/)
  audio.metadata(90)
  assert.equal(audio.currentTime,36)
  assert.equal(audio.paused,true)
  audio.fail(2)
  tick(3000)
  assert.equal(state().index,0)
  assert.match(state().audioError,/本地/)
  assert.equal(state().playing,false)
})

test('异步点播只接受最后的操作，切源再切回也不能抢播', async () => {
  const a = Promise.withResolvers()
  const b = Promise.withResolvers()
  const older = state().playCollection(() => a.promise)
  const newer = state().playCollection(() => b.promise)
  b.resolve({ list: [song('want')] })
  await newer
  a.resolve({ list: [song('old')] })
  await older
  assert.equal(state().queue[0].guid,'want')
  const slow = Promise.withResolvers()
  const request = state().playCollection(() => slow.promise)
  state().setSource('netease')
  state().setSource('fnos')
  slow.reject(new Error('no longer relevant'))
  await request
  assert.equal(state().audioError,null)
  assert.deepEqual(state().queue,[])
  assert.equal(state().index,-1)
  await state().playCollection(emptyList)
  assert.match(state().audioError,/没有可播放/)
})

test('切源清空音乐和续播记录，重复选择当前音源和无效请求不影响播放', async () => {
  const old = song('old-audio')
  state().playQueue([old,song('second')])
  audio.metadata(120)
  audio.currentTime = 16
  audio.emit('timeupdate')
  tick(400)
  usePlayer.setState({route:{name:'settings'},history:[{name:'tracks'}],lyrics:[{time:0,text:'old'}],
    showLyrics:true, showQueue:true, infoTrack:old, ctx:{track:old,index:0,list:[old]}, immersive:'window'})
  assert.ok(storage.has('anc:last-session'))
  state().setSource('fnos')
  state().setSource('ytmusic')
  state().setSource('qishui',{source:'apple'})
  assert.equal(state().playing,true)
  assert.equal(state().index,0)
  state().setSource('qishui',{source:'qishui'})
  audio.emit('ended')
  audio.emit('timeupdate')
  events.dispatchEvent(new Event('pagehide'))
  tick(5000)
  state().restoreLastSession()
  await flush()
  assert.equal(storage.get('anc:source'),'qishui')
  assert.ok(!storage.has('anc:last-session'))
  assert.equal(navigator.mediaSession.metadata,null)
  assert.equal(navigator.mediaSession.playbackState,'none')
  assert.ok(media.every(a=>a.paused && !a.src))
  assert.equal(state().route.name,'home')
  assert.equal(state().index,-1)
  for (const key of ['queue','playOrder','lyrics','previewLyrics','history']) assert.deepEqual(state()[key],[],key)
  for (const key of ['currentTime','duration','playing','pendingPlay','lyricLoading','immersive',
    'showQueue','showLyrics','infoTrack','ctx','audioError']) assert.ok(!state()[key],key)
  state().setSource('fnos')
})

test('切源后迟到的取流结果不能触发旧歌或覆盖新曲库', async () => {
  const slow = Promise.withResolvers()
  platformLibrary.stream = () => slow.promise
  state().playQueue([remote('late')])
  assert.ok(state().pendingPlay)
  state().setSource('qq')
  slow.resolve(resolved)
  await flush()
  tick(3000)
  assert.ok(audio.paused && !audio.src)
  assert.equal(state().index,-1)
  assert.deepEqual(state().queue,[])
  assert.equal(state().pendingPlay,false)
  state().setSource('fnos')
})

test('Apple 官方模式只在主动点播时交给官方播放器，试听模式交给本机音频', async t => {
  const apple = { ...song('pl:apple:t:238'), sourcePlatform:'apple', album:{guid:'pl:apple:a:123'} }
  const stream = t.mock.method(platformLibrary,'stream',async()=>resolved)
  const urls = []
  window.fn.platforms.openApple = async url => { urls.push(url); return {ok:true} }
  t.after(()=>{delete window.fn.platforms.openApple})
  state().playQueue([song('before'),apple])
  audio.metadata()
  state().next(true)
  await flush()
  assert.equal(state().index,1)
  assert.ok(audio.paused && !state().playing && !state().pendingPlay)
  assert.deepEqual(urls,[])
  state().toggle()
  await flush()
  assert.deepEqual(urls,['https://music.apple.com/cn/album/123?i=238'])
  assert.equal(stream.mock.callCount(),0)
  assert.ok(audio.paused && !state().playing)
  storage.set('anc.apple.playback','preview')
  state().toggle()
  await flush()
  assert.equal(stream.mock.callCount(),1)
  assert.equal(urls.length,1)
})

test('删除按队列位置去掉重复项，删除暂停的当前歌不开始播放，删空后不续播', async () => {
  state().playQueue([song('a'),song('b'),song('a')],2)
  audio.metadata(90)
  state().discardTracks((_,i)=>i===0)
  assert.deepEqual(state().queue.map(t=>t.guid),['b','a'])
  assert.equal(state().index,1)
  assert.equal(state().playing,true)
  state().toggle()
  tick(350)
  state().discardTracks(t=>t.guid==='a')
  assert.equal(state().index,0)
  assert.equal(state().queue[0].guid,'b')
  assert.ok(audio.paused && !state().pendingPlay)
  state().discardTracks(()=>true)
  tick(400)
  assert.equal(state().index,-1)
  assert.equal(storage.has('anc:last-session'),false)
  assert.ok(audio.paused && !audio.src)
})

test('未登录 NAS 也能恢复本地和独立平台，避免打开未授权 NAS 队列', async () => {
  const saved = (track) => storage.set('anc:last-session', JSON.stringify({
    track, time: 22, queue: [song('nas'),local('a'),remote('b')], mode:'shuffle',
    playOrder: [0,0,-1], index: '0'
  }))
  saved(song('nas'))
  state().restoreLastSession(false)
  assert.equal(state().queue.length,0)
  saved(remote('b'))
  state().restoreLastSession(false)
  assert.equal(state().queue.length,0, '旧音源不能给当前曲库恢复队列')
  for (const current of [local('a'),remote('b')]) {
    state().setSource('netease')
    saved(current)
    state().restoreLastSession(false)
    await flush()
    assert.equal(state().queue.length,2)
    assert.equal(state().queue[state().index].guid,current.guid)
    assert.deepEqual([...state().playOrder].sort(),[0,1])
    audio.metadata()
    assert.equal(audio.paused,true)
    assert.equal(audio.currentTime,22)
    usePlayer.setState({queue:[],index:-1,playOrder:[]})
    await state().logout()
  }
  state().setSource('fnos')
})

test('连续三首解码失败停止重试，换队列后旧的自动跳歌不会抢先', async () => {
  state().setMode('repeat-all')
  state().playQueue([song('a'),song('b'),song('c')])
  for (let index = 0; index < 3; index++) {
    assert.equal(state().index,index)
    audio.fail(4)
    tick(1700)
    await flush()
  }
  assert.match(state().audioError,/连续多首/)
  assert.equal(state().playing,false)
  state().playQueue([song('a'),song('b')])
  audio.fail(2)
  state().playQueue([song('a'),song('next')])
  tick(2000)
  await flush()
  assert.equal(state().index,0)
  assert.equal(state().playing,true)
})

test('交叉淡入遇到旧音频结束只交接一次，接续入声位置', async () => {
  state().setCrossfadeSec(3)
  state().playQueue([song('a'),song('b'),song('c')])
  audio.metadata(60)
  tick(500)
  audio.currentTime = 58
  audio.emit('timeupdate')
  tick(1950)
  media[2].currentTime = 1.94
  audio.end()
  tick(100)
  audio.metadata(35)
  audio.emit('playing')
  await flush()
  tick(800)
  assert.equal(state().index,1)
  assert.equal(audio.currentTime,1.94)
  assert.equal(media[2].paused,true)
  assert.equal(state().playing,true)
})

test('飞牛媒体头在浏览器就绪前或后都能显示平均码率，旧曲异步结果不能串歌', () => {
  const flac = {format:'FLAC',streamBytes:20100000, audioBytes:20000000,streamDurationSec:200,bitDepth:16,sampleRate:44100}
  const t = { ...song('before'), audioSpec:{format:'flac',duration:200} }
  state().playQueue([t])
  emitNasSpec('before',flac)
  const spec = () => state().queue[state().index].audioSpec
  assert.equal(spec().bitRate,800000)
  assert.equal(spec().estimatedBitRate,true)
  audio.metadata(199.94)
  assert.equal(spec().bitRate,800000)
  state().playQueue([{...song('after'), sourcePlatform:'fnos', audioSpec:{format:'flac'}}])
  // 播放中切歌先淡出旧曲，只有替换了 src 后才会收到新元素的 durationchange。
  tick(500)
  audio.metadata(180)
  emitNasSpec('before',flac)
  assert.equal(spec().bitRate,undefined)
  emitNasSpec('after',{streamBytes:18000000})
  assert.equal(spec().bitRate,800000)
  emitNasSpec('after',{...flac, audioBytes:21000000,streamBytes:21100000})
  assert.equal(spec().bitRate,840000)
})

test('预取的下一首走浏览器缓存时仍保留码率，不能把当前曲时长用到下一首', () => {
  state().playQueue([song('front'),song('prefetched')])
  audio.metadata(100)
  emitNasSpec('prefetched',{format:'FLAC',streamBytes:20000000})
  assert.equal(state().queue[0].audioSpec,undefined)
  assert.equal(state().queue[1].audioSpec?.bitRate,undefined)
  state().next(false)
  tick(500)
  audio.metadata(200)
  assert.equal(state().queue[state().index].audioSpec?.bitRate,800000)
})

test('主播放器与歌词页静音、音量归零及恢复都使用同一音量', () => {
  state().playQueue([song('volume')])
  audio.metadata(200)
  state().setVolume(.47)
  state().toggleMute()
  assert.equal(audio.muted,true)
  state().toggleMute()
  assert.equal(audio.volume,.47)
  state().setVolume(0)
  state().toggleMute()
  assert.equal(audio.volume,.47)
  assert.equal(audio.muted,false)
  state().toggleMute()
  state().setVolume(.32)
  assert.equal(audio.muted,false)
  assert.equal(state().volume,.32)
  assert.equal(audio.volume,.32)
})

const layoutLrc = term => '[00:01.00]' + term + '\n[00:25.00]第二句\n[02:40.00]最后一句'
const liveWord = {
  localTitle: '同名', localDurationSec: 184, localArtist: '唱者甲', source: 'kugou',
  raw: '[1000,1000]<0,500,0>好<500,500,0>吧\n[20000,1000]<0,500,0>你<500,500,0>好\n[160000,1000]<0,500,0>再<500,500,0>见'
}
const retriable = { ok: false, code: -2 }
const lineResult = text => ({ ok: true, data: { raw: layoutLrc(text), source: 'netease' } })

test('歌词源中断只补一次，重试不影响已经开始播放的音乐', async t => {
  let requests = 0
  t.mock.method(window.fn.lyrics, 'online', async () => ++requests === 1 ? retriable : lineResult('后来到达'))
  state().playQueue([song('slow-source')])
  audio.metadata()
  await flush()
  tick(799)
  assert.equal(requests, 1)
  assert.equal(audio.paused, false)
  tick(1)
  await flush()
  assert.equal(state().lyrics[0]?.text, '后来到达')
  assert.equal(state().lyricLoading, false)
  assert.equal(requests, 2)
  tick(5000)
  assert.equal(requests, 2)
})

test('正常未匹配不重试，重复中断也最多再查一次', async t => {
  const calls = []
  t.mock.method(window.fn.lyrics, 'online', async title => {
    calls.push(title)
    return title === '无词' ? { ok: false, code: -1 } : retriable
  })
  for (const guid of ['无词', '中断']) {
    state().playQueue([song(guid)])
    await flush()
    tick(1000)
    await flush()
    tick(5000)
    await flush()
    assert.equal(state().lyricLoading, false)
  }
  assert.deepEqual(calls, ['无词', '中断', '中断'])
})

test('切歌或切为只用本地后，上一轮重试和预取都停止', async t => {
  const calls = []
  t.mock.method(window.fn.lyrics, 'online', async title => { calls.push(title); return retriable })
  state().playQueue([song('甲')])
  await flush()
  state().playQueue([song('乙'), song('丙')])
  await flush()
  state().setLyricSourceMode('local')
  await flush()
  tick(4000)
  await flush()
  assert.deepEqual(calls, ['甲', '乙'])
  assert.equal(state().lyricLoading, false)
})

test('只用本地时点击重新抓取，仍能刷新同名文件且不联网', async t => {
  let version = 0
  usePlayer.setState({ lyricSourceMode: 'local' })
  const request = t.mock.method(window.fn.lyrics, 'online', async () => retriable)
  t.mock.method(window.fn.lyrics, 'sibling', async () => lineResult('本地文件' + ++version))
  state().playQueue([local('sibling')])
  await flush()
  assert.equal(state().lyrics[0]?.text, '本地文件1')
  await state().refetchLyric()
  assert.equal(state().lyrics[0]?.text, '本地文件2')
  assert.equal(request.mock.callCount(), 0)
})

test('切换到在线后旧的自带歌词再返回也不会盖住新结果', async t => {
  const slow = Promise.withResolvers()
  t.mock.method(api, 'lyricRaw', () => slow.promise)
  t.mock.method(window.fn.lyrics, 'online', async () => lineResult('选定的在线词'))
  state().playQueue([song('同一首')])
  await flush()
  state().setLyricSourceMode('online')
  await flush()
  assert.equal(state().lyrics[0]?.text, '选定的在线词')
  slow.resolve(layoutLrc('旧词'))
  await flush()
  assert.equal(state().lyrics[0]?.text, '选定的在线词')
})

test('重抓失败保留本曲的原歌词，换歌时旧词照常清除', async t => {
  t.mock.method(api, 'lyricRaw', async guid => guid === '有效' ? layoutLrc('原先的词') : '')
  t.mock.method(window.fn.lyrics, 'online', async () => ({ ok: false, code: -1 }))
  state().playQueue([song('有效')])
  await flush()
  await state().refetchLyric()
  assert.equal(state().lyrics[0]?.text, '原先的词')
  state().playQueue([song('没词')])
  await flush()
  assert.deepEqual(state().lyrics, [])
})

test('后台逐字只升级当前歌手的在线词，不能替换另一位演唱者或自带的词', async t => {
  t.mock.method(api, 'lyricRaw', async guid => guid === '自带' ? layoutLrc('自己的词') : '')
  t.mock.method(window.fn.lyrics, 'online', async () => lineResult('在线整句'))
  const same = guid => ({ ...song(guid), title: '同名', artistName: '唱者甲' })
  state().playQueue([same('在线')])
  await flush()
  emitWordLevel({ ...liveWord, localArtist: '唱者乙' })
  assert.equal(state().lyrics[0]?.text, '在线整句')
  emitWordLevel(liveWord)
  assert.equal(state().lyrics[0]?.text, '好吧')
  state().playQueue([same('自带')])
  await flush()
  emitWordLevel(liveWord)
  assert.equal(state().lyrics[0]?.text, '自己的词')
})

test('飞牛退出失败不会更改混合队列，重试登出不打断其他平台正在播放的歌',async t => {
  state().playQueue([song('n1'),remote('current'),local('b'),song('n2')],1)
  await flush()
  audio.metadata()
  audio.currentTime = 17
  const src = audio.src
  const api = t.mock.method(window.fn,'logout',empty)
  await assert.rejects(state().logout(),/退出失败/)
  assert.equal(state().queue.length,4)
  assert.equal(state().index,1)
  api.mock.restore()
  await state().logout()
  assert.equal(state().queue.length,2)
  assert.equal(state().index,0)
  assert.equal(state().playing,true)
  assert.equal(audio.src,src)
  assert.equal(audio.currentTime,17)
  assert.deepEqual(JSON.parse(storage.get('anc:last-session')).queue.map(track=>track.guid),[remote('current').guid,local('b').guid])
})

test('飞牛退出不取消其他平台正在加载的请求，忘记账号不会清掉本地曲目',async () => {
  const delayed = Promise.withResolvers()
  platformLibrary.stream = () => delayed.promise
  state().playQueue([remote('a'),song('nas'),local('local')])
  await state().logout()
  delayed.resolve(resolved)
  await flush()
  assert.equal(state().playing,true)
  assert.equal(state().queue[0].guid,remote('a').guid)
  state().playQueue([song('nas'),local('local')])
  await state().forgetLogin()
  await flush()
  assert.equal(state().playing,false)
  assert.equal(state().queue.length,1)
  assert.equal(state().queue[0].guid,local('local').guid)
})
