import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCharTimings, characters } from '../src/renderer/src/components/immersive/styles/52hz/charTimings.mjs'
import { layoutLine } from '../src/renderer/src/components/immersive/styles/52hz/lineLayout.mjs'
import { createLyricText } from '../src/renderer/src/components/immersive/styles/52hz/lyricText.mjs'

test('年轮首次暂停、倒退换句与连续换句均保留且只保留一个可见字层', () => {
  const layers = new Set()
  const layer = { addChild: child => layers.add(child) }
  class Container { destroy() { assert.equal(layers.delete(this), true) } }
  const text = createLyricText({Container}, layer)
  const layout = {glyphs:[]}
  for (const [i,t] of [[0,0],[2,3],[1,1],[2,3],[3,3.05]]) {
    const line = {fullText:'歌', words:[], startTime:t, endTime:t+.05}
    text.show(line,i,layout,{},1,t)
    text.update(t,false)
    assert.equal(text.lineIndex,i)
    assert.equal(layers.size,1)
    assert.ok([...layers][0].alpha >= .8)
    text.restart(t)
    text.update(t,false)
    assert.ok([...layers][0].alpha >= .99)
  }
  text.destroy()
  assert.equal(layers.size,0)
})

test('年轮组合音标和表情的分字与时间索引保持一致，保留中间停顿', () => {
  const fullText = 'e\u0301 🎤️ 星'
  assert.deepEqual(characters(fullText),['e\u0301',' ','🎤️',' ','星'])
  const t = buildCharTimings({fullText, startTime:1, endTime:6, words:[
    {text:'e\u0301',startTime:1,endTime:1.5},
    {text:'🎤️',startTime:2,endTime:3},
    {text:'星',startTime:5,endTime:6}
  ]})
  assert.deepEqual(t,[{start:1,end:1.5},null,{start:2,end:3},null,{start:5,end:6}])
})

test('年轮在窄屏、大屏和不同字号下不把中文标点挤到下一行行首', () => {
  const font = {family:'sans-serif',weight:500}
  const context = {font:'',measureText() { return {width: Number(this.font.match(/([\d.]+)px/)[1])} }}
  const before = globalThis.document
  globalThis.document = {createElement: () => ({getContext: () => context})}
  try {
    for (const [w,h] of [[880,550],[1120,696],[1536,864]]) for (const scale of [.8,1,1.3]) {
      const text = '白色的云沿着海岸缓缓升起，一直飘到遥远的山谷深处。'
      const { glyphs, size } = layoutLine(text,font,w,h,scale)
      assert.equal(glyphs.length,characters(text).length)
      const rows = []
      for (const [i,g] of glyphs.entries()) {
        if (!i || g.y - glyphs[i-1].y > size * .8) rows.push(0)
        rows[rows.length-1]++
        assert.ok(g.x>0 && g.x<w && g.y>0 && g.y<h)
        if ('，。'.includes(g.char)) assert.ok(g.x > glyphs[i-1].x)
      }
      assert.ok(Math.min(...rows) >= 3, 'long lines should not end in orphaned glyphs')
      assert.ok(rows.length <= 3)
    }
  } finally {
    if (before === undefined) delete globalThis.document
    else globalThis.document = before
  }
})
