/**
 * 字级库的键算法（v2.11.12）
 *
 * 单独抽出来、不依赖 electron：离线回填脚本要用**同一份**算法算键，
 * 否则库里存的文件名和运行时查的键对不上，补了等于没补。
 */
import { createHash } from 'node:crypto'

/** 归一：大小写、空白、常见括号/分隔符全去掉，只留内容字符 */
export function bankNorm(s: string): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[（）()【】\[\]{}·・,，.。\-_'"’“”！!?？:：/\\]/g, '')
}

export function wordBankKey(title: string, artist: string, durationSec: number): string {
  return createHash('sha1')
    .update(`${bankNorm(title)}|${bankNorm(artist)}|${Math.round(Number(durationSec) || 0)}`)
    .digest('hex')
    .slice(0, 16)
}

/**
 * 宽松归一（只用于库的兜底匹配）：
 * 曲库文件名与平台标题常差一个版本后缀 ——「香格里拉 (Live版)」vs「香格里拉 (Live)」，
 * 归一化后仍不相等，精确键和严格兜底都会漏掉。这里把这些「不影响是哪首歌」的后缀词删掉再比。
 * 故意不删「粤语版 / 国语版」这类带内容的词：那是不同版本，时间轴可能完全不同。
 */
const VERSION_NOISE =
  /live\s*版|live|现场版|演唱会|remaster(ed)?|remix|demo|伴奏|纯音乐|导唱|instrumental|acoustic/g

export function bankLoose(s: string): string {
  let t = bankNorm(s).replace(VERSION_NOISE, '')
  /* 只剩一个尾巴的「版」字（来自「Live版」）也去掉，别让它把同一首歌判成两首 */
  if (t.endsWith('版') && t.length > 2) t = t.slice(0, -1)
  return t
}
