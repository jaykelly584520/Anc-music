import { registerHooks } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const hooks = registerHooks({
  resolve(name, ctx, next) {
    return next(['./metaphorProgram', '../visualizerSeedHash'].includes(name) ? name + '.ts' : name, ctx)
  }
})
const { resolveMetaphorPose, resolveMetaphorReveal } = await import('../vendor/folia-0.8.4/src/components/visualizer/metaphor/metaphorCamera.ts')
const { compileMetaphorProgram, findMetaphorCue } = await import('../vendor/folia-0.8.4/src/components/visualizer/metaphor/metaphorProgram.ts')
hooks.deregister()

test('隐喻仅在真正的空拍预告下一句，密集换句不抢尾字也不闪白', () => {
  const starts = [0, .43, .96, 1.61, 2.26, 6.5]
  const lines = starts.map((startTime, i) => ({
    startTime, endTime: starts[i+1] && i !== 4 ? starts[i+1] : startTime + .75,
    fullText: '花开了', words: [{text:'花开了',startTime}]
  }))
  const program = compileMetaphorProgram(lines, { seed: 'short', cutPace: 1, negative: true, transitions: true })
  for (const [index, line] of lines.entries()) {
    const cue = program.cues[findMetaphorCue(program, line.startTime)]
    assert.equal(cue.lineIndex, index)
    assert.equal(resolveMetaphorReveal(cue, line.startTime), 1)
    assert.equal(program.cues[findMetaphorCue(program, line.endTime - .01)].lineIndex, index)
    if (index < 5) assert.equal(cue.transition, 'cut')
    else assert.ok(cue.singStart - cue.start > .48)
  }
})

const shotFor = kind => ({
  kind, start: 0, end: 2.4, roll: kind === 'close' ? .07 : -.12, offsetX: .04, offsetY: -.025, seed: .7
})
const sample = () => ({
  glyphs: [],
  bounds: { x0: -5, x1: 5, y0: -2.5, y1: 2.5 },
  words: [
    { t0: 0, t1: .33, x0: -4.6, x1: -3.5, y0: 1, y1: 2 },
    { t0: .33, t1: .6, x0: -3.1, x1: -1.4, y0: 1, y1: 2 },
    { t0: .6, t1: 1, x0: -1.1, x1: 1.4, y0: 1, y1: 2 },
    { t0: 1, t1: 1.7, x0: -.7, x1: 4.8, y0: -.4, y1: .7 },
    { t0: 1.7, t1: 2.4, x0: 2.2, x1: 4.6, y0: -1.9, y1: -.7 }
  ]
})
function extent(pose, word, aspect) {
  const h = pose.distance * Math.tan(pose.fov * Math.PI / 360)
  const s = Math.sin(pose.roll), c = Math.cos(pose.roll)
  let bound = 0
  for (const x of [word.x0, word.x1]) for (const y of [word.y0, word.y1]) {
    const dx = x - pose.x, dy = y - pose.y
    bound = Math.max(bound, Math.abs(c * dx + s * dy) / (aspect * h), Math.abs(-s * dx + c * dy) / h)
  }
  return bound
}

for (const [kind, label] of [['close','特写'], ['pushin','推近'], ['pullback','拉远']]) {
  test('隐喻把短词后的长词完整置于' + label + '镜头内，回拖后位置相同', () => {
    const shot = shotFor(kind), layout = sample()
    for (const aspect of [9/16, 1, 1.6, 16/9, 21/9]) for (const motion of [0, 1, 2]) {
      const pose = time => resolveMetaphorPose({ shot, layout, time, aspect, motion })
      const replay = []
      for (const word of layout.words) {
        for (const time of [word.t0, (word.t0 + word.t1)/2, word.t1 - .001]) {
          const p = pose(time)
          const ratio = extent(p, word, aspect)
          assert.ok(ratio <= 1, [kind, aspect, motion, time, ratio].join(' / '))
          replay.push([time, p])
        }
      }
      for (const [t, expected] of replay.reverse()) assert.deepEqual(pose(t), expected)
    }
  })
}

test('隐喻在同一特写镜头中保持平稳尺度，不被后一个镜头或已经唱完的长词拉远', () => {
  const shot = shotFor('close'), layout = sample()
  const input = { layout, shot, time: .11, motion: 0, aspect: 1.65 }
  const first = resolveMetaphorPose(input)
  for (const { t0 } of layout.words) assert.equal(resolveMetaphorPose({...input, time:t0}).distance, first.distance)
  const giant = {t0:shot.end, t1:3, x0:-100, x1:100, y0:1, y1:2}
  const previous = {...giant,t0:-1,t1:0}
  assert.deepEqual(resolveMetaphorPose({...input, layout:{...layout,words:[previous,...layout.words,giant]}}), first)
})

test('隐喻间奏空舞台能正常构图，不套用带词的近景限制', () => {
  const layout = {...sample(), words: []}
  const shot = shotFor('close')
  const pose = resolveMetaphorPose({layout, shot, aspect:1, motion:1, time:.1})
  assert.ok(Object.values(pose).every(Number.isFinite) && pose.distance > 0)
})

test('隐喻在横竖窗口的连切、滚转偏移和不同运镜幅度下为当前词留出上下空间', () => {
  let seed = 930581
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (const kind of ['close', 'pushin', 'follow', 'pullback']) {
    for (let i = 0; i < 200; i++) {
      const aspect = .55 + 1.8 * random(), motion = random() * 2
      const shot = {
        ...shotFor(kind),
        roll: (random()*2-1) * (kind === 'close' ? .07 : kind === 'follow' ? .03 : .12),
        offsetX: kind === 'close' ? random()*.16-.08 : 0,
        offsetY: kind === 'close' ? random()*.1-.05 : 0,
        seed: random()
      }
      const layout = sample()
      for (const [j, w] of layout.words.entries()) {
        w.x0 = random()*6 - 5
        w.x1 = w.x0 + random() * (j === 0 ? 1.5 : 6) + .6
        w.y0 = random()*3 - 2.5
        w.y1 = w.y0 + random()*.6 + .7
      }
      for (const w of layout.words) {
        for (const time of [w.t0, (w.t0+w.t1)*.5, w.t1-.001]) {
          const p = resolveMetaphorPose({layout, shot, time, aspect, motion})
          const context = [kind, i, time].join(' / ')
          assert.ok(extent(p, w, aspect) < 1, context)
          assert.ok(extent(p, w, Infinity) <= .81, context)
        }
      }
    }
  }
})
