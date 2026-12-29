import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterLyricDecorations, filterLyricDecorationTuning } from '../src/renderer/src/lyricDecorations.ts'

test('歌词颜色与图标可以分别关闭，恢复时不丢失主题数据', () => {
  const theme = Object.freeze({ name: 'sample', wordColors: Object.freeze([{ word: '测试', color: '#aabbcc' }]), lyricsIcons: Object.freeze(['Moon']) })
  const noColors = filterLyricDecorations(theme, false, true)
  assert.deepEqual(noColors.wordColors, [])
  assert.equal(noColors.lyricsIcons, theme.lyricsIcons)
  const noIcons = filterLyricDecorations(theme, true, false)
  assert.equal(noIcons.wordColors, theme.wordColors)
  assert.deepEqual(noIcons.lyricsIcons, [])
  assert.equal(noIcons.lyricsIconsEnabled, false)
  assert.deepEqual(filterLyricDecorations(theme, true, true), { ...theme, lyricsIconsEnabled: true })
  assert.equal(theme.wordColors.length, 1)
  assert.equal(theme.lyricsIcons.length, 1)
})

test('全局歌词装饰开关不覆盖样式设置或背景、线稿、动画参数', () => {
  const saved = Object.freeze({ keywordColors: true, keywordColoringEnabled: false, themeIcons: true, lineArt: true, speed: .8 })
  assert.deepEqual(filterLyricDecorationTuning(saved, false, false), {
    keywordColors: false, keywordColoringEnabled: false, themeIcons: false, lineArt: true, speed: .8
  })
  assert.deepEqual(filterLyricDecorationTuning(saved, true, true), saved)
  assert.deepEqual(filterLyricDecorationTuning({ speed: 1 }, false, false), { speed: 1 })
})

const hook = registerHooks({ resolve(name, ctx, next) {
  if (name.startsWith('.') && ctx.parentURL && existsSync(new URL(name + '.ts', ctx.parentURL))) return next(name + '.ts', ctx)
  return next(name, ctx)
} })
const { planShotCollage } = await import('../vendor/folia-0.8.4/src/components/visualizer/hanabi/collage/collagePlan.ts')
hook.deregister()

test('花火关闭默认图标后仍保留其他拼贴和烟花布局', () => {
  let sawIcon = false
  for (let i = 0; i < 30; i++) {
    const input = {
      seed: 'test-' + i, family: 'test', mood: 'bright', isBridge: false, block: 'band', shotNumber: i,
      bounds: { x: 200, y: 180, width: 400, height: 100 }, screen: { x: 0, y: 0, width: 1000, height: 600 },
      unit: 600, palette: { paper: 0xffffff, ink: 0x111111, accent: 0xabcdef, glow: 0xfedcba, blocks: [0xaabbcc, 0xbbccdd], sparks: [0xabcdef, 0xfedcba] },
      enterAt: 0, exitAt: 8, exitDuration: 1, start: 1, end: 8, keyword: 'sample', motifs: ['sample'],
      bursts: [{ x: 700, y: 300, at: 2, kind: 'botan', main: true, radius: 40 }],
      launches: [{ fromX: 300, fromY: 500, toX: 500, toY: 200, at: 1, duration: 1 }], amount: 1.5, previous: null
    }
    const original = planShotCollage(input)
    const disabled = planShotCollage({ ...input, iconsEnabled: false })
    const icons = item => item.kind === 'pop' || item.kind === 'whoosh'
    sawIcon ||= original.items.some(icons)
    assert.equal(disabled.items.some(icons), false)
    assert.deepEqual(disabled.items, original.items.filter(item => !icons(item)))
    assert.equal(disabled.recipe, original.recipe)
  }
  assert.equal(sawIcon, true)
})
