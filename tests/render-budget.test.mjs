import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { hdScale, limitedScale, createFrameBudget, previewRenderScale } from '../src/renderer/src/components/immersive/renderBudget.ts'

test('小预览按可见面积选着色器倍率，大预览保留原生像素', () => {
  assert.equal(previewRenderScale(0),1)
  for(const [zoom,scale] of [[.23,.5],[.5,.5],[.501,.75],[.75,.75],[.751,1],[1,1]]) {
    assert.equal(previewRenderScale(zoom),scale)
    assert.ok(scale>=zoom)
  }
})

function fixture() {
  const meter = createFrameBudget()
  let now = 0
  meter.frame(now)
  const forSeconds = (seconds, rate) => {
    for (let i=0; i<seconds*rate; i++) meter.frame(now += 1000/rate)
    return meter.level
  }
  return { meter, forSeconds, reset: () => meter.reset(now), stall: n => meter.frame(now+=n) }
}
test('高清模式计入系统缩放，原生四千像素屏全屏不再翻倍', () => {
  assert.equal(hdScale(1210,740,1.5),1.5)
  assert.equal(hdScale(1920,1080,2),1)
  assert.equal(hdScale(2560,1440,1.5),1)
  assert.equal(hdScale(3840,2160,1),1)
  assert.equal(hdScale(1920,1080,1),1.5)
  assert.equal(hdScale(0,0,1),1)
})
test('持续卡顿先收特效再降低分辨率，不覆盖手动省电档', () => {
  const {forSeconds} = fixture()
  assert.equal(forSeconds(1.8,25),0)
  assert.equal(forSeconds(1,25),1)
  assert.equal(limitedScale(1.5,1),1.5)
  assert.equal(forSeconds(5,25),2)
  assert.equal(limitedScale(1.5,2),1)
  assert.equal(forSeconds(5,25),3)
  assert.equal(limitedScale(1.5,3),.75)
  assert.equal(limitedScale(.5,3),.5)
  assert.equal(forSeconds(20,25),3)
})
test('快速切歌、拖动、后台静置和单次卡顿都不误降画质', () => {
  const {forSeconds, reset, stall} = fixture()
  for(let i=0;i<12;i++) { reset(); assert.equal(forSeconds(2.5,20),0) }
  stall(7000)
  assert.equal(forSeconds(10,60),0)
  stall(490)
  assert.equal(forSeconds(16,60),0)
  assert.equal(forSeconds(8,144),0)
})
test('稳定后逐档恢复，刚恢复就掉帧时延长观察期', () => {
  const {forSeconds}=fixture()
  assert.equal(forSeconds(3,24),1)
  assert.equal(forSeconds(8,60),1)
  assert.equal(forSeconds(7,60),0)
  assert.equal(forSeconds(6,25),1)
  assert.equal(forSeconds(18,60),1)
  assert.equal(forSeconds(10,60),0)
})
test('恢复过程保留逐档间隔并在最高档停止', () => {
  const {forSeconds}=fixture()
  assert.equal(forSeconds(16,20),3)
  assert.equal(forSeconds(14,60),2)
  assert.equal(forSeconds(15,60),1)
  assert.equal(forSeconds(18,60),0)
  assert.equal(forSeconds(30,60),0)
})
