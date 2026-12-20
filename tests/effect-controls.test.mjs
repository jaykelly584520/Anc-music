import test from 'node:test'
import assert from 'node:assert/strict'
import { effectQuality, watchEffectIdle } from '../src/renderer/src/components/immersive/effectTransport.ts'
import { modes, modeHint } from '../src/renderer/src/playModes.ts'

test('三个播放器共用一个模式键，提示同时说明当前模式与下一模式', () => {
  let mode = 'order'
  const seen = []
  for (let i=0; i<4; i++) {
    seen.push(modes[mode].name)
    assert.equal(modeHint(mode), modes[mode].name+' · 点击切换为'+modes[modes[mode].next].name)
    mode = modes[mode].next
  }
  assert.equal(mode, 'order')
  assert.deepEqual(seen, ['顺序播放','列表循环','单曲循环','随机播放'])
})

test('特效播放条在无损曲目也显示码率，保留小数采样率及试听标识', () => {
  const flac = effectQuality({format:'flac',codec:'FLAC',bitDepth:24,bitRate:1445900,sampleRate:88200})
  assert.equal(flac.name,'FLAC 1446 kbps')
  assert.equal(flac.detail,'24 bit / 88.2 kHz')
  const aac = effectQuality({format:'m4a',codec:'aac',bitRate:271001,sampleRate:44100,preview:true})
  assert.equal(aac.name,'试听 M4A/AAC')
  assert.equal(aac.detail,'271 kbps · 44.1 kHz')
  assert.equal(effectQuality({format:'mp3',bitRate:320000,sampleRate:48000}).name,'MP3 320 kbps')
  assert.equal(effectQuality({format:'flac',catalogOnly:true}).name,'最高 FLAC')
  assert.equal(effectQuality({bitRate:NaN,sampleRate:-1}),null)
  assert.equal(effectQuality(),null)
  assert.equal(effectQuality({preview:true}).name,'试听')
})

test('窄播放条只露出编码和来源，数值保留在详情内', () => {
  const original = effectQuality({ format:'flac', sampleRate:44100, bitDepth:16, bitRate:962000, estimatedBitRate:true })
  assert.equal(original.short, 'FLAC')
  assert.equal(original.name, 'FLAC ≈962 kbps')
  assert.equal(original.detail, '16 bit / 44.1 kHz')
  assert.equal(effectQuality({format:'M4A',codec:'aac',preview:true}).short, 'AAC 试听')
  assert.equal(effectQuality({format:'m4a',codec:'alac',catalogOnly:true}).short, 'ALAC 最高')
  assert.equal(effectQuality({format:'DSF',codec:'dsd_lsbf'}).short, 'DSD')
  assert.equal(effectQuality({format:'audio/x-flac',codec:'Free Lossless Audio Codec'}).short, 'FLAC')
  assert.equal(effectQuality({format:'WAV',codec:'pcm_s24le'}).short, 'PCM')
  assert.equal(effectQuality({codec:'VeryLongCodecName',preview:true}).short, '试听')
  assert.equal(effectQuality({bitRate:192000}).short, '音质')
  assert.equal(effectQuality({preview:true}).short, '试听')
})

function clock() {
  let now=0, id=0
  const timers=new Map()
  const host=Object.assign(new EventTarget(),{
    setTimeout(fn,delta) { timers.set(++id,{time:now+delta,fn});return id },
    clearTimeout(index) { timers.delete(index) }
  })
  function advance(ms) {
    now+=ms
    for(const [token,{time,fn}] of timers) if(time<=now) {
      timers.delete(token)
      fn()
    }
  }
  return {host,advance,timers}
}

test('控制条静止 5 秒完全隐藏，鼠标移动立即恢复，退出清理计时器', () => {
  const {host,advance,timers}=clock()
  const changes=[]
  const end=watchEffectIdle(host,hidden=>changes.push(hidden))
  advance(4999)
  assert.deepEqual(changes,[])
  host.dispatchEvent(new Event('pointermove'))
  advance(4999)
  assert.deepEqual(changes,[])
  advance(1)
  assert.deepEqual(changes,[true])
  host.dispatchEvent(new Event('pointermove'))
  assert.deepEqual(changes,[true,false])
  advance(5000)
  host.dispatchEvent(new Event('keydown'))
  assert.deepEqual(changes,[true,false,true,false])
  end()
  assert.equal(timers.size,0)
  host.dispatchEvent(new Event('pointermove'))
  advance(6000)
  assert.deepEqual(changes,[true,false,true,false])
})

test('拖动播放条期间不隐藏，松手、取消、窗口失焦会恢复倒计时', () => {
  const {host,advance}=clock()
  const changes=[]
  const end=watchEffectIdle(host,hidden=>changes.push(hidden))
  const previous=globalThis.Element
  globalThis.Element=EventTarget
  try {
    // In this fixture host is the pointer target as well as the event listener.
    host.closest=s=>s==='.imm-dock'
    for (const event of ['pointerup','pointercancel','blur']) {
      const input=type=>host.dispatchEvent(Object.assign(new Event(type),{pointerId:7,isPrimary:true,button:0}))
      input('pointerdown')
      advance(7000)
      assert.notEqual(changes.at(-1),true)
      input(event)
      advance(4999)
      assert.notEqual(changes.at(-1),true)
      advance(1)
      assert.equal(changes.at(-1),true)
    }
  } finally {
    end()
    if (previous===undefined) delete globalThis.Element
    else globalThis.Element=previous
  }
})
