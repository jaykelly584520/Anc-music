import test from 'node:test'
import assert from 'node:assert/strict'
import { dioramaRows, dioramaReadingScale } from '../vendor/folia-0.8.4/src/components/visualizer/diorama/dioramaReading.ts'

function slots(words, gap=0, size=10) {
  let left=0
  return words.map(text=>{
    const right=left+Array.from(text).length*size
    const slot={text,left,right}
    left=right+gap
    return slot
  })
}

test('镜台保留短句，英文长句和中英文混排在词边界拆行', () => {
  assert.equal(dioramaRows(slots(['听','见','你']),10,1.5).length,1)
  for (const input of [
    slots('All the windows open slowly as the early morning sky turns blue'.split(' '),2,5),
    slots(['风','吹','过','the','windows','in','a','quiet','room','。'],1,7)
  ]) {
    const rows=dioramaRows(input,10,1.55)
    assert.equal(rows.length,2)
    assert.deepEqual(rows.flatMap(r => input.slice(r.start,r.end)),input)
    assert.ok(rows.every(r=>r.width>0&&!/^[，。？！]/.test(input[r.start].text)))
  }
})
test('镜台窄屏不会把标点甩到行首，长段落最多四行', () => {
  const input=slots(Array.from('白色的云沿着海岸缓缓升起，一直飘到遥远的山谷深处'))
  for(const ratio of [.75,1,1.6,1.9]){
    const rows=dioramaRows(input,10,ratio)
    assert.equal(rows.at(-1).end,input.length)
    for(const r of rows) assert.notEqual(input[r.start].text,'，')
  }
  assert.equal(dioramaRows(slots(Array.from('山河'.repeat(120))),10,1).length,4)
  assert.deepEqual(dioramaRows([],10,1),[])
})
test('镜台远近镜头的长句投影受限，避免换句瞬间缩成一条细线或撑出画面', () => {
  for(const width of [3,9,15,26]) for(const z of [.6,.9,1,1.75,2.8]){
    const span=8
    const rendered=width*dioramaReadingScale(width,span,z,.82,1)/z
    assert.ok(rendered/span<=.761)
    assert.ok(rendered>=Math.min(.5*width,span*.7)-1e-5)
  }
})

test('音节不是分词边界，字距和换行均不打断英文单词', () => {
  const chunks = ['Let','the','light','in','you','sh','ine','like','never','before','.']
  const input = slots(chunks,1.4,6)
  for (let i=0;i<input.length;i++) input[i].spaceBefore = ![6,10].includes(i)
  for(const ratio of [.8,1,1.4,1.6,1.9]) {
    const rows=dioramaRows(input,10,ratio)
    assert.ok(rows.length>=2)
    assert.equal(rows.at(-1).end,chunks.length)
    assert.ok(rows.every(row=>row.start<row.end && ![6,10].includes(row.start)))
  }
  const split = slots(Array.from('extraordinary'),1.5,10)
  assert.equal(dioramaRows(split.map(row=>({...row,spaceBefore:false})),10,1).length,1)
})
