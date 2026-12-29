import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasDistinctTranslation, presentLyricLines } from '../src/renderer/src/lyricPresentation.ts'

test('原译互换保留句级时间、回退缺失译文，并且不修改缓存原文', () => {
  const source = Object.freeze([
    Object.freeze({ time: 2, endTime: 6, text: 'A quiet room', translation: '  安静的房间  ',
      words: Object.freeze([Object.freeze({ start: 2, end: 5.6, text: 'A quiet room' })]) }),
    Object.freeze({ time: 8, text: 'No translation' }),
    Object.freeze({ time: 12, text: 'Blank translation', translation: ' \n ' }),
    Object.freeze({ time: 16, text: ' 同一句 ', translation: '同一句' })
  ])
  const view = presentLyricLines(source, true)
  assert.notEqual(view, source)
  assert.deepEqual(view[0], { time: 2, endTime: 5.6, text: '安静的房间', translation: 'A quiet room', words: undefined })
  assert.equal(view[1], source[1])
  assert.equal(view[2], source[2])
  assert.equal(view[3], source[3])
  assert.equal(source[0].text, 'A quiet room')
  assert.equal(source[0].words[0].text, 'A quiet room')
  assert.equal(presentLyricLines(source, false), source)
  assert.deepEqual(presentLyricLines(source, true), view)
})

test('仅有逐字时间的歌词保留原句结束时间，不把原文字词喂给译文', () => {
  const [view] = presentLyricLines([{ time: 3, text: 'Light above', translation: '头顶的光',
    words: [{ start: 3, end: 4.2, text: 'Light' }, { start: 4.8, end: 6.4, text: 'above' }] }], true)
  assert.equal(view.time, 3)
  assert.equal(view.endTime, 6.4)
  assert.equal(view.words, undefined)
  assert.equal(view.text, '头顶的光')
  assert.equal(view.translation, 'Light above')
})

test('没有有效译文时保持原数组和原行，空数组也可直接使用', () => {
  const source = [{ time: 0, text: 'Opening' }, { time: 4, text: 'Same', translation: 'Same' }]
  assert.equal(presentLyricLines(source, true), source)
  assert.equal(hasDistinctTranslation(source[1]), false)
  assert.equal(hasDistinctTranslation({ time: 0, text: 'A', translation: '\t' }), false)
  const empty = []
  assert.equal(presentLyricLines(empty, true), empty)
})

test('互换保留原文真正的拖音结束时间，不采用较短的句级估计', () => {
  const original = { time: 2, endTime: 3, text: 'Light above', translation: '头顶的光',
    words: [{ start: 2, end: 3, text: 'Light' }, { start: 3, end: 8, text: 'above' }] }
  const [view] = presentLyricLines([original], true)
  assert.equal(view.endTime, 8)
  assert.equal(view.words, undefined)
  assert.equal(original.endTime, 3)
})

test('无效逐字信息不能成为译文的句末时间', () => {
  const original = { time: 2, endTime: 6, text: 'Quiet room', translation: '安静的房间',
    words: [{ start: 2, end: 9000, text: 'Wrong words' }] }
  assert.equal(presentLyricLines([original], true)[0].endTime, 6)
  for (const endTime of [undefined, NaN, 1]) {
    assert.equal(presentLyricLines([{ ...original, endTime }], true)[0].endTime, undefined)
  }
})

test('只有译文的行可展示且源行保持可互换，返回原文不丢内容', () => {
  const source = [{ time: 2, text: '', translation: '安静的房间' }]
  const [view] = presentLyricLines(source, true)
  assert.equal(view.text, '安静的房间')
  assert.equal(view.translation, '')
  assert.equal(view.time, 2)
  assert.equal(source.some(hasDistinctTranslation), true)
  assert.equal(presentLyricLines(source, false), source)
  assert.equal(source[0].translation, '安静的房间')
})
