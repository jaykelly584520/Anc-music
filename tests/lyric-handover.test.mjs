import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideSongCommit, getLyricsSignature } from '../vendor/folia-0.8.4/src/components/visualizer/songHandover.ts'

const line = (text, startTime) => ({
  startTime, endTime:startTime + 2, fullText:text,
  words:[{ text, startTime, endTime:startTime + 1.7 }]
})
const before = [line('灯光落下来', 3), line('还有一盏灯', 8)]
function decide(after, seed = 7, previous = before, isCommittedInstrumental = false) {
  return decideSongCommit({
    seed, committedSeed:7, lyricsSignature:getLyricsSignature(after),
    committedSignature:getLyricsSignature(previous), isCommittedInstrumental
  })
}

test('特效舞台识别同词异曲和同曲更新，不靠首句与行数推断', () => {
  assert.equal(decide(structuredClone(before)).action, 'idle')
  assert.equal(decide(before, 8).action, 'commit')
  assert.equal(decide([before[0], line('还有一扇窗', 8)]).action, 'commit')
  assert.equal(decide([before[0], line('还有一盏灯', 8.3)]).action, 'commit')
  assert.equal(decide([before[0], {...before[1], translation:'另一行'}]).action, 'commit')
})

test('仅逐字时间变化也刷新特效，包含逐字源补齐和偏移', () => {
  const words = structuredClone(before)
  words[1].words[0].endTime -= .24
  assert.equal(decide(words).action, 'commit')
  assert.equal(decide(before.map(l => line(l.fullText, l.startTime + .4))).action, 'commit')
  assert.equal(decide(before, 7, [], true).action, 'commit')
})

test('切到暂无歌词的新歌时清除上一首，再等待歌词或纯音乐确认', () => {
  assert.deepEqual(decide([], 8), { action:'commit', isInstrumental:false })
  assert.deepEqual(decide([], 7), { action:'commit', isInstrumental:false })
  assert.equal(decide([], 7, []).action, 'watch')
  assert.equal(decide([], 7, [], true).action, 'idle')
  assert.equal(decide(before, 7, []).action, 'commit')
})
