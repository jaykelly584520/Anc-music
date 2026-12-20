import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readSync, statSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { parseFile } from 'music-metadata'
import type { FnosClient } from './fnos/client'
import type { FnTrack } from './fnos/types'
import { readOwnLyric } from './lyrics/sibling'
import { findOnlineLyric } from './lyrics/online'
import { lyricCache, lyricCacheKey } from './lyrics/cache'

/**
 * 曲库体检（v2.11.2）
 *
 * 龙爷的库是「FLAC 为主 + tag 全靠 music-tag-web 手工刮」的那种，所以真正会疼的是四件事：
 * 没歌词、没封面、坏文件、重复曲目（重下过一遍没删旧的）。
 *
 * 设计上是「先本地、再 NAS 分批」，理由很实在：
 *  · 本地文件在磁盘上，读 512KB 头部就能判容器、算指纹，几千首也就几秒；
 *  · NAS 只能走 /lyric/list 逐曲问，一首一个请求，全库一次扫完会把 NAS 和接口都拖死，
 *    所以按页（默认 200）分批、并发 3、每批之间留气口，随时可取消，进度实时回渲染层。
 *
 * 查重用的是「音频头指纹」：剥掉 ID3v2 / FLAC 元数据块之后，对**音频数据开头 512KB + 文件大小**
 * 取 md5。这样「同一首歌重新下载、tag 被 music-tag-web 改过」也能撞上同一个指纹 ——
 * 只按文件大小或整文件 md5 是抓不到这种情况的。
 */

export type HealthScope = 'local' | 'nas'

export interface HealthItem {
  guid: string
  title: string
  artist: string
  scope: HealthScope
  /** 本地文件绝对路径；NAS 为 audioSpec.path */
  path?: string
  size?: number
  duration?: number
  /** 具体原因，直接显示给用户 */
  reason: string
}

export interface HealthGroup {
  key: string
  title: string
  reason: string
  items: HealthItem[]
}

export interface HealthReport {
  scope: HealthScope
  startedAt: number
  finishedAt: number
  total: number
  scanned: number
  cancelled: boolean
  /** 只有本地能真判坏文件；NAS 只能判「索引里没时长」这种可疑 */
  bad: HealthItem[]
  noLyric: HealthItem[]
  /** 没有自带词、但本地歌词缓存里有命中（播放时会显示，不算问题，只列数量） */
  onlineOnly: number
  noCover: HealthItem[]
  dup: HealthGroup[]
  note?: string
}

export interface HealthProgress {
  scope: HealthScope
  phase: 'collect' | 'scan' | 'dup' | 'done'
  scanned: number
  total: number
  message: string
}

export interface LocalTrackLike {
  guid: string
  title: string
  artistName: string
  localPath: string
  size?: number
  ext?: string
  duration?: number
  album?: string
  coverId?: string
}

const AUDIO_HEAD_BYTES = 512 * 1024

/** 各容器在磁盘上的开头字节（用来判「这文件根本不是这个格式」） */
function headerLooksRight(head: Buffer, ext: string): boolean {
  if (head.length < 4) return false
  const b = head
  const ascii = (o: number, n: number): string => b.subarray(o, o + n).toString('latin1')
  switch (ext) {
    case 'flac':
      return ascii(0, 4) === 'fLaC' || ascii(0, 3) === 'ID3' // 有些 FLAC 前面挂了 ID3
    case 'mp3':
      return ascii(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)
    case 'm4a':
    case 'mp4':
    case 'alac':
      return ascii(4, 4) === 'ftyp'
    case 'ogg':
    case 'opus':
      return ascii(0, 4) === 'OggS'
    case 'wav':
      return ascii(0, 4) === 'RIFF'
    case 'aiff':
    case 'aif':
      return ascii(0, 4) === 'FORM'
    case 'ape':
      return ascii(0, 4) === 'MAC '
    case 'wv':
      return ascii(0, 4) === 'wvpk'
    case 'dsf':
      return ascii(0, 4) === 'DSD '
    case 'dff':
      return ascii(0, 4) === 'FRM8'
    case 'amr':
      return ascii(0, 5) === '#!AMR'
    case 'mka':
    case 'webm':
      return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3
    case 'ac3':
      return b[0] === 0x0b && b[1] === 0x77
    case 'wma':
      return ascii(0, 8) === '0&\xb2u\x8ef\xcf\x11'
    default:
      return true
  }
}

function readHead(path: string, bytes = 64): Buffer | null {
  try {
    const fd = openSync(path, 'r')
    try {
      const buf = Buffer.alloc(bytes)
      const n = readSync(fd, buf, 0, bytes, 0)
      return buf.subarray(0, n)
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

/** 剥掉标签块，返回音频数据的起点（读不到就退回 0，不影响查重，只是灵敏度差一点） */
function audioStartOffset(head: Buffer, ext: string): number {
  if (ext === 'flac') {
    let off = 0
    if (head.subarray(0, 3).toString('latin1') === 'ID3') off = id3End(head)
    const flacAt = head.subarray(off, off + 4).toString('latin1')
    if (flacAt !== 'fLaC') return off
    let p = off + 4
    while (p + 4 <= head.length) {
      const isLast = (head[p] & 0x80) !== 0
      const len = (head[p + 1] << 16) | (head[p + 2] << 8) | head[p + 3]
      p += 4 + len
      if (isLast) return Math.min(p, head.length)
      if (len <= 0 && !isLast) break
    }
    return off
  }
  if (ext === 'mp3') {
    if (head.subarray(0, 3).toString('latin1') === 'ID3') return id3End(head)
    return 0
  }
  return 0
}

function id3End(head: Buffer): number {
  if (head.length < 10) return 0
  const flags = head[5]
  const size = (head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9]
  const footer = (flags & 0x10) !== 0 ? 10 : 0
  return Math.min(10 + size + footer, head.length)
}

/**
 * 音频头指纹：剥掉标签后的音频数据开头 512KB。
 * 刻意**不掺文件大小**：同一首歌重下一次、tag 长度变了，文件大小跟着变，
 * 掺进去就永远撞不上——那正是查重最该抓到的情况。
 */
function audioFingerprint(path: string, ext: string, size: number): string | null {
  const head = readHead(path, AUDIO_HEAD_BYTES)
  if (!head || head.length === 0) return null
  const start = audioStartOffset(head, ext)
  if (start >= head.length) return null
  const payload = head.subarray(start)
  if (payload.length < 4096) return null
  return createHash('md5').update(payload).digest('hex')
}

/**
 * 不只认 magic：容器结构要能走通。
 * 截断的 FLAC 前 4 字节照样是 fLaC，光看 magic 会漏判，所以这里把元数据块走一遍，
 * 块长度越界 / 走不到音频数据，都算坏文件。
 */
function probeAudio(
  path: string,
  ext: string,
  size: number
): { ok: boolean; reason?: string } {
  if (!existsSync(path)) return { ok: false, reason: '文件已不存在（被移动或删除，索引没跟上）' }
  if (size <= 0) return { ok: false, reason: '文件是 0 字节' }
  const head = readHead(path, Math.min(AUDIO_HEAD_BYTES, Math.max(64, size)))
  if (!head || head.length === 0) return { ok: false, reason: '文件读不到（权限或磁盘错误）' }
  if (!headerLooksRight(head, ext)) {
    return { ok: false, reason: `文件头不是有效的 ${ext || '音频'} 容器（可能下载中断/损坏）` }
  }
  if (ext === 'flac') {
    let off = 0
    if (head.subarray(0, 3).toString('latin1') === 'ID3') off = id3End(head)
    if (head.subarray(off, off + 4).toString('latin1') !== 'fLaC') {
      return { ok: false, reason: 'FLAC 头被 ID3 遮住且找不到 fLaC 标记（标签写坏了）' }
    }
    let p = off + 4
    let blocks = 0
    while (p + 4 <= head.length) {
      const isLast = (head[p] & 0x80) !== 0
      const len = (head[p + 1] << 16) | (head[p + 2] << 8) | head[p + 3]
      p += 4
      if (p + len > size) return { ok: false, reason: `FLAC 元数据块越界（声明 ${len} 字节，文件只剩 ${Math.max(0, size - p)} 字节，被截断了）` }
      p += len
      blocks += 1
      if (isLast) break
      if (blocks > 64) break
    }
    if (p >= size) return { ok: false, reason: 'FLAC 只有标签没有音频数据（文件被截断）' }
    return { ok: true }
  }
  if (ext === 'mp3') {
    let off = 0
    if (head.subarray(0, 3).toString('latin1') === 'ID3') {
      off = id3End(head)
      if (off > size) return { ok: false, reason: 'MP3 的 ID3 标签长度超过文件本身（标签写坏了）' }
    }
    const a = head[off]
    const b = head[off + 1]
    if (off + 1 >= head.length || a !== 0xff || (b & 0xe0) !== 0xe0) {
      return { ok: false, reason: 'MP3 在标签之后找不到帧同步（不是有效音频流）' }
    }
    return { ok: true }
  }
  return { ok: true }
}

const COVER_NAMES = ['cover.jpg', 'cover.jpeg', 'cover.png', 'folder.jpg', 'folder.png', 'front.jpg', 'album.jpg']

/** 有没有封面：缓存里已抽过 → 有；否则看内嵌图 / 同目录封面文件 */
async function hasCover(track: LocalTrackLike): Promise<boolean> {
  const path = track.localPath
  if (track.coverId) {
    const id = track.coverId
    const dir = coverDirHint()
    if (dir) {
      for (const ext of ['.img', '.jpg', '.png', '.webp', '.jpeg']) {
        if (existsSync(join(dir, id + ext))) return true
      }
    } else {
      return true
    }
  }
  try {
    const meta = await parseFile(path, { duration: false })
    if (meta.common.picture?.length) return true
  } catch {
    /* 标签读不出就继续看同目录 */
  }
  const dir = dirname(path)
  for (const name of COVER_NAMES) {
    if (existsSync(join(dir, name))) return true
  }
  return false
}

/** 由 index.ts 注入：封面缓存目录（懒取，避免 health 依赖 electron app 初始化时机） */
let coverDirGetter: (() => string | null) | null = null
export function setCoverDirGetter(fn: () => string | null): void {
  coverDirGetter = fn
}
function coverDirHint(): string | null {
  try {
    return coverDirGetter ? coverDirGetter() : null
  } catch {
    return null
  }
}

export interface ScanOptions {
  /** 取消探针：返回 true 就尽快停 */
  shouldCancel?: () => boolean
  onProgress?: (p: HealthProgress) => void
}

function throttleReporter(onProgress?: (p: HealthProgress) => void): (p: HealthProgress) => void {
  let last = 0
  return (p) => {
    if (!onProgress) return
    const now = Date.now()
    if (p.phase !== 'done' && now - last < 120) return
    last = now
    onProgress(p)
  }
}

const mkItem = (
  scope: HealthScope,
  t: { guid: string; title: string; artist: string; path?: string; size?: number; duration?: number },
  reason: string
): HealthItem => ({
  guid: t.guid,
  title: t.title || basename(t.path ?? '') || '(未命名)',
  artist: t.artist || '未知歌手',
  scope,
  path: t.path,
  size: t.size,
  duration: t.duration,
  reason
})

/** 本地体检：容器头 + 自带歌词 + 封面 + 音频头指纹查重 */
export async function scanLocalHealth(
  tracks: LocalTrackLike[],
  opts: ScanOptions = {}
): Promise<HealthReport> {
  const report: HealthReport = {
    scope: 'local',
    startedAt: Date.now(),
    finishedAt: 0,
    total: tracks.length,
    scanned: 0,
    cancelled: false,
    bad: [],
    noLyric: [],
    onlineOnly: 0,
    noCover: [],
    dup: []
  }
  const push = throttleReporter(opts.onProgress)
  const byFp = new Map<string, HealthItem[]>()
  const byName = new Map<string, HealthItem[]>()

  for (let i = 0; i < tracks.length; i++) {
    if (opts.shouldCancel?.()) {
      report.cancelled = true
      break
    }
    const t = tracks[i]
    report.scanned = i + 1
    push({
      scope: 'local',
      phase: 'scan',
      scanned: i + 1,
      total: tracks.length,
      message: `${t.artistName} · ${t.title}`
    })

    // 1) 坏文件：存在性 / 0 字节 / 容器头 / 容器结构
    const ext = (t.ext || extname(t.localPath).slice(1)).toLowerCase()
    let size = t.size ?? 0
    try {
      if (existsSync(t.localPath)) size = statSync(t.localPath).size
    } catch {
      /* 读不到由 probeAudio 兜 */
    }
    const probe = probeAudio(t.localPath, ext, size)
    if (!probe.ok) {
      report.bad.push(mkItem('local', { ...t, artist: t.artistName }, probe.reason ?? '文件损坏'))
    } else {
      // 2) 自带歌词：内嵌标签 + 同名 .lrc/.txt/.krc
      let ownLyric = false
      try {
        ownLyric = Boolean(readOwnLyric(t.localPath))
      } catch {
        ownLyric = false
      }
      if (!ownLyric) {
        const key = lyricCacheKey(t.title, t.artistName, Math.round(Number(t.duration) || 0))
        const cached = lyricCache.get(key)
        if (cached?.hit) report.onlineOnly += 1
        else
          report.noLyric.push(
            mkItem('local', { ...t, artist: t.artistName }, '既没有内嵌/同目录歌词，在线源也没匹配过')
          )
      }

      // 3) 封面
      if (!(await hasCover(t))) {
        report.noCover.push(mkItem('local', { ...t, artist: t.artistName }, '没有内嵌图，目录里也没有 cover/folder.jpg'))
      }

      // 4) 查重：音频头指纹（剥标签、不含文件大小，重下改 tag 也能撞上）
      const fp = audioFingerprint(t.localPath, ext, size)
      if (fp) {
        const item = mkItem('local', { ...t, artist: t.artistName, size }, '与同组曲目音频数据相同')
        const list = byFp.get(fp) ?? []
        list.push(item)
        byFp.set(fp, list)
      }
    }
    if (i % 50 === 49) await new Promise((r) => setImmediate(r))
  }

  push({ scope: 'local', phase: 'dup', scanned: report.scanned, total: tracks.length, message: '按音频头指纹归组' })
  for (const [key, items] of byFp) {
    if (items.length > 1) {
      report.dup.push({
        key: key.slice(0, 8),
        title: items[0].title,
        reason: `同一段音频数据出现 ${items.length} 次（tag 可能不同，是重下/复制留下的）`,
        items
      })
    }
  }
  // 同名同歌手但音频不同：只提示，不当成可删的重复
  for (const t of tracks) {
    const k = `${(t.title || '').trim().toLowerCase()}|${(t.artistName || '').trim().toLowerCase()}`
    if (!k.startsWith('|')) {
      const list = byName.get(k) ?? []
      list.push(mkItem('local', { ...t, artist: t.artistName }, '同名同歌手，但音频数据不同（可能是不同版本）'))
      byName.set(k, list)
    }
  }
  for (const [key, items] of byName) {
    if (items.length > 1) {
      report.dup.push({ key: key.slice(0, 40), title: items[0].title, reason: '同名同歌手但音频不同 — 疑似重复版本，请人工确认', items })
    }
  }

  report.finishedAt = Date.now()
  push({ scope: 'local', phase: 'done', scanned: report.scanned, total: tracks.length, message: '本地体检完成' })
  return report
}

const NAS_LYRIC_CONCURRENCY = 3
const NAS_PAGE_SIZE = 200
const NAS_PAGE_GAP_MS = 120

function artistOf(t: FnTrack): string {
  const a = t.artists ?? []
  if (a.length) return a.map((x) => x.name).filter(Boolean).join(' / ')
  return '未知歌手'
}

/** NAS 歌词存在性：{ list, preferred } 里任意一条有正文就算有 */
function nasHasLyric(raw: unknown): boolean {
  const d = raw as { list?: { content?: string }[] }
  const list = Array.isArray(d?.list) ? d.list : []
  return list.some((e) => String(e?.content ?? '').trim().length > 8)
}

/**
 * NAS 体检：按页拉曲库，逐曲问 /lyric/list；封面看 coverGuid/coverId 与专辑封面。
 * 坏文件只能判「索引没有时长 / size 为 0」这种可疑项（真判要下整段音频，太贵）。
 */
export async function scanNasHealth(
  client: FnosClient,
  opts: ScanOptions & { maxTracks?: number } = {}
): Promise<HealthReport> {
  const report: HealthReport = {
    scope: 'nas',
    startedAt: Date.now(),
    finishedAt: 0,
    total: 0,
    scanned: 0,
    cancelled: false,
    bad: [],
    noLyric: [],
    onlineOnly: 0,
    noCover: [],
    dup: [],
    note: 'NAS 侧没有写接口：这里只做体检和「在线词可行性」探测，补词落到本机歌词缓存，不回写 NAS。'
  }
  const push = throttleReporter(opts.onProgress)
  const byKey = new Map<string, HealthItem[]>()

  push({ scope: 'nas', phase: 'collect', scanned: 0, total: 0, message: '拉取 NAS 曲库列表' })
  const all: FnTrack[] = []
  let page = 1
  while (!opts.shouldCancel?.()) {
    const res = await client.trackList(page, NAS_PAGE_SIZE)
    const list = res?.list ?? []
    all.push(...list)
    if (Number(res?.total ?? 0) > 0) report.total = Number(res.total)
    else report.total = all.length
    if (list.length < NAS_PAGE_SIZE) break
    if (opts.maxTracks && all.length >= opts.maxTracks) break
    page += 1
    await new Promise((r) => setTimeout(r, NAS_PAGE_GAP_MS))
  }
  if (opts.maxTracks) all.length = Math.min(all.length, opts.maxTracks)
  report.total = all.length

  const queue = [...all]
  let index = 0
  const worker = async (): Promise<void> => {
    while (queue.length) {
      if (opts.shouldCancel?.()) return
      const t = queue.shift()
      if (!t) return
      const i = (index += 1)
      report.scanned = i
      push({ scope: 'nas', phase: 'scan', scanned: i, total: all.length, message: `${artistOf(t)} · ${t.title}` })
      const path = String((t.audioSpec as { path?: string } | undefined)?.path ?? '')
      const size = Number(t.size ?? (t.audioSpec as { size?: number } | undefined)?.size ?? 0) || undefined
      const duration =
        Number((t.audioSpec as { duration?: number } | undefined)?.duration ?? 0) || undefined

      if (!duration) {
        report.bad.push(mkItem('nas', { guid: t.guid, title: t.title, artist: artistOf(t), path, size }, '索引里没有时长，可能没刮到或文件损坏'))
      }
      if (!t.coverId && !t.coverGuid && !t.album?.coverId && !t.album?.coverGuid) {
        report.noCover.push(mkItem('nas', { guid: t.guid, title: t.title, artist: artistOf(t), path, size }, '没有专辑封面（coverId / coverGuid 都是空）'))
      }

      // 歌词：逐曲问；失败一律按「查不出来」记，不臆造
      let lyricOk = false
      try {
        lyricOk = nasHasLyric(await client.lyricRaw(t.guid))
      } catch {
        lyricOk = false
      }
      if (!lyricOk) {
        const key = lyricCacheKey(t.title, artistOf(t), Math.round(duration ?? 0))
        const cached = lyricCache.get(key)
        if (cached?.hit) report.onlineOnly += 1
        else
          report.noLyric.push(
            mkItem('nas', { guid: t.guid, title: t.title, artist: artistOf(t), path, size }, 'NAS 歌词库没有这首的词，在线源也没匹配过')
          )
      }

      // 重复：size + 时长 + 歌名归一化（NAS 拿不到文件头，只能这样）
      const norm = `${(t.title || '').trim().toLowerCase()}|${Math.round(Number(duration ?? 0))}`
      if (norm !== '|0' && size) {
        const k = `${norm}|${size}`
        const item = mkItem('nas', { guid: t.guid, title: t.title, artist: artistOf(t), path, size, duration }, '与同组曲目同名同时长同大小')
        const list = byKey.get(k) ?? []
        list.push(item)
        byKey.set(k, list)
      }
      if (i % 20 === 19) await new Promise((r) => setTimeout(r, 40))
    }
  }
  await Promise.all(Array.from({ length: NAS_LYRIC_CONCURRENCY }, () => worker()))

  report.cancelled = Boolean(opts.shouldCancel?.())
  for (const [key, items] of byKey) {
    if (items.length > 1) {
      report.dup.push({ key: key.slice(0, 40), title: items[0].title, reason: `同名同时长同大小出现 ${items.length} 次（NAS 索引侧判定，建议人工确认）`, items })
    }
  }
  report.finishedAt = Date.now()
  push({ scope: 'nas', phase: 'done', scanned: report.scanned, total: all.length, message: 'NAS 体检完成' })
  return report
}

/** 一键补词：串行查三源，命中写本机缓存（本地曲目下次播放直接命中；NAS 也共用这份缓存） */
export async function fillMissingLyrics(
  items: { title: string; artist: string; durationSec?: number }[],
  opts: { neteaseCookie?: string; onProgress?: (done: number, total: number, title: string) => void; shouldCancel?: () => boolean } = {}
): Promise<{ total: number; hit: number; miss: number; cancelled: boolean }> {
  let hit = 0
  let miss = 0
  for (let i = 0; i < items.length; i++) {
    if (opts.shouldCancel?.()) return { total: items.length, hit, miss, cancelled: true }
    const it = items[i]
    opts.onProgress?.(i + 1, items.length, it.title)
    const title = String(it.title ?? '').trim()
    const artist = String(it.artist ?? '').trim()
    const dur = Math.round(Number(it.durationSec ?? 0)) || 0
    if (!title) {
      miss += 1
      continue
    }
    const key = lyricCacheKey(title, artist, dur)
    if (lyricCache.get(key)?.hit) {
      hit += 1
      continue
    }
    try {
      const found = await findOnlineLyric({ title, artist, durationSec: dur, neteaseCookie: opts.neteaseCookie ?? '' })
      lyricCache.put(key, found)
      if (found) hit += 1
      else miss += 1
    } catch {
      miss += 1
    }
  }
  return { total: items.length, hit, miss, cancelled: false }
}

export type { FnTrack }
