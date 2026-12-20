import { parseBuffer } from 'music-metadata'
import type { Readable } from 'node:stream'

type Spec = Record<string, string | number>
type Sink = (spec: Spec) => void
const watchers = new Map<string, Sink>()
const LIMIT = 192 * 1024

// 只观察已由主进程解析的本次播放流，不下载第二份音频，也不把链接发到日志。
export function observeAudio(url: string, sink: Sink): void {
  const key = new URL(url).href
  if (watchers.size >= 8) watchers.delete(watchers.keys().next().value!)
  watchers.set(key, sink)
  setTimeout(() => {
    if (watchers.get(key) === sink) watchers.delete(key)
  }, 45_000).unref()
}

// 流式 M4A 的 moov 在 mdat 之前。只传递完整的头部块，采样表已记录整首的帧数与字节数。
function metadataPrefix(bytes: Buffer): Buffer {
  if (bytes.toString('ascii', 4, 8) !== 'ftyp') return bytes
  for (let pos = 0; pos + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(pos)
    if (length < 8 || pos + length > bytes.length) break
    if (bytes.toString('ascii', pos + 4, pos + 8) === 'moov') return bytes.subarray(0, pos + length)
    pos += length
  }
  return bytes
}

// FLAC 的码率不是固定值。parseBuffer 只看到取样前缀时可能把它当作全曲，
// 用 STREAMINFO 的真实采样数及响应总长度计算平均码率，尽量扣除内嵌图片等标签。
function flacHeader(bytes: Buffer, size?: number): Spec | undefined {
  if (bytes.length < 42 || bytes.readUInt32BE(0) !== 0x664c6143 ||
      (bytes[4] & 127) !== 0 || bytes.readUIntBE(5, 3) !== 34) return
  const sampleRate = bytes.readUIntBE(18, 3) >>> 4
  const channels = ((bytes[20] >> 1) & 7) + 1
  const bitDepth = ((bytes.readUInt16BE(20) >> 4) & 31) + 1
  const samples = (bytes[21] & 15) * 0x100000000 + bytes.readUInt32BE(22)
  if (!sampleRate || bitDepth < 4) return
  const spec: Spec = { format: 'FLAC', sampleRate, channels, bitDepth }
  if (samples) spec.streamDurationSec = samples / sampleRate
  if (size && Number.isSafeInteger(size) && size > 42) {
    // 即使最后一块封面超过取样长度，只要块头完整仍能确定音频起点。
    for (let offset = 4; offset + 4 <= bytes.length;) {
      const tag = bytes[offset]
      if ((tag & 127) === 127) break
      offset += 4 + bytes.readUIntBE(offset + 1, 3)
      if (offset >= size) break
      if (tag & 128) {
        spec.audioBytes = size - offset
        break
      }
    }
  }
  return spec
}

export async function readAudioSpec(bytes: Buffer, size?: number, mimeType?: string): Promise<Spec> {
  const flac = flacHeader(bytes, size)
  if (flac) return flac
  const prefix = metadataPrefix(bytes)
  const { format: f } = await parseBuffer(prefix, { size: prefix === bytes ? size : prefix.length, mimeType }, { skipCovers: true, skipPostHeaders: true })
  const spec: Spec = {}
  const codec = f.codec || ''
  const container = f.container || ''
  if (/FLAC/i.test(codec)) spec.format = 'FLAC'
  else if (/layer (3|III)/i.test(codec)) spec.format = 'MP3'
  else if (/M4A|MP4|isom/i.test(container)) spec.format = 'M4A'
  else if (/WAVE/i.test(container)) spec.format = 'WAV'
  else if (/Ogg/i.test(container)) spec.format = 'OGG'
  if (/AAC|mp4a/i.test(codec)) spec.codec = 'AAC'
  else if (/ALAC|Apple Lossless/i.test(codec)) spec.codec = 'ALAC'
  else if (/Opus/i.test(codec)) spec.codec = 'OPUS'
  else if (/Vorbis/i.test(codec)) spec.codec = 'VORBIS'
  if (f.sampleRate && f.sampleRate > 0) spec.sampleRate = f.sampleRate
  if (f.numberOfChannels && f.numberOfChannels > 0) spec.channels = f.numberOfChannels
  if (f.bitsPerSample && /FLAC|ALAC|WAV|PCM|AIFF|Lossless/i.test(codec + container)) spec.bitDepth = f.bitsPerSample
  if (f.bitrate && f.bitrate > 1000 && Number.isFinite(f.bitrate) &&
      (spec.format !== 'FLAC' || size === bytes.length)) spec.bitRate = Math.round(f.bitrate)
  return spec
}

export function tapAudio(url: string, headers: Headers, stream: Readable): void {
  const send = watchers.get(url)
  const range = headers.get('content-range') || ''
  if (!send || (range && !/^bytes 0-/i.test(range))) return
  watchers.delete(url)
  tapStreamHeader(headers, stream, send)
}

/** A partial response's Content-Length counts just this chunk. Only use a validated total. */
export function audioStreamSize(headers: Headers, status: number): number | undefined {
  if (!/^(identity)?$/i.test(headers.get('content-encoding') || '')) return
  const range = headers.get('content-range')
  if (range) {
    const m = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(range.trim())
    if (!m || +m[1] > +m[2] || +m[2] >= +m[3] || !Number.isSafeInteger(+m[3])) return
    return +m[3]
  }
  const length = Number(headers.get('content-length'))
  return status === 200 && length > 0 && Number.isSafeInteger(length) ? length : undefined
}

/** Observe the initial response only. Preserve streaming, backpressure and all downstream bytes. */
export function tapStreamHeader(headers: Headers, stream: Readable, send: Sink, status = 200): void {
  const range = headers.get('content-range')
  if ((status === 206 || range) && !/^bytes 0-/i.test(range || '')) return
  const size = audioStreamSize(headers, status)
  const type = headers.get('content-type')?.split(';')[0]
  const chunks: Buffer[] = []
  let length = 0
  const finish = (): void => {
    stream.off('data', collect)
    stream.off('end', finish)
    stream.off('close', finish)
    if (!length) return
    const bytes = Buffer.concat(chunks, length)
    setImmediate(() => {
      void readAudioSpec(bytes, size, type).catch(() => ({})).then(spec => {
        if (size || Object.keys(spec).length) send(size ? { ...spec, streamBytes: size } : spec)
      }).catch(() => {})
    })
  }
  const collect = (chunk: Buffer): void => {
    const part = chunk.subarray(0, LIMIT - length)
    chunks.push(part)
    length += part.length
    if (length >= LIMIT || (chunks.length === 1 && flacHeader(part, size)?.audioBytes)) finish()
  }
  stream.on('data', collect)
  stream.once('end', finish)
  stream.once('close', finish)
}
