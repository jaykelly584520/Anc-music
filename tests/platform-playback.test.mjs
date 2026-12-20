import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { Readable } from 'node:stream'
import { readAudioSpec, observeAudio, tapAudio } from '../src/main/platforms/audioProbe.ts'
import { parseLrc, parseKrc } from '../src/main/platforms/api/lyric.ts'
import { platformLines, lyricDuration, playingSpec, probedSpec } from '../src/renderer/src/platformPlayback.ts'
import { lyricKeyword } from '../src/main/lyrics/normalize.ts'
import { platformSpec, toTrack } from '../src/renderer/src/platformLibrary.ts'
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.endsWith('.ts') && id.startsWith('.') && !id.endsWith('.ts')) id += '.ts'
    return next(id, ctx)
  }
})
const { qualityLabel, activeLineIndex, qualityIsHiRes, coverUrl } = await import('../src/renderer/src/utils.ts')
hooks.deregister()

test('网易云旧封面升级 HTTPS，内网图片走现有本机代理', () => {
  assert.equal(coverUrl(3456, 'http://p1.music.126.net/image.jpg'), 'https://p1.music.126.net/image.jpg')
  const url = new URL(coverUrl(3456, 'http://192.168.1.2:8080/cover?size=400'))
  assert.equal(url.host,'127.0.0.1:3456')
  assert.equal(url.searchParams.get('u'),'http://192.168.1.2:8080/cover?size=400')
})

test('跨平台歌词检索兼容简繁字，保留假名混排和英文原文', () => {
  assert.equal(lyricKeyword('擱淺 周杰倫'), '搁浅 周杰伦')
  assert.equal(lyricKeyword('風の歌'), '風の歌')
  assert.equal(lyricKeyword('Elevation'), 'Elevation')
})

test('真实 LRC 接口单位转换，换行、翻译和反向跳转', () => {
  const lines = platformLines(parseLrc('[00:01.50]甲\n[00:12.34]乙', '[00:12.34]B'))
  assert.equal(lines[1].translation, 'B')
  assert.equal(activeLineIndex(lines, 12.339), 0)
  assert.equal(activeLineIndex(lines, 12.34), 1)
  assert.equal(activeLineIndex(lines, 0), -1)
})
test('KRC 的字时间是绝对毫秒，不能重复累加行起点', () => {
  const [line] = platformLines(parseKrc('[9500,1500]<0,500,0>甲<500,1000,0>乙'))
  assert.equal(line.time, 9.5)
  assert.deepEqual(line.words[1], { text: '乙', start: 10, end: 11 })
})
test('实际流覆盖曲库音质上限，转码不会显示原音源位深', () => {
  const t = toTrack({ platform:'netease', id:'1', artist:'', duration:300000, format:'flac', sampleRate:96000, bitDepth:24, catalogOnly:true })
  assert.equal(qualityLabel(t),'最高 FLAC · 24bit/96kHz')
  assert.equal(qualityIsHiRes(t), false)
  const audioSpec = playingSpec(t,platformSpec({ format:'mp3', bitrate:320000, sampleRate:44100 },true))
  assert.equal(qualityLabel({audioSpec}),'MP3 · 320kbps · 44.1kHz')
  assert.equal(qualityLabel({audioSpec},true),'MP3 · 320kbps')
  assert.equal(qualityLabel({audioSpec:playingSpec(t,{format:'aac'})}),'AAC')
})
test('实际读到转码流时移除旧编码、位深和原采样率，保留试听上下文', () => {
  const t = {audioSpec:{stream:true, format:'flac',codec:'flac',bitDepth:24,sampleRate:96000,preview:true,fullDurationMs:220000}}
  const audioSpec = probedSpec(t,{format:'MP3',bitRate:320000})
  assert.equal(qualityLabel({audioSpec}),'MP3 · 320kbps · 试听')
  assert.equal(audioSpec.fullDurationMs,220000)
  assert.equal(qualityLabel({audioSpec:probedSpec(t,{codec:'AAC'})}), 'AAC · 试听')
  assert.equal(qualityLabel({audioSpec:probedSpec(t,{format:'FLAC',sampleRate:48000})}), 'FLAC · 24bit/48kHz · 试听')
  const old = {audioSpec:{stream:true,format:'m4a',codec:'alac',bitDepth:24,sampleRate:88200}}
  const aac = probedSpec(old,{format:'M4A',codec:'AAC',bitRate:96000})
  assert.equal(qualityLabel({audioSpec:aac}), 'M4A/AAC · 96kbps')
  assert.equal(qualityIsHiRes({audioSpec:aac}),false)
})
test('试听按完整曲长查词，不能用片段的 30 秒匹配', () => {
  const t = {sourcePlatform:'apple',audioSpec:{preview:true, format:'m4a',codec:'aac'}}
  assert.equal(lyricDuration(t,30000), 0)
  assert.equal(qualityLabel(t),'M4A/AAC · 试听')
  t.audioSpec.fullDurationMs = 218001
  assert.equal(lyricDuration(t,30000),218)
})
test('读取音频头得到声道和实际规格，经过观察的原流字节不变', async () => {
  const buf = Buffer.alloc(44 + 44100 * 4 * 2)
  buf.write('RIFF'); buf.writeUInt32LE(buf.length-8,4); buf.write('WAVEfmt ',8)
  buf.writeUInt32LE(16,16); buf.writeUInt16LE(1,20); buf.writeUInt16LE(2,22)
  buf.writeUInt32LE(44100,24); buf.writeUInt32LE(176400,28); buf.writeUInt16LE(4,32)
  buf.writeUInt16LE(16,34); buf.write('data',36); buf.writeUInt32LE(buf.length-44,40)
  const raw = await readAudioSpec(buf,buf.length,'audio/wav')
  assert.equal(raw.sampleRate,44100)
  assert.equal(raw.channels,2)
  const url = 'https://example.org/test'
  const src = Readable.from(buf)
  const result = new Promise(resolve => observeAudio(url,resolve))
  tapAudio(url,new Headers({'content-type':'audio/wav','content-length':String(buf.length)}),src)
  let length = 0
  for await (const part of src) length += part.length
  assert.equal(length,buf.length)
  const spec = await result
  assert.equal(spec.sampleRate,44100)
  assert.equal(spec.bitDepth,16)
})
