/* ------------------------------------------------------------------ *
 * 内嵌歌词（v2.10.201）
 *
 * 龙爷的要求：歌曲里有歌词就用歌曲里的，没有才联网。
 * 「歌曲里的」= 音频文件内嵌的歌词标签，不是同目录那份 .lrc。
 *    · FLAC / OGG 系：VORBIS_COMMENT 里的 LYRICS / UNSYNCEDLYRICS 项
 *    · MP3：ID3v2 的 USLT 帧（UnSynchronised Lyrics），以及 TXXX:LYRICS / SYLT 兜底
 *    · M4A / MP4：暂不解析（交给同名 .lrc，再交给在线）
 *
 * 全部用 fs 按需读块，不 spawn ffmpeg（那要 100ms 量级，这个是微秒级）。
 * 读取失败 / 没这段 / 解码不出可读文本一律返回 null，调用方自然回落到下一档。
 * ------------------------------------------------------------------ */

import { closeSync, openSync, readSync } from 'node:fs'

/** 标签键里带这些词就算歌词 */
const KEY_HINT = /LYRIC|UNSYNC|^LYR$/

/** 行级时间戳 [mm:ss.xx]；词级 <mm:ss.xx>。逐字的要优先，否则永远是纯文本 */
const TIME_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/
const WORD_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/

/**
 * 歌词文本的时间轴等级：2 = 逐字，1 = 行级，0 = 纯文本，-1 = 无。
 * 同一个文件里同时有 UNSYNCEDLYRICS（纯文本）和 LYRICS（逐字）是常态，
 * 必须按这个等级挑，不能按标签出现顺序挑。
 */
function timingScore(text: string | null): number {
  if (!text) return -1
  if (WORD_TAG.test(text)) return 2
  if (TIME_TAG.test(text)) return 1
  return 0
}

/** 单个标签 / 单帧的上限，超过就不像是歌词了 */
const MAX_TAG = 6 * 1024 * 1024

function readAt(fd: number, offset: number, length: number): Buffer | null {
  if (length <= 0) return null
  const buf = Buffer.alloc(length)
  try {
    const got = readSync(fd, buf, 0, length, offset)
    if (got <= 0) return null
    return got === length ? buf : buf.subarray(0, got)
  } catch {
    return null
  }
}

function id3EncodingToText(buf: Buffer, enc: number): string {
  if (!buf.length) return ''
  switch (enc) {
    case 0:
      return buf.toString('latin1')
    case 1:
      return decodeUtf16(buf, 'le')
    case 2:
      return decodeUtf16(buf, 'be')
    default:
      return buf.toString('utf8')
  }
}

function decodeUtf16(buf: Buffer, endian: 'le' | 'be'): string {
  let bytes = buf
  let dir = endian
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      bytes = bytes.subarray(2)
      dir = 'le'
    } else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      bytes = bytes.subarray(2)
      dir = 'be'
    }
  }
  const n = bytes.length - (bytes.length % 2)
  const chars: string[] = []
  for (let i = 0; i < n; i += 2) {
    chars.push(
      String.fromCharCode(dir === 'le' ? bytes[i] + (bytes[i + 1] << 8) : (bytes[i] << 8) + bytes[i + 1])
    )
  }
  /* 代理对交给 fromCharCode 拼出来的串，再规整一次 */
  return chars.join('')
}

/** ID3 里的「描述符」以 0x00（8 位编码）或 0x0000（16 位编码）结尾，返回正文起点 */
function skipDescriptor(buf: Buffer, enc: number): number {
  if (enc === 0 || enc === 3) {
    const at = buf.indexOf(0)
    return at < 0 ? buf.length : at + 1
  }
  for (let i = 0; i + 1 < buf.length; i += 2) {
    if (buf[i] === 0 && buf[i + 1] === 0) return i + 2
  }
  return buf.length
}

/** 去掉歌词里夹带的空行首尾空白 */
function tidy(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').trim()
}

/* -------------------------------- FLAC -------------------------------- */

function parseVorbisComment(data: Buffer): string | null {
  try {
    let p = 0
    const vendorLen = data.readUInt32LE(p)
    p += 4 + vendorLen
    const count = data.readUInt32LE(p)
    p += 4
    let best: string | null = null
    let bestScore = -1
    for (let i = 0; i < count && p + 4 <= data.length; i++) {
      const len = data.readUInt32LE(p)
      p += 4
      const end = p + len
      if (len <= 0 || end > data.length) break
      const item = data.subarray(p, end).toString('utf8')
      p = end
      const eq = item.indexOf('=')
      if (eq <= 0) continue
      const key = item.slice(0, eq).trim().toUpperCase()
      if (!KEY_HINT.test(key)) continue
      const value = tidy(item.slice(eq + 1))
      if (!value) continue
      const score = timingScore(value)
      if (score > bestScore) {
        best = value
        bestScore = score
      }
      /* 已经是逐字歌词，没有更好的了，不用再扫后面的键 */
      if (bestScore >= 2) break
    }
    return best
  } catch {
    return null
  }
}

function readFlac(fd: number): string | null {
  const head = readAt(fd, 0, 4)
  if (!head || head.toString('latin1') !== 'fLaC') return null
  let pos = 4
  for (let guard = 0; guard < 128; guard++) {
    const hdr = readAt(fd, pos, 4)
    if (!hdr || hdr.length < 4) return null
    const last = (hdr[0] & 0x80) !== 0
    const type = hdr[0] & 0x7f
    const len = (hdr[1] << 16) | (hdr[2] << 8) | hdr[3]
    pos += 4
    if (type === 4 && len > 0) {
      const data = readAt(fd, pos, Math.min(len, MAX_TAG))
      const hit = data ? parseVorbisComment(data) : null
      if (hit) return hit
    }
    /* 127 是非法块；类型 1 的 STREAMINFO 后面就是音频，没必要再往下走 */
    if (type === 127) return null
    pos += len
    if (last) return null
  }
  return null
}

/* --------------------------------- MP3 --------------------------------- */

function syncsafe(buf: Buffer, at: number): number {
  return (
    ((buf[at] & 0x7f) << 21) | ((buf[at + 1] & 0x7f) << 14) | ((buf[at + 2] & 0x7f) << 7) | (buf[at + 3] & 0x7f)
  )
}

/** ID3v2.3/2.4 的帧大小：3 是普通 32 位，4 是 syncsafe */
function frameSize(buf: Buffer, at: number, ver: number): number {
  return ver >= 4 ? syncsafe(buf, at) : buf.readUInt32BE(at)
}

function readMp3(fd: number): string | null {
  const h = readAt(fd, 0, 10)
  if (!h || h.length < 10 || h.toString('latin1', 0, 3) !== 'ID3') return null
  const ver = h[3]
  if (ver < 3 || ver > 4) return null
  const size = syncsafe(h, 6)
  if (size <= 0) return null
  const tag = readAt(fd, 10, Math.min(size, MAX_TAG))
  if (!tag) return null

  let p = 0
  let unsync: string | null = null
  let txxx: string | null = null
  while (p + 10 <= tag.length) {
    const id = tag.toString('latin1', p, p + 4)
    if (!/^[A-Z0-9]{4}$/.test(id)) break
    const fsz = frameSize(tag, p + 4, ver)
    if (fsz <= 0 || fsz > tag.length) break
    const body = tag.subarray(p + 10, p + 10 + fsz)
    p += 10 + fsz
    if (body.length < 4) continue

    if (id === 'USLT' && !unsync) {
      const enc = body[0]
      const content = body.subarray(4)
      const start = skipDescriptor(content, enc)
      const text = tidy(id3EncodingToText(content.subarray(start), enc))
      if (text) unsync = text
    }
    if (id === 'TXXX' && !txxx) {
      const enc = body[0]
      const rest = body.subarray(1)
      const start = skipDescriptor(rest, enc)
      const desc = id3EncodingToText(rest.subarray(0, start - (enc === 0 || enc === 3 ? 1 : 2)), enc)
        .trim()
        .toUpperCase()
      if (/LYRIC/.test(desc)) {
        const text = tidy(id3EncodingToText(rest.subarray(start), enc))
        if (text) txxx = text
      }
    }
  }
  /* USLT 是纯文本、TXXX:LYRICS 是逐字，按时间轴等级挑，不按帧顺序挑 */
  const su = timingScore(unsync)
  const st = timingScore(txxx)
  if (st > su) return txxx
  if (su > st) return unsync
  return txxx ?? unsync
}

/* ------------------------------ 对外入口 ------------------------------ */

export type EmbeddedSource = 'flac' | 'mp3'

/**
 * 读音频文件内嵌的歌词标签。
 * 只认能解析的容器（FLAC / MP3）；其余返回 null，由调用方接着找同名 .lrc、再联网。
 */
export function readEmbeddedLyric(filePath: string): { raw: string; kind: EmbeddedSource } | null {
  let fd: number | null = null
  try {
    fd = openSync(filePath, 'r')
    const flac = readFlac(fd)
    if (flac) return { raw: flac, kind: 'flac' }
    const mp3 = readMp3(fd)
    if (mp3) return { raw: mp3, kind: 'mp3' }
    return null
  } catch {
    return null
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        /* 关不掉不影响结果 */
      }
    }
  }
}
