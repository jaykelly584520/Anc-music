import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BANDS, Spectrum, binEdges } from '../src/renderer/src/components/motion/signals.ts'
import { continuousLine, followDuration, followFrames, followMode, nextFollow, restDot, springRemaining, sungEmphasis } from '../src/renderer/src/lyricMotion.ts'

const silent = { bass:0, vocal:0, treble:0, power:0 }
test('72 根频谱条在 44.1、48、96 kHz 下按相同的频率定位', () => {
  const model = new Spectrum()
  assert.equal(BANDS, 72)
  for (const rate of [44100,48000,96000]) {
    const step = rate/2048
    const cuts = binEdges(step,1024)
    assert.ok(Math.abs(cuts[0]*step-32)<.001 && Math.abs(cuts.at(-1)*step-16000)<.002)
    for (const hz of [240,880,2400,6400,13000]) {
      model.reset()
      const raw = new Uint8Array(1024)
      raw[Math.round(hz/step)]=246
      model.read(raw,step,silent,.08)
      const expected = Math.log(hz/32)/Math.log(16000/32)*BANDS
      const peak = model.bars.indexOf(Math.max(...model.bars))
      assert.ok(Math.abs(peak+.5-expected)<1.8, rate+' / '+hz+' Hz')
      assert.ok(model.bars[peak]>.18)
      assert.ok(model.bars.every((value,i)=>value<=model.peaks[i] && value>=0 && value<=1))
    }
  }
})

test('停播、无分析器和切歌没有假峰值，预览信号不会残留', () => {
  const model = new Spectrum()
  model.read(null,0,silent,.04)
  assert.ok(model.bars.every(v=>v===0))
  model.preview(1.8)
  assert.ok(model.bars.some(v=>v>.1))
  model.reset()
  assert.ok(model.peaks.every(v=>v===0))
  const raw = new Uint8Array(1024).fill(234)
  model.read(raw,44100/2048,{bass:220,power:222,treble:90,vocal:90},.03)
  const before=model.bars[15]
  assert.ok(model.transient>0 && before>.25)
  model.read(null,0,silent,.03)
  assert.ok(model.bars[15]<before && model.peaks[15]>model.bars[15])
  for(let i=0;i<100;i++)model.read(null,0,silent,.04)
  assert.ok(model.bars.every(v=>v<.0001) && model.peaks.every(v=>v===0))
  model.reset()
  assert.deepEqual([model.bass,model.air,model.voice,model.transient],[0,0,0,0])
})

test('仅连续播放的相邻行做跟随，暂停、跳转、回退和极短句直接定位', () => {
  assert.equal(continuousLine(2,3,4.9,5.06,true,true), true)
  for (const args of [[2,3,4.9,5.06,false,true],[2,3,4.9,5.06,true,false],
    [2,3,3,5,true,true],[3,2,4.9,4.7,true,true],[2,5,5,5.15,true,true],
    [null,0,0,.1,true,true],[0,1,4.9,4.6,true,true]])
    assert.equal(continuousLine(...args),false)
  assert.equal(followDuration('spring',.12),0)
  assert.equal(followDuration('fixed',5),0)
  assert.ok(followDuration('spring',.42)<420)
  assert.equal(followDuration('spring',Infinity),625)
  assert.equal(followDuration('glide',Infinity),460)
  assert.equal(followMode('other'),'spring')
  assert.equal(nextFollow(nextFollow(nextFollow('spring'))),'spring')
})

test('弹性换行收敛，长音增强，间奏在下一句前按顺序熄灭', () => {
  assert.deepEqual([springRemaining(0),springRemaining(1)],[1,0])
  assert.ok(springRemaining(.48)<0 && springRemaining(.48)>-.05)
  const frames=followFrames('spring',42)
  assert.equal(frames[0].translate,'0 42.000px')
  assert.equal(frames.at(-1).translate,'0 0.000px')
  assert.equal(followFrames('glide',42).length,2)
  assert.equal(sungEmphasis(.55,.08),0)
  assert.ok(sungEmphasis(.45,1)>.98 && sungEmphasis(.45,.28)<.4)
  assert.deepEqual([sungEmphasis(0,1),sungEmphasis(1,1)],[0,0])
  const values=[0,1,2].map(i=>restDot(1,.57,i))
  assert.ok(values[0]<values[1] && values[1]<values[2])
  for(const n of [0,1,2]) {
    assert.equal(restDot(3,0,n),0)
    for(let t=0;t<=200;t++) {
      const v=restDot(t/50,4-t/50,n)
      assert.ok(v>=0 && v<=1)
    }
  }
})
