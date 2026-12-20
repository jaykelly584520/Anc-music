import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { parseLyricText } from '../src/renderer/src/lyricParse.ts'
import { timedEffectLines } from '../src/renderer/src/lyricTiming.ts'
import { orbitLayout } from '../src/renderer/src/components/immersive/orbitLayout.ts'
import { leaveEffects, toggleEffectsFullscreen } from '../src/renderer/src/components/immersive/enterMode.ts'
import {
  activeLineOf, createDioramaSeed, playbackTime, shouldToggleLyrics, snapLyricCamera
} from '../src/renderer/src/components/immersive/lyricPlayback.ts'

const hooks = registerHooks({
  resolve(id, context, next) {
    if (context.parentURL?.endsWith('.ts') && id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
    return next(id, context)
  }
})
const { foliaLinesOf, toFoliaLines } = await import('../src/renderer/src/components/immersive/folia/core.ts')
hooks.deregister()

test('町景和雾笺传给画布的音节保留原生时间与停顿，逐句歌词也生成有效时间', () => {
  const input = [{time:5,text:'雨停',words:[
    {text:'雨',start:5,end:5.35},{text:'停',start:6.5,end:6.9}
  ]},{time:7,text:'Bright morning'}]
  const [timed,plain] = foliaLinesOf(toFoliaLines(input,11))
  assert.deepEqual(timed.words.flatMap(w=>w.syllables).map(s=>[s.text,s.startTime,s.endTime]),
    [['雨',5,5.35],['停',6.5,6.9]])
  assert.equal(plain.fullText,'Bright morning')
  assert.ok(plain.words.length >= 2)
  for (const s of plain.syllables) assert.ok(s.startTime >= 7 && s.endTime > s.startTime && s.endTime <= 11)
})

const raw = parseLyricText('[00:01.00]起\n[00:02.00]重复\n[00:02.10]重复\n[00:04.00]落').lines

test('回环在长句、窄窗和极端位移下的旋转边界留在阅读区内', () => {
  for (const [w, h] of [[620,400],[1024,540],[1720,908]]) {
    for (const [tw, th] of [[86,70],[583,106],[1120,310],[1560,800]]) {
      for (const tilt of [0,45,60]) for (const p of [-40,0,40]) {
        const {angle,scale,x,y} = orbitLayout(w,h,tw,th,tilt,p,-p)
        const a = angle * Math.PI/180
        assert.ok(scale > 0 && scale <= 1 && angle <= tilt)
        assert.ok(2*Math.abs(x) + (tw*Math.cos(a)+th*Math.sin(a))*scale < w)
        assert.ok(2*Math.abs(y) + (th*Math.cos(a)+tw*Math.sin(a))*scale < h)
      }
    }
  }
})
const effect = timedEffectLines(raw, 8)
const folia = raw.map(({ text, time }) => ({ text, startTime: time }))

test('特效在原窗口打开，手动全屏后再按 F 或 Esc 返回原窗口', () => {
  assert.equal(leaveEffects('window'), false)
  assert.equal(toggleEffectsFullscreen('window'), 'expanded')
  assert.equal(toggleEffectsFullscreen('expanded'), 'window')
  assert.equal(leaveEffects('expanded'), 'window')
  assert.equal(toggleEffectsFullscreen(false), 'fullscreen')
  assert.equal(toggleEffectsFullscreen('fullscreen'), false)
  assert.equal(leaveEffects('fullscreen'), false)
})

test('行起点立即换句，重复文本、短于 200 ms 的歌词和向后定位遵守同一时间轴', () => {
  const positions = [0, .99, 1, 1.999, 2, 2.099, 2.1, 3.999, 4, 8, 2.05, 0, 7]
  for (const lines of [folia, effect]) {
    assert.deepEqual(positions.map(t => activeLineOf(lines, t)), [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 1, 0, 3])
  }
})

test('同一时刻取最后一行正文，前奏和空白分隔行不清空字幕', () => {
  const lines = ['', '起', '  ', '落', '终', ''].map((text, i) => ({ text, startTime: [0, 1, 2, 3, 3, 3][i] }))
  assert.deepEqual([0, 1, 2, 3, 5, 1].map(t => activeLineOf(lines, t)), [1, 1, 1, 4, 4, 1])
  assert.equal(activeLineOf([{ text: '', startTime: 0 }], 2), -1)
  assert.equal(activeLineOf([], 2), -1)
})

test('音频时钟跨句早于播放器状态更新，暂停拖动和从头播放不沿用上一句', () => {
  const read = (position, live) => activeLineOf(folia, playbackTime(position, live))
  assert.equal(read(1.81, 2.01), 1)
  assert.equal(read(1.81, 2.12), 2)
  assert.equal(read(4.3, undefined), 3)
  assert.equal(read(1.8, undefined), 0)
  assert.equal(read(4.3, 0), 0)
  for (const t of [NaN, Infinity, -1]) assert.equal(read(2.03, t), 1)
  assert.equal(playbackTime(NaN, undefined), 0)
})

test('镜台切换同首句、同行数的歌词及偏移时刷新，逐帧播放和暂停重绘保持同一场景', () => {
  const seed = createDioramaSeed()
  const original = seed('song', folia)
  assert.equal(seed('song', folia), original)
  const shifted = folia.map(l => ({ ...l, startTime: l.startTime + .5 }))
  const updated = seed('song', shifted)
  assert.notEqual(updated, original)
  assert.equal(seed('song', shifted), updated)
  assert.equal(activeLineOf(shifted, 2.1), 0)
  const corrected = shifted.map((l, i) => i === 1 ? { ...l, text: '修订' } : l)
  assert.notEqual(seed('song', corrected), updated)
  assert.notEqual(seed('song', corrected), seed('another', corrected))
})

test('时计与浮名顺播保留缓动，暂停、快进和倒退重置镜头', () => {
  assert.equal(snapLyricCamera(1, 2, false), false)
  assert.equal(snapLyricCamera(2, 2, false), false)
  assert.equal(snapLyricCamera(1, 2, true), true)
  assert.equal(snapLyricCamera(1, 20, false), true)
  assert.equal(snapLyricCamera(20, 19, false), true)
})

test('L 留给全局收藏，Ctrl+L 仅在非编辑状态切换一次滚动歌词', () => {
  const event = { key: 'l', ctrlKey: true }
  assert.equal(shouldToggleLyrics(event, false), true)
  assert.equal(shouldToggleLyrics({ ...event, key: 'L' }, false), true)
  assert.equal(shouldToggleLyrics(event, true), false)
  assert.equal(shouldToggleLyrics({ ...event, ctrlKey: false }, false), false)
  assert.equal(shouldToggleLyrics({ ...event, key: 'f' }, false), false)
  for (const name of ['repeat', 'defaultPrevented', 'isComposing', 'altKey', 'metaKey', 'shiftKey']) {
    assert.equal(shouldToggleLyrics({ ...event, [name]: true }, false), false)
  }
})
