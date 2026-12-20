import { registerHooks } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const hook = registerHooks({
  resolve(name, ctx, next) {
    if (name.startsWith('.') && ctx.parentURL?.includes('/vendor/folia-0.8.4/') && !name.endsWith('.ts')) return next(name + '.ts', ctx)
    return next(name, ctx)
  }
})
const { buildNebbiaLines } = await import('../vendor/folia-0.8.4/src/components/visualizer/nebbia/nebbiaChars.ts')
const { layoutNebbiaSong } = await import('../vendor/folia-0.8.4/src/components/visualizer/nebbia/nebbiaLayout.ts')
const { advanceOf } = await import('../vendor/folia-0.8.4/src/components/visualizer/nebbia/nebbiaBlocks.ts')
const { getLineRenderEndTime } = await import('../vendor/folia-0.8.4/src/utils/lyrics/renderHints.ts')
hook.deregister()

const w = (text, startTime, endTime) => ({ text, startTime, endTime })
const verse = words => ({
  fullText: words.map(x => x.text).join(' '), words, startTime: words[0].startTime, endTime: words.at(-1).endTime
})
const held = verse([w('Hold',24,24.6), w('the',24.6,24.9), w('light',24.9,28.8)])

test('雾笺只压缩拖长词内的笔画时间，保留词首、演唱时长和涂鸦时间', () => {
  const [line] = buildNebbiaLines([held], 0, 1, ['cloud'])
  const chars = line.chars.slice(9,14)
  assert.equal(chars.map(c=>c.ch).join(''), 'light')
  assert.equal(line.end, getLineRenderEndTime(held))
  assert.ok(line.end >= held.endTime)
  assert.equal(chars[0].ink.t, 24.9)
  assert.equal(chars.at(-1).t + chars.at(-1).d, 28.8)
  assert.ok(chars.at(-1).ink.t + chars.at(-1).ink.d <= 25.3)
  for (let i=1;i<chars.length;i++) assert.ok(chars[i].ink.t > chars[i-1].ink.t)
  assert.ok(Math.abs(line.chars.at(-1).t - 28.88) < 1e-9)
  assert.equal(line.chars[4].ink, undefined)
  assert.equal(line.chars[4].ch, ' ')
  const [faster] = buildNebbiaLines([held], 0, 0, [], 1.35)
  assert.ok(faster.chars[13].ink.t < chars.at(-1).ink.t)
  assert.equal(faster.chars[13].t, chars.at(-1).t)
})

test('雾笺保留短词、独立音节、中文、韩文和未分词歌词的时标', () => {
  const words = [w('Go',1,1.12), { ...w('morning',1.14,4), syllables:[w('morn',1.14,2), w('ing',2.6,4)] }, w('听风',4,9), w('안녕',9,12)]
  const [line, plain] = buildNebbiaLines([verse(words),{fullText:'Hold on',startTime:13,endTime:18,words:[]}],0,0,[])
  assert.ok([...line.chars,...plain.chars].every(c=>!c.ink))
  assert.equal(line.chars[7].t, 2.6)
  assert.equal(advanceOf('안'), 1)
  assert.equal(advanceOf('𠮷'), 1)
})

test('雾笺默认横排英文，多次换句、窄窗口和宽窗口保持可读方向', () => {
  const rows = Array.from({length:10}, (_,i)=>verse(held.words.map(({text,startTime,endTime}) => w(text,startTime+i*5,endTime+i*5))))
  const source = buildNebbiaLines(rows, 'same', 0, [])
  for (const [W,H] of [[680,540],[1283,843],[1600,690]]) {
    const result = layoutNebbiaSong(source, {W,H,jitter:1,fontScale:1,layouts:['ribbon','lines2','lines3','cross','pillar','header','badge','columns','orbit'],
      visibleUntil: i=>source[i].end+2, fogAt: i=>source[i].end })
    for (const row of result) for (const p of row) {
      assert.ok(Math.abs(p.rot)<.09)
      assert.ok(p.x>0 && p.x<W && p.y>0 && p.y<H && p.s>0)
    }
  }
})
