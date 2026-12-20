/**
 * 字级歌词库（v2.11.12）
 *
 * 曲库 3984 首里 3372 首只有行级 LRC —— 字与字的对齐信息根本不在文件里。
 * 平台侧实测能补到的字级只有一成左右（网易云 klyric / 酷狗 KRC），但那是**真数据**，
 * 拿到就是逐字准的，比任何公式估出来的都强。
 *
 * 这里把它落成一份**独立于曲库的旁挂库**：
 *   · 绝不改写音频的内嵌标签（FLAC 的 VORBIS_COMMENT 重写有损坏风险，且不可回滚）
 *   · 存在应用自己的 userData 下，删掉即恢复原状
 *   · 每首歌一个 JSON，内容就是平台返回的原文（KRC / 增强 LRC），由渲染层照常解析
 *
 * 查找用「精确键 + 归一化兜底」：回填脚本按文件名拆的「歌手 - 歌名」与播放时
 * 读到的标签可能差一个后缀（如「(粤语版)」），所以键不中时再按归一化名扫一遍。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { bankLoose, bankNorm, wordBankKey } from './wordkey'

export { bankLoose, bankNorm, wordBankKey }

export interface WordBankHit {
  /** 平台原文：KRC 明文 / 增强 LRC。渲染层用 parseLyricText 解析 */
  raw: string
  source: string
  title: string
  artist: string
  durationSec: number
  savedAt: number
}

/* 归一与键算法都在 wordkey.ts 里（回填脚本共用同一份），这里只做转发 */

function bankDir(): string {
  const dir = join(app.getPath('userData'), 'wordlyrics')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

function readOne(file: string): WordBankHit | null {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as WordBankHit
    if (!j?.raw) return null
    return j
  } catch {
    return null
  }
}

/**
 * 内存索引（v2.11.12）：库迟早会有上千首，切歌时每次都去遍历目录读 JSON 会把 UI 顶住。
 * 这里按目录 mtime 判「有没有变过」：没变就直接用上次扫好的表，变了（回填写入了新歌）才重建。
 */
let bankIndex: { key: string; title: string; artist: string; durationSec: number }[] | null = null
let bankIndexMtime = -1

function ensureIndex(dir: string): { key: string; title: string; artist: string; durationSec: number }[] {
  let mtime = -1
  try {
    mtime = statSync(dir).mtimeMs
  } catch {
    return []
  }
  if (bankIndex && mtime === bankIndexMtime) return bankIndex
  const out: { key: string; title: string; artist: string; durationSec: number }[] = []
  try {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json')) continue
      const hit = readOne(join(dir, f))
      if (!hit) continue
      out.push({
        key: f.slice(0, -5),
        title: String(hit.title ?? ''),
        artist: String(hit.artist ?? ''),
        durationSec: Number(hit.durationSec) || 0
      })
    }
  } catch {
    /* 目录读不了就当空库 */
  }
  bankIndex = out
  bankIndexMtime = mtime
  return out
}

/** 精确键 → 归一化名兜底。命中就返回，空白/损坏的库文件跳过。 */
export function readWordBank(title: string, artist: string, durationSec: number): WordBankHit | null {
  const dir = bankDir()
  const key = wordBankKey(title, artist, durationSec)
  const exact = readOne(join(dir, `${key}.json`))
  if (exact) return exact

  /* 兜底两道：先严格同名，再宽松（允许差一个 Live/伴奏 之类的版本后缀） */
  const list = ensureIndex(dir)
  const want = `${bankNorm(title)}|${bankNorm(artist)}`
  const wantTitle = bankNorm(title)
  const wantLoose = bankLoose(title)
  const artistLoose = bankNorm(artist)
  let bestKey = ''
  let bestGap = Infinity
  for (const it of list) {
    const at = `${bankNorm(it.title)}|${bankNorm(it.artist)}`
    const strict = at === want || bankNorm(it.title) === wantTitle
    /* 宽松：标题去掉版本后缀后相等，且歌手一方包含另一方（多人合唱的写法常有出入） */
    const loose =
      !strict &&
      bankLoose(it.title) === wantLoose &&
      (artistLoose === '' || bankNorm(it.artist) === '' || bankNorm(it.artist).includes(artistLoose) || artistLoose.includes(bankNorm(it.artist)))
    if (!strict && !loose) continue
    const gap = Math.abs(it.durationSec - (Number(durationSec) || 0))
    /* 宽松匹配对时长要求更严：标题都已经不是完全一样了，时长再差就该怀疑是另一个版本。
       实测库里「记得」(289s) 与「记得 (Live)」(293s) 就撞在 4 秒边界上，收到 2 秒才安全。 */
    if (gap > (strict ? 8 : 2)) continue
    if (gap < bestGap) {
      bestGap = gap
      bestKey = it.key
    }
  }
  return bestKey ? readOne(join(dir, `${bestKey}.json`)) : null
}

export function writeWordBank(hit: WordBankHit): void {
  const dir = bankDir()
  const key = wordBankKey(hit.title, hit.artist, hit.durationSec)
  writeFileSync(join(dir, `${key}.json`), JSON.stringify(hit), 'utf8')
}

export function wordBankStats(): { count: number; bytes: number } {
  const dir = bankDir()
  let count = 0
  let bytes = 0
  try {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json')) continue
      count += 1
      try {
        bytes += readFileSync(join(dir, f)).byteLength
      } catch {
        /* 单个读失败不影响统计 */
      }
    }
  } catch {
    /* 目录不存在 */
  }
  return { count, bytes }
}
