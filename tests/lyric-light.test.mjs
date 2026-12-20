import test from 'node:test'
import assert from 'node:assert/strict'
import { lyricLight, stickToPrevious } from '../src/renderer/src/lyricLight.ts'
import { creditRoute } from '../src/renderer/src/trackDestination.ts'

test('逐字光晕随音频时间淡入和淡出，暂停、反向拖动不改变亮度', () => {
  const sample = t => lyricLight(t, 2, 2.8)
  assert.equal(sample(1.9),0)
  assert.equal(sample(2),0)
  assert.ok(sample(2.04)>.49 && sample(2.04)<.51)
  assert.equal(sample(2.38),1)
  assert.equal(sample(2.8),1)
  assert.ok(Math.abs(sample(2.88)-.5)<1e-6)
  assert.equal(sample(3),0)
  assert.equal(sample(2.38),1)
  assert.equal(lyricLight(2.111,2,2),0)
  assert.ok(lyricLight(2.02,2,2.04)<.35)
})
test('普通歌词按音节着色，换行时保留英文词和中文标点',()=>{
  for(const [a,b] of [['sh','ine'],["don","’t"],['“','夏'],['风','，'],['sky','.']]) assert.equal(stickToPrevious(a,b),true)
  for(const [a,b] of [['风','来'],['I ','wish'],['one',' two'],['夏','wind'],[' ','!']]) assert.equal(stickToPrevious(a,b),false)
})
test('飞牛真实标识可直接进入歌手与专辑页，不把名称误作标识',()=>{
  const t={guid:'nas'}
  for(const kind of ['artist','album']){
    assert.deepEqual(creditRoute(t,'fnos',kind,'name','n-id'),{name:kind,guid:'n-id'})
    assert.deepEqual(creditRoute(t,'fnos',kind,'name'),{name:'search',q:'name',tab:kind+'s'})
  }
  assert.equal(creditRoute(t,'netease','artist','private','n-id'),null)
  assert.equal(creditRoute(t,'fnos','artist','未知艺人'),null)
})
test('在线音源按标识或名称跳转，跨源或本地标签不传出',()=>{
  const soda = {guid:'pl:qishui:t:3'}
  const qq = {guid:'pl:qq:t:8'}
  assert.deepEqual(creditRoute(soda,'qishui','artist','甲','pl:qishui:r:10'),{name:'artist',guid:'pl:qishui:r:10'})
  assert.deepEqual(creditRoute(soda,'qishui','album','乙','pl:qishui:a:8'),{name:'search',q:'乙',tab:'tracks'})
  assert.deepEqual(creditRoute(qq,'qq','album','丙','pl:qq:a:453'),{name:'album',guid:'pl:qq:a:453'})
  assert.deepEqual(creditRoute(qq,'qq','artist','甲','pl-ar-0-someone'),{name:'search',q:'甲',tab:'tracks'})
  assert.equal(creditRoute(soda,'qq','artist','test','pl:qishui:r:10'),null)
  assert.deepEqual(creditRoute({guid:'local:song'},'qq','album',' 余光 '),{name:'local',filter:{kind:'album',label:'余光'}})
})
