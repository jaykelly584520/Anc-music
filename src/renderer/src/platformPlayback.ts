import type { AudioSpec, LrcLine, Track } from './types'

interface TimedLine {
  time: number
  text: string
  translation?: string
  words?: { time: number; duration: number; text: string }[]
}

/** 平台接口使用绝对毫秒。播放时钟、逐字动画和跳转均使用秒。 */
export function platformLines(lines: TimedLine[]): LrcLine[] {
  return lines.filter(l => Number.isFinite(l.time) && l.text?.trim()).map(l => {
    const words = l.words?.filter(w => Number.isFinite(w.time) && Number.isFinite(w.duration) && w.duration > 0)
      .map(w => ({ start: w.time / 1000, end: (w.time + w.duration) / 1000, text: w.text }))
    return {
      time: Math.max(0, l.time / 1000), text: l.text,
      translation: l.translation, words: words?.length ? words : undefined
    }
  }).sort((a, b) => a.time - b.time)
}

/** A missing start means read-only lyrics. A start of zero is a real anchor. */
export function validClipStart(start: unknown, fullDurationMs?: number): start is number {
  return typeof start === 'number' && Number.isFinite(start) && start >= 0 && start < 86_400_000 &&
    (!fullDurationMs || start < fullDurationMs)
}

/** Keep the phrase straddling the cut, without stacking all preceding phrases at time 0. */
export function rebaseLyrics(lines: LrcLine[], startMs: number): LrcLine[] {
  const cut = startMs / 1000
  if (!validClipStart(startMs)) return []
  if (!cut) return lines
  const index = lines.findIndex(l => l.time >= cut)
  let first = index < 0 ? lines.length : index
  const before = lines[first - 1]
  if (before && lines[first]?.time !== cut) {
    const last = before.words?.at(-1)?.end ?? before.endTime ?? (before.time + 6)
    if (last > cut) first--
  }
  return lines.slice(first).map(l => ({
    ...l, time: Math.max(0, l.time - cut),
    ...(l.endTime !== undefined && { endTime: Math.max(0, l.endTime - cut) }),
    words: l.words?.map(w => ({ ...w, start: Math.max(0, w.start - cut), end: Math.max(0, w.end - cut) }))
  }))
}

/** Keep the first catalog record separate through header, duration and seek updates. */
export function trackWithPlayback(track: Track, audioSpec: AudioSpec): Track {
  const listed = track.audioSpec
  const catalogSpec = track.catalogSpec ?? (listed && !listed.stream && !listed.preview ? listed : undefined)
  return catalogSpec ? { ...track, catalogSpec, audioSpec } : { ...track, audioSpec }
}

/** 切换到实际播放流时不继承曲库上限，更不能混用转码前的采样率和位深。 */
export function playingSpec(track: Track, spec: AudioSpec): AudioSpec {
  return {
    ...spec, stream: true, catalogOnly: false,
    fullDurationMs: spec.fullDurationMs || track.audioSpec?.fullDurationMs,
    preview: spec.preview ?? track.audioSpec?.preview ?? false
  }
}

/** 字节探测优先。转码后只沿用试听标记和原曲时长，避免 MP3 沿用原文件的 24bit。 */
export function probedSpec(track: Track, measured: AudioSpec): AudioSpec {
  const stream = track.audioSpec
  const name = (value?: string): string => String(value ?? '').trim().toUpperCase()
  const changed = (a?: string, b?: string): boolean => !!a && !!b && name(a) !== name(b)
  const mismatch = !stream?.stream || stream.catalogOnly ||
    changed(stream.format, measured.format) || changed(stream.codec, measured.codec) ||
    (!measured.format && !!measured.codec && /^(FLAC|WAV|ALAC|MP3)$/.test(name(stream.format)) &&
      changed(stream.format, measured.codec))
  const result = playingSpec(track, mismatch ? measured : { ...stream, ...measured })
  // A byte probe describes the current stream. A newly requested stream must supply its own anchor.
  if (result.preview && validClipStart(stream?.clipStartMs, result.fullDurationMs)) result.clipStartMs = stream.clipStartMs
  if (/^(MP3|AAC|OPUS|VORBIS)$/.test(name(result.codec || result.format))) delete result.bitDepth
  return result
}

export function lyricDuration(track: Track, durationMs: number): number {
  const spec = track.audioSpec
  if (!spec?.preview) return Math.round(durationMs / 1000)
  // 试听长度不参与原曲匹配。波点的曲目时长来自原曲，Apple 榜单可能只有片段长度。
  return Math.round((spec.fullDurationMs || (track.sourcePlatform === 'bodian' ? durationMs : 0)) / 1000)
}

/** Use the bytes of the actual stream and the duration from the audio element.
 * A container average is always marked approximate. Never overwrite an encoded rate. */
export function withStreamRate(spec: AudioSpec, seconds: number): AudioSpec {
  const total = spec.streamBytes
  if (!total || !Number.isSafeInteger(total) || total <= 0) return spec
  const duration = spec.streamDurationSec && Number.isFinite(spec.streamDurationSec) && spec.streamDurationSec > 0
    ? spec.streamDurationSec : seconds
  if (!Number.isFinite(duration) || duration <= 0) return spec
  const payload = spec.audioBytes && Number.isSafeInteger(spec.audioBytes) && spec.audioBytes > 0 && spec.audioBytes < total
    ? spec.audioBytes : total
  if (spec.bitRate && Number.isFinite(spec.bitRate) && spec.bitRate > 0 && !spec.estimatedBitRate) return spec
  const bitRate = Math.round(payload * 8 / duration)
  if (bitRate < 1000 || bitRate > 100_000_000 || bitRate === spec.bitRate) return spec
  return { ...spec, bitRate, estimatedBitRate: true }
}

/** The NAS can transcode. Keep source tags only when they describe the same format. */
export function nasStreamSpec(track: Track, measured: AudioSpec): AudioSpec {
  const base = track.audioSpec ?? {}
  const source = { ...track, audioSpec: { ...base, stream: true } }
  const result = probedSpec(source, measured)
  if (base.duration) result.duration = base.duration
  if (measured.streamBytes && measured.streamBytes !== base.streamBytes) {
    if (!measured.audioBytes) delete result.audioBytes
    if (!measured.streamDurationSec) delete result.streamDurationSec
  }
  // 飞牛提供的是文件标签。收到实际 FLAC 头时，排除之前由截断片段推算的伪码率。
  if (measured.format === 'FLAC' && measured.streamBytes && measured.streamDurationSec && !measured.bitRate) {
    delete result.bitRate
    delete result.estimatedBitRate
  }
  if (measured.bitRate) delete result.estimatedBitRate
  if (result.estimatedBitRate && result.streamBytes !== base.streamBytes) {
    delete result.bitRate
    delete result.estimatedBitRate
  }
  return result
}
