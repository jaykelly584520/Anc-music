import {test} from 'node:test'
import assert from 'node:assert/strict'
import {applyIntensity} from '../src/renderer/stage/readingProfiles.js'

test('微调不会改写独立设置，切回默认时直接使用原始参数', () => {
  const original = Object.freeze({cameraIntensity:1, typographyMotion:.5, mgDensity:0, textureResolution:2, showOnlyText:true})
  const high = applyIntensity('sonnet',original,1.6)
  const low = applyIntensity('sonnet',original,.6)
  assert(high.cameraIntensity > 1 && low.cameraIntensity < 1)
  assert(high.typographyMotion > .5 && low.typographyMotion < .5)
  assert.equal(high.mgDensity,0)
  assert.equal(high.textureResolution,2)
  assert.equal(high.showOnlyText,true)
  assert.deepEqual(applyIntensity('sonnet',original,1.6),high)
  for (const value of [1, NaN, Infinity, undefined]) assert.equal(applyIntensity('sonnet',original,value),original)
  assert.equal(applyIntensity('unknown',original,.75),original)
})

test('微调保留每档的上下限，在相邻刻度也能改变实际参数', () => {
  const fields = {sonnet:'cameraIntensity',tempera:'glyphMotion',lumiere:'lightIntensity',hanabi:'spin',
    machi:'motionSpeed',nebbia:'warp',metaphor:'cameraMotion',cadenza:'motionAmount',fume:'glowIntensity',
    diorama:'motionAmount',classic:'breathingFloatMultiplier'}
  for (const [mode,key] of Object.entries(fields)) {
    const base = Object.freeze({[key]:1})
    const value = n => applyIntensity(mode,base,n)[key]
    assert(value(.99)<value(1) && value(1.01)>value(1),mode)
    assert.equal(value(2),value(100),mode)
    assert.equal(value(.4),value(-10),mode)
    assert.deepEqual(applyIntensity(mode,{},.8),{})
  }
  assert.equal(applyIntensity('nebbia',{warp:1.4},2).warp,1.5)
  assert.equal(applyIntensity('diorama',{motionAmount:.4},.4).motionAmount,.4)
  assert.equal(applyIntensity('lumiere',{lightIntensity:.3},.4).lightIntensity,.3)
})
