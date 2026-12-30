import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { extname, join } from 'node:path'
import { parseFile } from 'music-metadata'
import { FnosError } from './fnos/client'
import type { LocalTrack } from './store'

export const AUDIO_EXTS = new Set([
  '.mp3',
  '.flac',
  '.wav',
  '.wave',
  '.m4a',
  '.m4b',
  '.mp4',
  '.aac',
  '.ogg',
  '.oga',
  '.opus',
  '.ape',
  '.wv',
  '.dsf',
  '.dff',
  '.aiff',
  '.aif',
  '.alac',
  '.wma',
  '.amr',
  '.mka',
  '.webm',
  '.ac3'
])

/** 内嵌封面抽取上限：一次扫描最多抽这么多张，避免大曲库扫描过慢 */
const COVER_EXTRACT_LIMIT = 900

export function createLocalScanner(coverCacheDir: () => string) {
  /** 递归扫描本地音乐文件夹（异步，避免阻塞主进程）；同时读取标签、时长与内嵌封面 */
  async function scanLocalFolder(
    dir: string,
    depth = 0,
    out: LocalTrack[] = [],
    coverCount = { n: 0, seen: new Set<string>() }
  ): Promise<LocalTrack[]> {
    if (depth > 8 || out.length > 20000) return out
    let entries: string[] = []
    try {
      entries = await readdir(dir)
    } catch {
      if (depth === 0) throw new FnosError(-1, '无法读取文件夹，请检查磁盘连接和访问权限：' + dir)
      return out
    }
    let n = 0
    for (const name of entries) {
      if (++n % 100 === 0) await new Promise((r) => setImmediate(r))
      if (name.startsWith('.') || name.startsWith('$')) continue
      const full = join(dir, name)
      let st: import('node:fs').Stats | null = null
      try {
        st = await stat(full)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        await scanLocalFolder(full, depth + 1, out, coverCount)
      } else if (AUDIO_EXTS.has(extname(name).toLowerCase())) {
        const key = process.platform === 'win32' ? full.toLowerCase() : full
        if (out.length >= 20000 || coverCount.seen.has(key)) continue
        coverCount.seen.add(key)
        // 文件名按 "歌手 - 标题" 解析，无分隔符则整体作为标题
        const base = name.replace(/\.[^.]+$/, '').trim()
        const sep = base.indexOf(' - ')
        const fileArtist = sep > 0 ? base.slice(0, sep).trim() : ''
        const fileTitle = sep > 0 ? base.slice(sep + 3).trim() : base
        const md5 = createHash('md5').update(full, 'utf8').digest('hex')
        const t: LocalTrack = {
          guid: 'local:' + md5,
          title: fileTitle || base,
          artistName: fileArtist || '未知歌手',
          localPath: full,
          size: st.size,
          ext: extname(name).slice(1).toLowerCase()
        }
        // 标签与时长：失败就退回文件名，不影响曲目入库
        try {
          const meta = await parseFile(full, { duration: true, skipCovers: coverCount.n >= COVER_EXTRACT_LIMIT })
          const c = meta.common
          if (c.title?.trim()) t.title = c.title.trim()
          if (c.artist?.trim()) t.artistName = c.artist.trim()
          else if (c.artists?.length) t.artistName = c.artists.join(' / ')
          if (c.album?.trim()) t.album = c.album.trim()
          const f = meta.format
          if (typeof f.duration === 'number' && f.duration > 0) t.duration = f.duration
          if (typeof f.bitrate === 'number' && f.bitrate > 0) t.bitRate = Math.round(f.bitrate)
          if (typeof f.sampleRate === 'number' && f.sampleRate > 0) t.sampleRate = f.sampleRate
          if (typeof f.bitsPerSample === 'number' && f.bitsPerSample > 0) t.bitDepth = f.bitsPerSample
          if (typeof f.numberOfChannels === 'number' && f.numberOfChannels > 0) t.channels = f.numberOfChannels
          // 内嵌封面写进封面缓存，键 lc_<md5>，代理直接按这个键回图
          const pic = c.picture?.[0]
          if (pic && pic.data && coverCount.n < COVER_EXTRACT_LIMIT) {
            const dirCover = coverCacheDir()
            if (dirCover) {
              try {
                mkdirSync(dirCover, { recursive: true })
                const file = join(dirCover, 'lc_' + md5 + '.img')
                if (!existsSync(file)) writeFileSync(file, pic.data)
                t.coverId = 'lc_' + md5
                coverCount.n++
              } catch {
                /* 写不进缓存就跳过封面 */
              }
            }
          }
        } catch {
          /* 标签解析失败：保持文件名兜底 */
        }
        out.push(t)
      }
    }
    return out
  }

  return scanLocalFolder
}
