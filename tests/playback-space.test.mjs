import test from 'node:test'
import assert from 'node:assert/strict'
import { watchPlaybackSpace } from '../src/renderer/src/playbackSpace.ts'

function setup() {
  const host = new EventTarget()
  let calls = 0
  const stop = watchPlaybackSpace(host, () => calls++)
  const send = (props = {}, name = 'keydown') => {
    const event = Object.assign(new Event(name,{cancelable:true}),props)
    host.dispatchEvent(event)
    return event.defaultPrevented
  }
  return { host, stop, send, calls: () => calls }
}

test('空格的字符、物理键码和旧键名都只切换一次，不会让页面翻页', () => {
  const { send, calls, stop } = setup()
  for (const values of [{key:' ',code:''},{key:' ',code:'Space'},{code:'Space'},{key:'Spacebar'}]) {
    assert.ok(send(values))
    assert.ok(send({...values,repeat:true}))
  }
  assert.equal(calls(),4)
  stop()
  assert.equal(send({key:' '}),false)
  assert.equal(calls(),4)
})

test('输入、组合键、滑块和键盘聚焦的按钮均保留空格原有语义', () => {
  const { host, send, calls, stop } = setup()
  for(const prop of ['isComposing','ctrlKey','metaKey','altKey','shiftKey'])
    assert.equal(send({key:' ',[prop]:true}),false)
  assert.equal(send({code:'KeyM'}),false)
  host.isContentEditable=true
  assert.equal(send({key:' '}),false)
  host.isContentEditable=false
  for(const part of ['input','textarea','select','slider','textbox','switch','button']) {
    host.closest = selector => selector.includes(part) ? host : null
    assert.equal(send({key:' '}),false)
  }
  assert.equal(calls(),0)
  stop()
})

test('点歌词跳转后空格恢复播放，不重复跳回同一句，Tab 聚焦仍可选句', () => {
  const { host, send, calls, stop } = setup()
  host.closest = selector => selector.includes('.lrc-line') || selector.startsWith('button,') ? host : null
  send({}, 'pointerdown')
  assert.equal(send({ code:'Space' }),true)
  assert.equal(calls(),1)
  send({key:'Tab'})
  assert.equal(send({ code:'Space' }),false)
  assert.equal(calls(),1)
  stop()
})

test('鼠标点击切歌后空格控制播放，键盘重新聚焦后空格激活按钮', () => {
  const { host, send, calls, stop } = setup()
  host.closest = selector => selector.includes('button') ? host : null
  send({},'pointerdown')
  assert.equal(send({key:' '}),true)
  assert.equal(calls(),1)
  send({},'focusout')
  assert.equal(send({key:' '}),false)
  assert.equal(calls(),1)
  send({},'pointerdown')
  send({key:'Tab',shiftKey:true})
  assert.equal(send({key:' '}),false)
  assert.equal(calls(),1)
  stop()
})
