import { app } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { OnlineLyricHit } from './online'

/**
 * 在线歌词磁盘缓存（v2.10.195）
 *
 * 在线歌词慢在「每次切歌都要临时去网易云/酷狗/QQ 搜一遍、再逐条拉正文」——
 * 一首歌第一次放要几秒，第二次放、重启后再放还得再等一遍。
 * 这里把「这首歌查到的那条词」按「歌名+歌手+时长」落到磁盘，
 * 下次同一首直接命中，0 网络请求。
 *
 * 只有各源正常返回且确实未匹配到歌词时才记下空结果。
 * 命中保留 180 天，未匹配保留 30 分钟，超过 4000 条按 mtime 淘汰。
 */
export interface LyricCacheEntry {
  v: number
  savedAt: number
  /** null = 当时三个源都没匹配到（负缓存） */
  hit: OnlineLyricHit | null
}

const CACHE_VERSION = 1
const MAX_ENTRIES = 4000
const POS_TTL_MS = 180 * 24 * 60 * 60 * 1000
const NEG_TTL_MS = 30 * 60 * 1000

/** 缓存键：歌名 + 歌手 + 时长，版本号进键，以后淘汰旧格式直接换 v 即可 */
export function lyricCacheKey(title: string, artist: string, durationSec: number): string {
  const raw = [
    `v${CACHE_VERSION}`,
    String(title ?? '').trim().toLowerCase(),
    String(artist ?? '').trim().toLowerCase(),
    String(Math.round(Number(durationSec) || 0))
  ].join('|')
  return createHash('md5').update(raw).digest('hex')
}

interface CacheStats {
  count: number
  hitCount: number
  missCount: number
  bytes: number
  dir: string
}

class LyricDiskCache {
  private dir: string

  constructor() {
    this.dir = join(app.getPath('userData'), 'lyric-cache')
  }

  private fileOf(key: string): string {
    return join(this.dir, `${key}.json`)
  }

  /** 命中返回条目；过期/损坏/版本不对都当没命中 */
  get(key: string): LyricCacheEntry | null {
    const file = this.fileOf(key)
    if (!existsSync(file)) return null
    try {
      const entry = JSON.parse(readFileSync(file, 'utf8')) as LyricCacheEntry
      if (!entry || entry.v !== CACHE_VERSION) return null
      const age = Date.now() - Number(entry.savedAt || 0)
      const ttl = entry.hit ? POS_TTL_MS : NEG_TTL_MS
      if (age > ttl) {
        try {
          unlinkSync(file)
        } catch {
          /* 删不掉下次照样能判过期 */
        }
        return null
      }
      /* 命中即重写一次文件，刷新 mtime，让 LRU 把它当成「最近用过」 */
      try {
        writeFileSync(file, JSON.stringify(entry), 'utf8')
      } catch {
        /* 忽略 */
      }
      return entry
    } catch {
      return null
    }
  }

  put(key: string, hit: OnlineLyricHit | null): void {
    try {
      mkdirSync(this.dir, { recursive: true })
      const entry: LyricCacheEntry = { v: CACHE_VERSION, savedAt: Date.now(), hit }
      writeFileSync(this.fileOf(key), JSON.stringify(entry), 'utf8')
      this.trim()
    } catch {
      /* 写不进盘只是这次没缓存上，不影响本次歌词 */
    }
  }

  /** 超上限按 mtime 删最旧的；顺带清掉过期条目 */
  private trim(): void {
    try {
      const names = readdirSync(this.dir).filter((n) => n.endsWith('.json'))
      if (names.length <= MAX_ENTRIES) return
      const items = names.map((n) => {
        const file = join(this.dir, n)
        let mtime = 0
        try {
          mtime = statSync(file).mtimeMs
        } catch {
          mtime = 0
        }
        return { file, mtime }
      })
      items.sort((a, b) => a.mtime - b.mtime)
      for (const it of items.slice(0, items.length - MAX_ENTRIES)) {
        try {
          unlinkSync(it.file)
        } catch {
          /* 忽略 */
        }
      }
    } catch {
      /* 忽略 */
    }
  }

  stats(): CacheStats {
    const base: CacheStats = { count: 0, hitCount: 0, missCount: 0, bytes: 0, dir: this.dir }
    try {
      if (!existsSync(this.dir)) return base
      for (const n of readdirSync(this.dir)) {
        if (!n.endsWith('.json')) continue
        const file = join(this.dir, n)
        try {
          const st = statSync(file)
          if (!st.isFile()) continue
          base.bytes += st.size
          base.count += 1
          const entry = JSON.parse(readFileSync(file, 'utf8')) as LyricCacheEntry
          if (entry?.hit) base.hitCount += 1
          else base.missCount += 1
        } catch {
          /* 单个坏文件跳过 */
        }
      }
    } catch {
      /* 目录读不到就按空算 */
    }
    return base
  }

  clear(): number {
    let removed = 0
    try {
      if (!existsSync(this.dir)) return 0
      for (const n of readdirSync(this.dir)) {
        if (!n.endsWith('.json')) continue
        try {
          unlinkSync(join(this.dir, n))
          removed += 1
        } catch {
          /* 忽略 */
        }
      }
    } catch {
      /* 忽略 */
    }
    return removed
  }
}

export const lyricCache = new LyricDiskCache()
export type { CacheStats as LyricCacheStats }
