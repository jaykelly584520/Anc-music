import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { audioStreamSize, tapStreamHeader, readAudioSpec } from '../src/main/platforms/audioProbe.ts'
import { nasStreamSpec, withStreamRate, trackWithPlayback, playingSpec, probedSpec } from '../src/renderer/src/platformPlayback.ts'
import { effectQuality } from '../src/renderer/src/components/immersive/effectTransport.ts'
import {Readable} from 'node:stream'

test('播放探测多次更新仍可对照原始曲库标注，原曲规格不污染转码后的音质', () => {
  const original = {guid:'q', title:'q', audioSpec:{catalogOnly:true,format:'FLAC',sampleRate:96000,bitDepth:24}}
  const first = trackWithPlayback(original, playingSpec(original,{format:'m4a'}))
  const measured = trackWithPlayback(first, probedSpec(first,{format:'M4A',codec:'AAC',bitRate:96000}))
  assert.deepEqual(measured.catalogSpec,original.audioSpec)
  assert.equal(measured.audioSpec.sampleRate,undefined)
  assert.equal(measured.audioSpec.bitDepth,undefined)
  assert.equal(measured.audioSpec.catalogOnly,false)
  assert.equal(measured.audioSpec.codec,'AAC')
  for(const audioSpec of [{preview:true,format:'M4A'},{stream:true,format:'AAC'}]) {
    assert.equal(trackWithPlayback({...original,audioSpec},measured.audioSpec).catalogSpec,undefined)
  }
})

test('只取总长度，分片、压缩和未知长度不能冒充整曲', () => {
  const n = (h,status=206) => audioStreamSize(new Headers(h),status)
  assert.equal(n({'content-length':'1000'},200),1000)
  assert.equal(n({'content-length':'1000'}),undefined)
  assert.equal(n({'content-length':'1000','content-range':'bytes 0-999/4500000'}),4500000)
  assert.equal(n({'content-length':'1000','content-range':'bytes 0-999/*'}),undefined)
  assert.equal(n({'content-length':'1000','content-range':'bytes 1000-999/1000'}),undefined)
  assert.equal(n({'content-length':'1000','content-encoding':'gzip'},200),undefined)
})
test('原流规格优先，未知码率才使用来自真实音频的大小和时长', () => {
  const track = {audioSpec:{format:'flac',sampleRate:48000,bitDepth:24,duration:210}}
  const raw = nasStreamSpec(track,{streamBytes:25_000_000})
  assert.equal(withStreamRate(raw,NaN).bitRate,undefined)
  const estimated = withStreamRate(raw,200)
  assert.equal(effectQuality(estimated).name,'FLAC ≈1000 kbps')
  assert.equal(estimated.sampleRate,48000)
  assert.equal(withStreamRate(estimated,250).bitRate,800000)
  const real=nasStreamSpec({audioSpec:estimated},{format:'MP3',bitRate:320000})
  assert.equal(real.estimatedBitRate,undefined)
  assert.equal(real.bitDepth,undefined)
  assert.equal(withStreamRate(real,200).bitRate,320000)
  assert.equal(real.duration,210)
})
test('跳到文件中间不解析伪音频头，原流字节保持不变',async()=>{
  const source=Readable.from(Buffer.alloc(500,3))
  let called=false
  tapStreamHeader(new Headers({'content-range':'bytes 500-999/1000'}),source,()=>{called=true},206)
  let count=0
  for await (const chunk of source) count+=chunk.length
  assert.equal(count,500)
  assert.equal(called,false)
})

function flacStart(samples = 44100 * 200) {
  const header = Buffer.alloc(48)
  header.write('fLaC')
  header.writeUIntBE(34,5,3)
  header.writeBigUInt64BE((44100n<<44n) | (1n<<41n) | (15n<<36n) | BigInt(samples), 18)
  // 图片即使很大，最后一块也可从头部计算出总长度。
  header[42] = 0x80 | 6
  header.writeUIntBE(500000 - 46,43,3)
  return header
}
test('FLAC 只读前缀也能按真实采样数计算码率，排除大封面，保留 36 位采样数',async()=>{
  const header = flacStart()
  const raw = await readAudioSpec(header,25_500_000,'audio/flac')
  assert.deepEqual(raw,{format:'FLAC',channels:2,sampleRate:44100,bitDepth:16,streamDurationSec:200,audioBytes:25_000_000})
  const full = nasStreamSpec({audioSpec:{format:'FLAC',bitRate:1092}}, {...raw,streamBytes:25_500_000})
  assert.equal(effectQuality(withStreamRate(full,NaN)).name,'FLAC ≈1000 kbps')
  assert.equal(withStreamRate(raw,200).bitRate,undefined)
  const big = await readAudioSpec(flacStart(2**33+44_100))
  assert.equal(big.streamDurationSec,(2**33+44_100)/44100)
  const unknown = await readAudioSpec(flacStart(0),1024)
  assert.equal(unknown.streamDurationSec,undefined)
  assert.equal(unknown.audioBytes,undefined)
})
test('首个分片被播放器取消时仍可使用完整 FLAC 头，重复关闭只回调一次',async()=>{
  const source = new Readable({read(){}})
  const result=[]
  tapStreamHeader(new Headers({'content-range':'bytes 0-25499999/25500000'}),source,s=>result.push(s),206)
  const prefix=flacStart()
  source.push(prefix.subarray(0,10))
  source.push(prefix.subarray(10))
  await new Promise(r=>setImmediate(r))
  source.destroy()
  await new Promise(r=>source.once('close',r))
  await new Promise(r=>setImmediate(r))
  assert.equal(result.length,1)
  assert.equal(result[0].streamBytes,25500000)
  assert.equal(result[0].audioBytes,25000000)
})
