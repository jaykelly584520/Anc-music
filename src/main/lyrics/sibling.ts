/* ------------------------------------------------------------------ *
 * 歌曲「自带歌词」读取（v2.10.200）
 *
 * 龙爷的要求：优先用歌曲自带的歌词，没有才联网。
 * 「自带」在本机音乐上就是这三样里的任意一份：
 *   1) 同目录、同名的 .lrc / .txt / .krc / .qrc（最常见的 sidecar）
 *   2) 同名但大小写不同（LRC / Lrc / TXT）
 *   3) 曲库索引里的那份（走 fnos 的 /lyric/list，在 api.ts 那条老路上）
 *
 * 这里只做 1)2)：给本地音乐（guid = local:<md5>）用，读磁盘比联网快三个数量级。
 * 编码上先按 UTF-8 读，出现替换字符再按 GBK 重读一次 —— 国内 .lrc 一半是 GBK。
 * ------------------------------------------------------------------ */

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { readEmbeddedLyric } from './embedded'

/** 认的扩展名（小写比较） */
const CANDIDATE_EXT = ['.lrc', '.txt', '.krc', '.qrc', '.lr2', '.lrc8']

/** 单份歌词超过 2MB 就不是歌词了，别读 */
const MAX_BYTES = 2 * 1024 * 1024

function decode(buf: Buffer): string {
  let text = buf.toString('utf8')
  /* UTF-8 读坏会留下 U+FFFD；这时按 GBK 再解一次（TextDecoder 在 Electron 里带 full-icu） */
  if (text.includes('\uFFFD')) {
    try {
      text = new TextDecoder('gbk').decode(buf)
    } catch {
      /* 没有 gbk 就维持 utf8 的结果 */
    }
  }
  return text.replace(/^\uFEFF/, '').trim()
}

/**
 * 找同目录下与音频同名的歌词文件。
 * 返回原文（未解析）与文件名，找不到返回 null。
 */
export function readSiblingLyric(filePath: string): { raw: string; file: string } | null {  const trimmed = (filePath ?? '').trim()
  if (!trimmed) return null

  const dir = dirname(trimmed)
  const stem = basename(trimmed, extname(trimmed))
  if (!existsSync(dir)) return null

  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return null
  }

  const wanted = new Set(CANDIDATE_EXT.map((e) => (stem + e).toLowerCase()))
  /* 目录里真实文件名优先（大小写、全角空格都以磁盘为准） */
  const hit = entries.find((n) => wanted.has(n.toLowerCase()))
  if (!hit) return null

  const full = join(dir, hit)
  try {
    if (!existsSync(full)) return null
    const buf = readFileSync(full)
    if (!buf.length || buf.length > MAX_BYTES) return null
    const raw = decode(buf)
    if (!raw) return null
    return { raw, file: hit }
  } catch {
    return null
  }
}

/**
 * 这首歌「自己带的」歌词（v2.10.201）：先读音频内嵌标签，再找同目录同名文件。
 * 顺序按「与这首歌绑得多紧」排：文件里的词 > 目录里的词 > 联网。
 */
export function readOwnLyric(
  filePath: string
): { raw: string; kind: 'embedded-flac' | 'embedded-mp3' | 'file'; file: string } | null {
  const embedded = readEmbeddedLyric(filePath)
  if (embedded) {
    return {
      raw: embedded.raw,
      kind: embedded.kind === 'flac' ? 'embedded-flac' : 'embedded-mp3',
      file: basename(filePath)
    }
  }
  const sib = readSiblingLyric(filePath)
  return sib ? { raw: sib.raw, kind: 'file', file: sib.file } : null
}
