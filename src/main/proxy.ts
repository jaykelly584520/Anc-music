import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { app, nativeImage } from 'electron'
import { tapAudio, tapStreamHeader } from './platforms/audioProbe'
import { appendFileSync, createReadStream, existsSync, mkdirSync, renameSync, rmSync, statSync, utimesSync, type Stats } from 'node:fs'
import { readdir, rm, stat, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { extname, join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { API_PREFIX, UA, type FnosClient } from './fnos/client'
import { signHeader, type Query } from './fnos/sign'
import { coverName, listCovers, validCoverSize } from './coverCache'

function sendFile(file: string, res: ServerResponse, range?: {start: number, end: number}): void {
  const stream = createReadStream(file, range)
  res.once('close', () => stream.destroy())
  stream.once('error', () => res.destroy())
  stream.pipe(res)
}

// Stop waiting on stalled servers, but do not cut off a long song after headers arrive.
async function fetchAudio(url: URL, headers: Record<string, string>, res: ServerResponse): Promise<Response> {
  const cancel = new AbortController()
  const stop = (): void => cancel.abort()
  if (res.destroyed) stop()
  else res.once('close', stop)
  const timeout = setTimeout(stop, 20000)
  try {
    return await fetch(url, { headers, signal: cancel.signal })
  } finally {
    clearTimeout(timeout)
    res.off('close', stop)
  }
}

const PASS_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'cache-control',
  'etag',
  'last-modified'
]

const AUDIO_MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.wave': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
  '.mka': 'audio/x-matroska',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.ape': 'audio/x-ape',
  '.wv': 'audio/x-wavpack',
  '.dsf': 'audio/dsf',
  '.dff': 'audio/dff',
  '.wma': 'audio/x-ms-wma',
  '.amr': 'audio/amr',
  '.ac3': 'audio/ac3'
}

/**
 * Chromium 自带解码器覆盖不到的格式：主进程用 ffmpeg 转成**无损 FLAC** 再喂给 <audio>。
 * v2.10.184：以前转 aac 192k，等于把 APE/WavPack/DSD 这些无损源又压成有损 ——
 * 现在改 FLAC 无损封装，转码只为换容器，不损音质。
 */
const NEED_TRANSCODE = new Set([
  '.ape',
  '.wv',
  '.dsf',
  '.dff',
  '.wma',
  '.amr',
  '.ac3',
  '.eac3',
  '.aiff',
  '.aif',
  '.alac',
  '.mka',
  '.dts',
  '.tta',
  '.tak',
  '.shn',
  '.mpc',
  '.ofr',
  '.spx',
  '.caf',
  '.au',
  '.snd'
])

/** 解码缓存上限（GB），超出按最久未用清理 */
const DECODE_CACHE_LIMIT_GB = 12

/** 把封面缩到长边 ≈ target，输出 JPEG；缩不了就原样返回 */
function shrinkCover(buf: Buffer, target: number): Buffer {
  try {
    const img = nativeImage.createFromBuffer(buf)
    if (img.isEmpty()) return buf
    const { width, height } = img.getSize()
    const longest = Math.max(width, height)
    if (longest <= target + 8) return buf
    const scale = target / longest
    const resized = img.resize({
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
      quality: 'good'
    })
    const jpg = resized.toJPEG(74)
    return jpg.length && jpg.length < buf.length ? jpg : buf
  } catch {
    return buf
  }
}

/**
 * 本地流代理：渲染进程的 <audio> 无法自定义 Cookie/authx 头，
 * 因此由主进程在 127.0.0.1 上代签并转发，完整支持 Range 拖动。
 * 同时提供封面磁盘缓存与本地音乐文件流。
 */
export class MediaProxy {
  port = 0
  private server: Server | null = null
  private limitTimer: NodeJS.Timeout | null = null
  private decodeLimitTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly getClient: () => FnosClient | null,
    private readonly preferredPort = 47821,
    private readonly coverCacheDir: string | null = null,
    private readonly getCoverCacheLimitGB: () => number = () => 2,
    private readonly onNasAudio?: (guid: string, spec: Record<string, string | number>) => void,
    private readonly accessKey?: string,
    private readonly inLibrary: (path: string) => boolean = () => false
  ) {}

  getCoverCacheDir(): string | null {
    return this.coverCacheDir
  }

  async start(): Promise<number> {
    if (this.coverCacheDir) mkdirSync(this.coverCacheDir, { recursive: true })
    const server = createServer((req, res) => {
      if (this.accessKey && req.headers['x-anc-client'] !== this.accessKey) {
        res.writeHead(403).end()
        return
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405).end()
        return
      }
      void this.handle(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(502)
        res.end()
      })
    })
    const listen = (port: number): Promise<number> =>
      new Promise((resolve, reject) => {
        const onError = (err: Error): void => {
          server.removeListener('error', onError)
          reject(err)
        }
        server.once('error', onError)
        server.listen(port, '127.0.0.1', () => {
          server.removeListener('error', onError)
          resolve((server.address() as AddressInfo).port)
        })
      })

    try {
      this.port = await listen(this.preferredPort)
    } catch {
      this.port = await listen(0)
    }
    this.server = server
    return this.port
  }

  stop(): void {
    this.server?.close()
    if (this.limitTimer) clearTimeout(this.limitTimer)
    if (this.decodeLimitTimer) clearTimeout(this.decodeLimitTimer)
    this.limitTimer = this.decodeLimitTimer = null
    this.server = null
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')

    // 本地音乐文件流：无需登录
    if (url.pathname === '/local/stream') {
      const file = url.searchParams.get('p') ?? ''
      if (!file || !this.inLibrary(file)) {
        res.writeHead(404).end()
        return
      }
      this.serveLocalFile(file, req, res, url.searchParams.get('force') === '1')
      return
    }

    // 本地曲目内嵌封面：扫描时已落到封面缓存，键形如 lc_<md5>
    const localCoverId = url.searchParams.get('coverId') ?? ''
    if (url.pathname === '/cover' && localCoverId.startsWith('lc_')) {
      if (!/^lc_[0-9a-f]{32}$/i.test(localCoverId)) {
        res.writeHead(400).end()
        return
      }
      this.serveLocalCover(localCoverId, res)
      return
    }

    /**
     * 远程音频透传（v2.10.194）
     *
     * Navidrome / Subsonic / Audio Station / Emby / Jellyfin 这几台自建服务器的
     * /rest/stream、/Audio/{id}/stream、stream.cgi 一般都不发 CORS 头，
     * 而播放器为了接 Web Audio 分析器固定用了 crossOrigin="anonymous"，
     * 直连会被拦。统一从这里转一手：补 Access-Control-Allow-Origin、透传 Range。
     */
    if (url.pathname === '/remote/stream') {
      await this.pipeRemote(url.searchParams.get('u') ?? '', req, res).catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : '远程转流失败'
        if (!res.headersSent) {
          res.writeHead(502, {
            'content-type': 'text/plain; charset=utf-8',
            'access-control-allow-origin': '*'
          })
        }
        res.end(msg)
      })
      return
    }

    const client = this.getClient()
    if (!client || !client.token) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('未登录')
      return
    }

    try {
      if (url.pathname === '/stream') {
        const guid = url.searchParams.get('guid') ?? ''
        if (!guid) throw new Error('缺少 guid')
        await this.pipeTrackStream(client, req, res, guid)
        return
      }
      if (url.pathname === '/cover') {
        const coverId = url.searchParams.get('coverId') ?? ''
        const query: Query = { coverId }
        const size = url.searchParams.get('size')
        if (!coverId || coverId.length > 1024 || !validCoverSize(size ?? '')) {
          res.writeHead(400).end()
          return
        }
        if (size) query.size = size
        if (this.coverCacheDir && this.serveCoverFromCache(coverId, size, res)) return
        await this.pipeCover(client, res, '/static/cover', query, coverId)
        return
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
    } catch (e) {
      const msg = e instanceof Error ? e.message : '代理失败'
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
        res.end(msg)
      } else {
        res.end()
      }
    }
  }

  /**
   * 远程音频透传：Range 原样带给上游，回来的字节流直接回到播放器，
   * 顺带补一个 `Access-Control-Allow-Origin: *` 让 crossOrigin="anonymous" 的播放器能接。
   */
  private async pipeRemote(raw: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    let target: URL
    try {
      target = new URL(raw)
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('缺少或非法的 u 参数')
      return
    }
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('只支持 http / https 地址')
      return
    }
    const headers: Record<string, string> = { 'User-Agent': UA }
    const range = req.headers.range
    if (range) headers.Range = range
    const up = await fetchAudio(target, headers, res)
    if (!up.ok || !up.body) {
      const why = await up.text().catch(() => '')
      res.writeHead(up.status || 502, {
        'content-type': 'text/plain; charset=utf-8',
        'access-control-allow-origin': '*'
      })
      res.end((why || `上游返回 ${up.status}`).slice(0, 400))
      return
    }
    const out: Record<string, string> = {
      'access-control-allow-origin': '*',
      'accept-ranges': 'bytes'
    }
    for (const key of PASS_HEADERS) {
      const v = up.headers.get(key)
      if (v) out[key] = v
    }
    res.writeHead(up.status, out)
    const stream = Readable.fromWeb(up.body as never)
    tapAudio(target.href, up.headers, stream)
    res.once('close', () => stream.destroy())
    stream.once('error', () => res.destroy())
    stream.pipe(res)
  }

  /** 本地曲目内嵌封面 */
  private serveLocalCover(coverId: string, res: ServerResponse): void {
    const dir = this.coverCacheDir
    const file = dir ? join(dir, coverId.replace(/[^a-zA-Z0-9_-]/g, '') + '.img') : ''
    if (!file || !existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('no cover')
      return
    }
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'max-age=604800', 'access-control-allow-origin': '*' })
    sendFile(file, res)
  }

  /** ffmpeg 可执行文件：打包版在 resources 根目录，开发版在 node_modules */
  private ffmpegBin(): string | null {
    const packed = join(process.resourcesPath ?? '', 'ffmpeg.exe')
    if (existsSync(packed)) return packed
    const dev = join(process.cwd(), 'node_modules', 'ffmpeg-static', 'ffmpeg.exe')
    return existsSync(dev) ? dev : null
  }

  /**
   * 把浏览器解不了的格式无损转成 FLAC（解码缓存，按路径+大小+时间戳命名）。
   * - 无损源（APE / WavPack / AIFF / ALAC / MKA）→ FLAC 无损
   * - DSD（.dsf/.dff）→ 先降到 176.4kHz（2822400 的整数 1/16），再 FLAC 无损封装
   * - 有损源（WMA / AMR / AC3 / DTS）→ 解一次编码后 FLAC 封装，不做二次有损
   */
  private async ensureTranscoded(src: string, st: Stats): Promise<string | null> {
    const bin = this.ffmpegBin()
    if (!bin) return null
    const dir = join(app.getPath('userData'), 'decode-cache')
    try {
      mkdirSync(dir, { recursive: true })
    } catch {
      return null
    }
    const ext = extname(src).toLowerCase()
    const key = createHash('md5').update(src + '|' + st.size + '|' + Math.round(st.mtimeMs) + '|flac').digest('hex')
    const out = join(dir, key + '.flac')
    if (existsSync(out)) {
      // 命中即刷新 mtime，让 LRU 把它当作「最近用过」
      try {
        const now = new Date()
        utimesSync(out, now, now)
      } catch {
        /* 忽略 */
      }
      return out
    }
    const tmp = out + '.part'
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vn', '-map', '0:a:0']
    if (ext === '.dsf' || ext === '.dff') args.push('-ar', '176400')
    args.push('-c:a', 'flac', '-compression_level', '5', tmp)
    const ok = await new Promise<boolean>((resolve) => {
      const p = spawn(bin, args)
      p.on('error', () => resolve(false))
      p.on('close', (code) => resolve(code === 0))
    })
    if (!ok) {
      try {
        rmSync(tmp, { force: true })
      } catch {
        /* 忽略 */
      }
      return null
    }
    try {
      rmSync(out, { force: true })
      renameSync(tmp, out)
    } catch {
      return null
    }
    this.scheduleDecodeCacheLimit()
    return out
  }

  /** 解码缓存清理：防抖 5 秒后按上限执行一次 */
  private scheduleDecodeCacheLimit(): void {
    if (this.decodeLimitTimer) return
    this.decodeLimitTimer = setTimeout(() => {
      this.decodeLimitTimer = null
      void this.enforceDecodeCacheLimit()
    }, 5000)
    this.decodeLimitTimer.unref?.()
  }

  private async enforceDecodeCacheLimit(): Promise<void> {
    const dir = join(app.getPath('userData'), 'decode-cache')
    type Item = { path: string; size: number; mtime: number }
    const items: Item[] = []
    let total = 0
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      return
    }
    for (const f of names) {
      // 旧版 aac 缓存（.m4a）顺手清掉，避免换格式后旧文件白占地方
      if (f.endsWith('.m4a')) {
        void rm(join(dir, f), { force: true }).catch(() => {})
        continue
      }
      if (!f.endsWith('.flac')) continue
      try {
        const s = await stat(join(dir, f))
        if (!s.isFile()) continue
        items.push({ path: join(dir, f), size: s.size, mtime: s.mtimeMs })
        total += s.size
      } catch {
        /* 忽略 */
      }
    }
    const limitBytes = DECODE_CACHE_LIMIT_GB * 1024 * 1024 * 1024
    if (total <= limitBytes) return
    items.sort((a, b) => a.mtime - b.mtime)
    for (const it of items) {
      if (total <= limitBytes) break
      try {
        await rm(it.path, { force: true })
        total -= it.size
      } catch {
        /* 忽略 */
      }
    }
  }

  /** 本地音乐文件（带 Range 支持，解不了的格式走 ffmpeg 兜底） */
  private serveLocalFile(p: string, req: IncomingMessage, res: ServerResponse, force = false): void {
    // URLSearchParams has already decoded the path, including literal percent signs.
    const safe = p
    let st: Stats | null = null
    try {
      if (safe) st = statSync(safe)
    } catch {
      st = null
    }
    if (!st || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('文件不存在')
      return
    }
    const ext = extname(safe).toLowerCase()
    const transcode = NEED_TRANSCODE.has(ext) || force
    const finish = (file: string, size: number, mime: string): void => {
      res.setHeader('access-control-allow-origin', '*')
      const range = req.headers.range
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/i.exec(range.trim())
        const start = m?.[1] ? Number(m[1]) : Math.max(0, size - Number(m?.[2]))
        const end = m?.[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1
        if (!m || (!m[1] && !m[2]) || !Number.isSafeInteger(start) || start > end || start >= size) {
          res.writeHead(416, { 'content-range': 'bytes */' + size }).end()
          return
        }
        res.writeHead(206, {
          'content-type': mime,
          'content-length': end - start + 1,
          'content-range': `bytes ${start}-${end}/${size}`,
          'accept-ranges': 'bytes'
        })
        if (req.method === 'HEAD') res.end()
        else sendFile(file, res, { start, end })
      } else {
        res.writeHead(200, {
          'content-type': mime,
          'content-length': size,
          'accept-ranges': 'bytes'
        })
        if (req.method === 'HEAD') res.end()
        else sendFile(file, res)
      }
    }
    if (!transcode) {
      finish(safe, st.size, AUDIO_MIME[ext] ?? 'application/octet-stream')
      return
    }
    void this.ensureTranscoded(safe, st)
      .then((out) => {
        if (!out) {
          res.writeHead(415, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('该格式解码失败')
          return
        }
        let size = 0
        try {
          size = statSync(out).size
        } catch {
          size = 0
        }
        if (!size) {
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('转码结果为空')
          return
        }
        finish(out, size, 'audio/flac')
      })
      .catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('转码失败')
        }
      })
  }

  /** 封面磁盘缓存键 */
  private coverCachePath(coverId: string, size: string): string | null {
    if (!this.coverCacheDir) return null
    const name = coverName(coverId, size)
    return name ? join(this.coverCacheDir, name) : null
  }

  private serveCoverFromCache(coverId: string, size: string | null | undefined, res: ServerResponse): boolean {
    const file = this.coverCachePath(coverId, size ?? '')
    if (!file || !existsSync(file)) return false
    res.writeHead(200, { 'content-type': 'image/jpeg', 'x-cover-cache': 'hit', 'access-control-allow-origin': '*' })
    sendFile(file, res)
    return true
  }

  private async pipeCover(
    client: FnosClient,
    res: ServerResponse,
    path: string,
    query: Query,
    coverId: string
  ): Promise<void> {
    const pathname = API_PREFIX + path
    const target = new URL(client.baseUrl + pathname)
    for (const [k, v] of Object.entries(query)) {
      if (v !== null && v !== undefined && v !== '') target.searchParams.set(k, String(v))
    }
    const headers: Record<string, string> = {
      Accept: '*/*',
      'User-Agent': UA,
      Referer: client.baseUrl + '/',
      Cookie: `music-token=${encodeURIComponent(client.token)}`,
      'X-Music-API': 'v1',
      authx: signHeader('GET', pathname, query)
    }
    const upstream = await fetch(target, { headers, signal: AbortSignal.timeout(15000) })
    if (!upstream.ok || !upstream.body) {
      await upstream.body?.cancel().catch(() => {})
      const out: Record<string, string> = { 'content-type': 'text/plain' }
      res.writeHead(upstream.status, out)
      res.end()
      return
    }
    const contentType = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || 'image/jpeg'
    const limit = 24 * 1024 * 1024
    if ((!/^image\/(?:jpeg|jpg|png|webp|gif|avif|bmp)$/.test(contentType) && contentType !== 'application/octet-stream')
      || Number(upstream.headers.get('content-length')) > limit) {
      await upstream.body.cancel().catch(() => {})
      res.writeHead(502).end()
      return
    }
    const chunks: Uint8Array[] = []
    let bytes = 0
    const reader = upstream.body.getReader()
    for (;;) {
      const step = await reader.read()
      if (step.done) break
      bytes += step.value.byteLength
      if (bytes > limit || res.destroyed) {
        await reader.cancel().catch(() => {})
        res.writeHead(502).end()
        return
      }
      chunks.push(step.value)
    }
    const buf = Buffer.concat(chunks, bytes)
    if (!bytes || /^[\s\uFEFF]*[<{\[]/.test(buf.subarray(0, 80).toString('utf8'))) {
      res.writeHead(502).end()
      return
    }
    const file = this.coverCachePath(coverId, String(query.size ?? ''))
    // 飞牛的 cover 接口不认 size，回的都是原图（约 700~2000px、百 KB 级）。
    // 首次命中先原样回给画面（不让缩图 CPU 拖慢首屏），同时把缩小版写进磁盘缓存，
    // 之后每次进效果页都从磁盘读小图，带宽和磁盘占用都降一个数量级。
    const wanted = Number(query.size ?? 0)
    res.writeHead(200, { 'content-type': contentType, 'x-cover-cache': 'miss', 'access-control-allow-origin': '*' })
    res.end(buf)
    if (file) {
      void (async () => {
        const toWrite = Number.isFinite(wanted) && wanted > 0 && wanted <= 1024 ? shrinkCover(buf, wanted) : buf
        await writeFile(file, toWrite)
        this.scheduleCacheLimit()
      })().catch(() => {})
    }
  }

  /** 写入新封面后按上限清理（防抖，5 秒后执行一次） */
  private scheduleCacheLimit(): void {
    if (!this.coverCacheDir || this.limitTimer) return
    this.limitTimer = setTimeout(() => {
      this.limitTimer = null
      void this.enforceCacheLimit()
    }, 5000)
    // 不阻塞进程退出
    this.limitTimer.unref?.()
  }

  /** 异步遍历缓存目录，避免大缓存时同步 IO 卡住主进程 */
  private async enforceCacheLimit(): Promise<void> {
    const dir = this.coverCacheDir
    if (!dir) return
    const limitBytes = Math.max(0.2, this.getCoverCacheLimitGB()) * 1024 * 1024 * 1024
    const items = await listCovers(dir).catch(() => [])
    let total = items.reduce((sum, item) => sum + item.size, 0)
    if (total <= limitBytes) return
    // 最旧的先删，直到回到上限内
    items.sort((a, b) => a.mtime - b.mtime)
    for (const item of items) {
      if (total <= limitBytes) break
      try {
        await rm(item.path, { force: true })
        total -= item.size
      } catch {
        /* 忽略 */
      }
    }
  }

  /**
   * 服务端曲目流。
   * 2026-12-10 实测：飞牛 5666 的 /track/stream 对参数名与 GUID 大小写敏感，
   * 传错只回 {code:100002,msg:"invalid arguments"} 且 HTTP 200。
   * 旧实现把这段 JSON 原样透给 <audio>，浏览器解码失败却已进入播放状态，
   * 表现为「界面在播、进度 0:00、完全没声音」。这里逐个候选探测，命中音频才透传；
   * 全部失败就回 502 + 上游原话，让界面弹出真实错误而不是假播放。
   */
  private streamVariant = -1

  /** 取流诊断日志：userData/stream-debug.log，超过 400KB 自动清空重来 */
  private streamLog(msg: string): void {
    if (app.isPackaged) return
    try {
      const file = join(app.getPath('userData'), 'stream-debug.log')
      try {
        if (statSync(file).size > 400 * 1024) rmSync(file, { force: true })
      } catch {
        /* 文件还不存在 */
      }
      appendFileSync(file, `${new Date().toISOString()} ${msg}\n`)
    } catch {
      /* 写日志失败不影响播放 */
    }
  }

  private async pipeTrackStream(
    client: FnosClient,
    req: IncomingMessage,
    res: ServerResponse,
    guid: string
  ): Promise<void> {
    const variants: Query[] = [
      { trackGUID: guid.toUpperCase() },
      { guid },
      { guid: guid.toUpperCase() },
      { trackGUID: guid },
      { trackGuid: guid }
    ]
    const order: Query[] =
      this.streamVariant >= 0
        ? [variants[this.streamVariant], ...variants.filter((_, i) => i !== this.streamVariant)]
        : variants

    let lastMsg = ''
    let fallbackTip = ''
    this.streamLog(`请求 guid=${guid} range=${req.headers.range ?? '-'}`)
    for (const query of order) {
      if (res.destroyed) return
      const head = await this.trackStreamFetch(client, query, res, 'bytes=0-1023')
      const ct = (head.headers.get('content-type') ?? '').toLowerCase()
      const isAudio = head.ok && !ct.includes('json') && !ct.includes('html')
      if (!isAudio) {
        lastMsg = (await head.text().catch(() => '')) || `HTTP ${head.status}`
        this.streamLog(`变体 ${JSON.stringify(query)} → ${head.status} ${ct || '无CT'} :: ${lastMsg.slice(0, 120)}`)
        continue
      }
      this.streamLog(`命中 ${JSON.stringify(query)} → ${head.status} ${ct}`)
      if (head.body) await head.body.cancel().catch(() => undefined)
      this.streamVariant = variants.indexOf(query)
      const real = await this.trackStreamFetch(client, query, res, req.headers.range)
      if (!real.ok || /html|json/i.test(real.headers.get('content-type') ?? '')) {
        await real.body?.cancel().catch(() => {})
        res.writeHead(real.ok ? 502 : real.status).end()
        return
      }
      const out: Record<string, string> = {
        'access-control-allow-origin': '*',
        'accept-ranges': 'bytes'
      }
      for (const key of PASS_HEADERS) {
        const val = real.headers.get(key)
        if (val) out[key] = val
      }
      res.writeHead(real.status, out)
      if (!real.body) {
        res.end()
        return
      }
      const stream = Readable.fromWeb(real.body as Parameters<typeof Readable.fromWeb>[0])
      if (real.ok && this.onNasAudio) {
        tapStreamHeader(real.headers, stream, spec => this.onNasAudio?.(guid, spec), real.status)
      }
      stream.on('error', () => res.destroy())
      res.once('close', () => stream.destroy())
      stream.pipe(res)
      return
    }
    // 兜底：服务端 /track/stream 全线失败时，用 /track/metadata 里的 NAS 绝对路径
    // 映射成 SMB 共享路径，直接走本机文件流（/local/stream 链路实测 200/206 正常），
    // 保证「连接飞牛也能放出声音」，不再出现界面在播、实际 0:00 静音。
    try {
      const md = await client.raw<{ audioSpec?: { path?: string } }>('/track/metadata', {
        query: { guid }
      })
      const nasPath = md?.audioSpec?.path ?? ''
      const local = nasPath ? this.nasPathToLocal(nasPath, client.baseUrl) : null
      if (local && existsSync(local)) {
        this.serveLocalFile(local, req, res, false)
        return
      }
      fallbackTip = ` ｜ path=${nasPath || '空'} local=${local ?? '无法映射'}`
      this.streamLog(`回落 metadata path=${nasPath || '空'} local=${local ?? '无'} exists=${local ? existsSync(local) : false}`)
    } catch (e) {
      this.streamLog(`回落异常 ${e instanceof Error ? e.message : String(e)}`)
      /* 回落不成就按下面的错误回给界面 */
    }

    res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' })
    res.end(`服务端未返回音频：${(lastMsg || '未知错误').slice(0, 300)}${fallbackTip}`)
  }

  /** /vol1/1000/Music/新歌/x.flac → \\NAS主机\Music\新歌\x.flac */
  private nasPathToLocal(nasPath: string, baseUrl: string): string | null {
    let host = ''
    try {
      host = new URL(baseUrl).hostname
    } catch {
      return null
    }
    if (!host) return null
    const m = nasPath.match(/^\/vol\d+\/[\w-]+\/([^/]+)\/(.+)$/)
    if (!m) return null
    const share = m[1]
    const rest = m[2]
      .split('/')
      .filter(Boolean)
      .map((seg) => {
        try {
          return decodeURIComponent(seg)
        } catch {
          return seg
        }
      })
      .join('\\')
    return `\\\\${host}\\${share}\\${rest}`
  }

  /** 带签名与 Cookie 请求服务端曲目流 */
  private async trackStreamFetch(client: FnosClient, query: Query, res: ServerResponse, range?: string): Promise<Response> {
    const pathname = API_PREFIX + '/track/stream'
    const target = new URL(client.baseUrl + pathname)
    for (const [k, v] of Object.entries(query)) {
      if (v !== null && v !== undefined && v !== '') target.searchParams.set(k, String(v))
    }
    const headers: Record<string, string> = {
      Accept: '*/*',
      'User-Agent': UA,
      Referer: client.baseUrl + '/',
      Cookie: `music-token=${encodeURIComponent(client.token)}`,
      'X-Music-API': 'v1',
      authx: signHeader('GET', pathname, query)
    }
    if (range) headers.Range = range
    return fetchAudio(target, headers, res)
  }

}
