import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('.ts') && specifier.startsWith('.') && !specifier.endsWith('.ts'))
      specifier += '.ts'
    return next(specifier, context)
  }
})
const { projectCladdaghGlyph } = await import('../vendor/folia-0.8.4/src/components/visualizer/claddagh/claddaghLayout.ts')
const { layoutText } = await import('../vendor/folia-0.8.4/src/components/visualizer/hanabi/text/layout.ts')
const { bubbleInk } = await import('../vendor/folia-0.8.4/src/components/visualizer/cappella/cappellaBubbleInk.ts')
const { getContrastRatio } = await import('../vendor/folia-0.8.4/src/utils/themeColorMath.ts')
const { mixColors } = await import('../vendor/folia-0.8.4/src/utils/colorMix.ts')
const { buildWordPlacements } = await import('../vendor/folia-0.8.4/src/components/visualizer/cadenza/cadenzaPlacements.ts')
hooks.deregister()

test('心象的密集分词、长单词和窄预览在重音放大时仍能避让并完整入画', () => {
  const phrases = [
    'One day we will watch the glow of a thousand stars',
    'the go go the blue at night in a city',
    '夜 雨 洒 在 小 巷 的 屋 檐 上 星 光 下 是 你 我',
    '月光 the internationalization of a little dream 光',
    'a single unforgettablewordwithoutanyspaceatall',
  ]
  for (const width of [292, 496, 733, 1232]) for (const mode of ['calm', 'normal', 'chaotic']) {
    for (const [index, phrase] of phrases.entries()) {
      const words = phrase.split(' ')
      const height = Math.round(width * (index % 2 ? 0.38 : 0.63))
      const font = index === 2 ? 58 : 34
      const maxWidth = Math.max(210, width * 0.54)
      const data = [{ line: { width: 0 }, fragments: [] }]
      words.forEach((text, wordIndex) => {
        const size = font * Array.from(text).length * (/[一-龥]/.test(text) ? 1 : 0.52)
        if (data.at(-1).line.width && data.at(-1).line.width + size > maxWidth)
          data.push({ line: { width: 0 }, fragments: [] })
        const row = data.at(-1)
        const startX = row.line.width
        row.fragments.push({ text, word: { text }, wordIndex, startX, endX: startX + size,
          isPrimaryFragment: true, fragmentIndexInWord: 0, wordGraphemeCount: Array.from(text).length })
        row.line.width += size + font * 0.28
      })
      const args = [data, font, font * 1.15, maxWidth, mode, 5178 + width * index, false, { width, height }]
      const { placements, fit } = buildWordPlacements(...args)
      assert.equal(placements.length, words.length)
      assert.deepEqual(buildWordPlacements(...args), { placements, fit })
      assert.ok(fit.scale > 0 && fit.scale <= 1)
      const boxes = []
      for (const p of placements) {
        const x = (p.x + p.width / 2 + fit.x) * fit.scale
        const y = (p.y - p.height * 0.42 + fit.y) * fit.scale
        const dx = p.width * p.scale * 1.23 * fit.scale / 2
        const dy = font * p.scale * 1.23 * fit.scale / 2
        assert.ok(Math.abs(x) + dx < width * 0.46 && Math.abs(y) + dy < height * 0.39)
        for (const r of boxes)
          assert.ok(Math.abs(x - r.x) >= dx + r.dx || Math.abs(y - r.y) >= dy + r.dy, phrase)
        boxes.push({ x, y, dx, dy })
      }
    }
  }
})

test('心象遇到超长片段时，直接按舞台大小缩放，其他词保留间距', () => {
  const fragments = ['Morning', 'light'].map((text, wordIndex) => ({
    text, word: { text }, wordIndex, startX: wordIndex * 250000, endX: wordIndex * 250000 + (wordIndex ? 320000 : 96),
    isPrimaryFragment: true, fragmentIndexInWord: 0, wordGraphemeCount: text.length
  }))
  const { placements, fit } = buildWordPlacements([{ line: { width: 570000 }, fragments }],
    32, 42, 300, 'chaotic', 5124, false, { width: 410, height: 240 })
  assert.equal(placements.length, 2)
  assert.ok(fit.scale > 0 && fit.scale < 0.01)
  for (const p of placements) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y))
})

test('群唱适应封面配色，深浅气泡和扫光经过时均保留至少 4.5 倍文字对比度', () => {
  const grays = Array.from({ length: 256 }, (_, i) => 'rgb(' + [i,i,i].join(',') + ')')
  const fills = ['#c8c7c6', '#998877', '#f5fbf2', '#088399', '#0e162a', '#362e6b', '#19875a', 'rgba(255,210,120,0.4)', ...grays]
  for (const fill of fills) {
    for (const preferred of ['#ffffff', '#0e162a', 'rgba(126,126,126,0.6)', '#ffbb66']) {
      const { textColor, backgroundColor, darkSweep } = bubbleInk(fill, preferred)
      assert.ok(getContrastRatio(textColor, backgroundColor) >= 4.5, [fill,preferred,textColor].join(' '))
      const highlight = mixColors(backgroundColor, darkSweep ? '#000000' : '#ffffff', 0.25)
      assert.ok(getContrastRatio(textColor, highlight) >= 4.5)
    }
  }
})

test('群唱保留清楚的主题文字色，只纠正看不清的组合', () => {
  assert.equal(bubbleInk('#141822','#ffeebb').textColor, 'rgba(255, 238, 187, 1)')
  assert.equal(bubbleInk('#c8c7c6','#ffffff').darkSweep, false)
  assert.equal(bubbleInk('#141822','#101316').darkSweep, true)
})

const glyph = (a, zoom) => projectCladdaghGlyph(a, Math.cos(a), zoom)

test('回环在放大位置扩展字距，正反方向对称，转弯时不会把笔画挤在同一点', () => {
  for (const zoom of [0, 0.65, 1, 1.5]) {
    for (let i = 0; i <= 360; i++) {
      const a = Math.PI * i / 360
      const pose = glyph(a, zoom)
      const mirrored = glyph(-a, zoom)
      assert.ok(Math.abs(pose.x + mirrored.x) < 1e-8)
      assert.equal(pose.scale, mirrored.scale)
      assert.ok(pose.scale >= 0 && pose.fade >= 0 && pose.fade <= 1)
      if (Math.abs(Math.cos(a)) < .17) assert.equal(pose.fade, 0)
      if (pose.fade > 0) {
        const slope = (glyph(a + 1e-5, zoom).x - glyph(a - 1e-5, zoom).x) / 2e-5
        assert.ok(Math.abs(pose.slope - slope) < 1e-4)
        assert.ok(pose.scale <= Math.abs(slope) * 1.03)
      }
    }
  }
})

test('回环焦点连续经过相邻宽字和窄字，画面保留间距', () => {
  for (const zoom of [0, .65, 1.5]) {
    for (const width of [.32, .63, 1.0]) {
      for (const next of [.32, .63, 1.0]) {
        for (let step = -80; step <= 50; step++) {
          const a = step / 100
          const first = glyph(a, zoom)
          const second = glyph(a + ((width + next) / 2 + .16) * .15, zoom)
          const distance = (second.x - first.x) / .15
          assert.ok(distance > (width * first.scale + next * second.scale) / 2,
            JSON.stringify({ a, width, next, zoom, distance }))
        }
      }
    }
  }
})

test('花火横排、弧线和斜排在强调单词之间保留原有空白', () => {
  const input = [...'we go'].map((char,i) => ({ char, word: i < 2 ? 0 : i === 2 ? 1 : 2,
    advance:char === ' ' ? .18 : .6, upright:false, blank:i===2 }))
  const words = [
    { start:0,end:2,blank:false,space:false,scale:1.4 },
    { start:2,end:3,blank:true,space:true,scale:.8 },
    { start:3,end:5,blank:false,space:false,scale:1.2 }
  ]
  for (const layout of ['center','left','right','arc','diagonal']) {
    const {glyphs} = layoutText(input, words, {
      layout, regionWidth:1120, regionHeight:610, fontPx:69, tilt:0, seed:'tape',
      tracking:.05, wordGap:.1, lineHeight:1.2, minAdvance:0, stairStep:0, padding:.14
    })
    assert.equal(glyphs[2].blank,true)
    assert.equal(glyphs[1].row,glyphs[3].row)
    assert.ok(glyphs[2].advance >= glyphs[1].size * .35)
  }
})
