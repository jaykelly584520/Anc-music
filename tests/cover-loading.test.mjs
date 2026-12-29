import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadCover } from '../src/renderer/src/coverLoader.ts'
import { poolStats, requestCover } from '../src/renderer/src/coverPool.ts'

function fixture() {
  let now = 0, seq = 0
  const timers = new Map()
  const images = []
  const onlineListeners = new Set()
  const ready = [], failed = []
  const runtime = {
    image() {
      const image = { src:'', onload:null, onerror:null, removeAttribute() { this.src = '' } }
      images.push(image)
      return image
    },
    schedule(callback, delay) {
      const id = ++seq
      timers.set(id, { at:now + delay, callback })
      return id
    },
    cancel(id) { timers.delete(id) },
    onOnline(callback) {
      onlineListeners.add(callback)
      return () => onlineListeners.delete(callback)
    }
  }
  const advance = ms => {
    const target = now + ms
    for (;;) {
      const due = [...timers].filter(([,task]) => task.at <= target).sort((a,b) => a[1].at-b[1].at)[0]
      if (!due) break
      timers.delete(due[0])
      now = due[1].at
      due[1].callback()
    }
    now = target
  }
  return { runtime, images, timers, ready, failed, advance, onlineListeners,
    reconnect() { for (const callback of [...onlineListeners]) callback() },
    begin(src = 'cover://a') {
      return loadCover(src, { ready:src => ready.push(src), failed:() => failed.push(true) }, runtime)
    }
  }
}

test('封面加载失败有限重试，重试不占并发槽，迟到事件不能覆盖新结果', () => {
  const f = fixture()
  const cancel = f.begin()
  const lateLoad = f.images[0].onload
  f.images[0].onerror()
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
  f.advance(499)
  assert.equal(f.images.length, 1)
  f.advance(1)
  assert.equal(f.images.length, 2)
  lateLoad()
  assert.deepEqual(f.ready, [])
  f.images[1].onload()
  assert.deepEqual(f.ready, ['cover://a'])
  assert.equal(f.timers.size, 0)
  cancel()
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
})

test('连续失败最多请求三次，最终显示失败一次并释放计时器', () => {
  const f = fixture()
  f.begin()
  f.images[0].onerror()
  f.advance(500)
  f.images[1].onerror()
  f.advance(1500)
  f.images[2].onerror()
  f.advance(60000)
  assert.equal(f.images.length, 3)
  assert.deepEqual(f.failed, [true])
  assert.deepEqual(f.ready, [])
  assert.equal(f.timers.size, 0)
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
})

test('服务器不响应时超时重试，最终释放所有并发槽', () => {
  const f = fixture()
  f.begin()
  f.advance(32000)
  assert.equal(f.images.length, 3)
  assert.deepEqual(f.failed, [true])
  assert.equal(f.timers.size, 0)
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
})

test('快速切歌取消旧请求与重试，旧歌迟到成功和失败均无效', () => {
  const f = fixture()
  const cancelOld = f.begin('cover://old')
  const oldLoad = f.images[0].onload, oldError = f.images[0].onerror
  cancelOld()
  const cancelNew = f.begin('cover://new')
  oldLoad()
  oldError()
  f.images[1].onload()
  f.advance(60000)
  assert.deepEqual(f.ready, ['cover://new'])
  assert.deepEqual(f.failed, [])
  assert.equal(f.images.length, 2)
  cancelNew()
  assert.deepEqual(poolStats(), { active:0, waiting:0 })

  const pending = fixture()
  const cancelRetry = pending.begin()
  pending.images[0].onerror()
  cancelRetry()
  pending.advance(60000)
  assert.equal(pending.images.length, 1)
  assert.equal(pending.timers.size, 0)
})

test('屏外封面可撤销排队，空出的槽不会启动已取消的请求', () => {
  const busy = Array.from({ length:6 }, () => requestCover(() => {}))
  const f = fixture()
  const cancel = f.begin()
  assert.deepEqual(poolStats(), { active:6, waiting:1 })
  cancel()
  for (const release of busy) release()
  assert.equal(f.images.length, 0)
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
})

test('图片对象同步初始化失败也不会泄漏并发槽', () => {
  const f = fixture()
  f.runtime.image = () => { throw new Error('image unavailable') }
  f.begin()
  f.advance(2000)
  assert.deepEqual(f.failed, [true])
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
})

test('解码完成才提交封面，切歌后迟到的解码结果被忽略', async () => {
  const f = fixture()
  const cancel = f.begin()
  let decoded
  f.images[0].decode = () => new Promise(resolve => { decoded = resolve })
  f.images[0].onload()
  assert.deepEqual(f.ready, [])
  cancel()
  decoded()
  await Promise.resolve()
  assert.deepEqual(f.ready, [])
  assert.deepEqual(poolStats(), { active:0, waiting:0 })

  f.begin('cover://decoded')
  f.images[1].decode = () => Promise.resolve()
  f.images[1].onload()
  await Promise.resolve()
  assert.deepEqual(f.ready, ['cover://decoded'])
  assert.equal(f.timers.size, 0)
})

test('网络成功但解码失败仍会重试', async () => {
  const f = fixture()
  const cancel = f.begin()
  f.images[0].decode = () => Promise.reject(new Error('truncated image'))
  f.images[0].onload()
  await Promise.resolve()
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
  f.advance(500)
  assert.equal(f.images.length, 2)
  f.images[1].onload()
  assert.deepEqual(f.ready, ['cover://a'])
  cancel()
})

test('封面连续失败后保持安静，网络恢复可重新加载同一封面', () => {
  const f = fixture()
  const cancel = f.begin()
  f.advance(32000)
  assert.equal(f.images.length, 3)
  assert.equal(f.onlineListeners.size, 1)
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
  f.advance(60000)
  assert.equal(f.images.length, 3)
  const delayedOnline = [...f.onlineListeners][0]
  f.reconnect()
  f.reconnect()
  assert.equal(f.images.length, 4)
  assert.equal(f.onlineListeners.size, 0)
  f.images[3].onload()
  delayedOnline()
  assert.deepEqual(f.ready, ['cover://a'])
  assert.equal(f.images.length, 4)
  assert.equal(f.timers.size, 0)
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
  cancel()
})

test('网络恢复后仍然失败只尝试三次，旧的恢复事件不能再次触发请求', () => {
  const f = fixture()
  const cancel = f.begin()
  f.advance(32000)
  const oldOnline = [...f.onlineListeners][0]
  f.reconnect()
  f.advance(32000)
  assert.equal(f.images.length, 6)
  assert.deepEqual(f.failed, [true, true])
  assert.equal(f.onlineListeners.size, 1)
  oldOnline()
  assert.equal(f.images.length, 6)
  const queuedOnline = [...f.onlineListeners][0]
  cancel()
  f.reconnect()
  queuedOnline()
  f.advance(60000)
  assert.equal(f.images.length, 6)
  assert.equal(f.onlineListeners.size, 0)
  assert.equal(f.timers.size, 0)
  assert.deepEqual(poolStats(), { active:0, waiting:0 })
})
