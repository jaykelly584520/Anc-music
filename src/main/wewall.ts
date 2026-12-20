/**
 * 壁纸引擎背景 · 主进程侧（v2.10.177）
 *
 * 来自 Folia 插件「壁纸引擎背景 / wallpaper-engine-bg 1.2.3」（作者 飛.，MIT）。
 * 原插件是 Folium 1.7 的模组，用 `main.cjs` + `rpc.handle/log/onDispose` 三样接口
 * 与宿主通信；这里原样保留那份后端（`wallpaper/mod-main.cjs`），只在外面套一层
 * 把 `api.rpc.handle` 翻译成 `ipcMain.handle('we:*')` 的适配器。
 *
 * 改了什么：
 *   - 转发用 `webContents.send`，不用原插件的广播；
 *   - `openExternal` 原插件只允许 GitHub，这里保留（Anc 不需要它，但别放宽）；
 *   - 退出时统一 dispose 掉扫描起的所有服务端口。
 *
 * 为什么放在独立 .cjs 而不是编进 bundle：原文件 60KB + 场景引擎 1.1MB，
 * 塞进 out/main/index.js 会让冷启动变慢；构建时整目录复制到 out/main/wepkg。
 */
import { createRequire } from 'node:module'
import { createServer, type Server } from 'node:http'
import { createReadStream, promises as fsPromises } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { debugLog, warnLog } from './log'

type Handler = (options?: unknown) => unknown

interface WeApi {
  rpc: { handle: (name: string, fn: Handler) => void; send: (name: string, payload: unknown) => void }
  log: { info: (...args: unknown[]) => void; error: (...args: unknown[]) => void }
  onDispose: (fn: () => void) => void
}

let dispose: (() => void) | null = null

/* ------------------------------------------------------------------ *
 * 「我的图片与视频」：系统文件对话框 + 只服务已选文件的本地只读端口
 *
 * 渲染端不能直接吃 file://（dev 下页面在 http://localhost，跨协议会被拦），
 * 所以这里起一个跟 mod 同风格的只读服务：token 前缀 + 白名单绝对路径 + 扩展名过滤，
 * 只吐用户亲手选过的那几个文件，不接受目录遍历。
 * ------------------------------------------------------------------ */
const VIDEO_EXT = new Set(['.mp4', '.m4v', '.webm', '.mov', '.mkv', '.avi'])
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif', '.apng', '.jfif'])
const MEDIA_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.apng': 'image/apng',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif'
}

let customServer: Server | null = null
let customBase = ''
const customToken = randomBytes(8).toString('hex')
/** 白名单：小写绝对路径 → 原始路径（只放用户选过的文件） */
const customAllow = new Map<string, string>()

/** 扩展名 → video / image / null（null 表示不是能当背景的媒体） */
export function mediaKindOf(file: string): 'video' | 'image' | null {
  const ext = path.extname(file).toLowerCase()
  if (VIDEO_EXT.has(ext)) return 'video'
  if (IMAGE_EXT.has(ext)) return 'image'
  return null
}

function serveCustom(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse): void {
  const m = /^\/([0-9a-f]+)\/(.+)$/.exec(req.url ?? '')
  if (!m || m[1] !== customToken) {
    res.writeHead(404).end()
    return
  }
  let abs: string
  try {
    abs = decodeURIComponent(m[2])
  } catch {
    res.writeHead(400).end()
    return
  }
  const real = customAllow.get(abs.toLowerCase())
  if (!real) {
    res.writeHead(403).end()
    return
  }
  void (async (): Promise<void> => {
    try {
      const stat = await fsPromises.stat(real)
      if (!stat.isFile()) {
        res.writeHead(403).end()
        return
      }
      const type = MEDIA_MIME[path.extname(real).toLowerCase()] ?? 'application/octet-stream'
      const range = req.headers.range
      /* 视频要 Range：Chrome 的 <video> 先发 bytes=0-，回了 200 全量也能播，但 seek 会退化成重载 */
      if (range) {
        const mm = /bytes=(\d*)-(\d*)/.exec(range)
        if (mm) {
          const start = mm[1] ? Number(mm[1]) : 0
          const end = mm[2] ? Math.min(Number(mm[2]), stat.size - 1) : stat.size - 1
          if (start >= stat.size || start > end) {
            res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end()
            return
          }
          res.writeHead(206, {
            'Content-Type': type,
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store'
          })
          createReadStream(real, { start, end }).pipe(res)
          return
        }
      }
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': String(stat.size),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      })
      createReadStream(real).pipe(res)
    } catch (error) {
      warnLog('wallpaper', `custom media read failed: ${String(error)}`)
      if (!res.headersSent) res.writeHead(404)
      res.end()
    }
  })()
}

function startCustomServer(): Promise<string> {
  if (customBase) return Promise.resolve(customBase)
  const server = createServer((req, res) => serveCustom(req, res))
  customServer = server
  return new Promise((resolve, reject) => {
    server.once('error', (error) => {
      customServer = null
      reject(error)
    })
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        reject(new Error('no port'))
        return
      }
      customBase = `http://127.0.0.1:${addr.port}/${customToken}`
      debugLog('[wallpaper]', 'custom media server', customBase)
      resolve(customBase)
    })
  })
}

function stopCustomServer(): void {
  customServer?.close()
  customServer = null
  customBase = ''
  customAllow.clear()
}

/** 登记一个已确认可播的媒体文件并给渲染端 URL */
async function grantCustom(file: string): Promise<{ ok: boolean; url?: string; kind?: 'video' | 'image'; name?: string; error?: string }> {
  const kind = mediaKindOf(file)
  if (!kind) return { ok: false, error: '不是能当背景的图片或视频（支持 jpg/png/webp/gif/mp4/webm/mov/mkv）' }
  try {
    const stat = await fsPromises.stat(file)
    if (!stat.isFile()) return { ok: false, error: '选中的不是文件' }
  } catch {
    return { ok: false, error: '文件不见了，可能被移动或删除' }
  }
  customAllow.set(file.toLowerCase(), file)
  const base = await startCustomServer()
  return { ok: true, url: `${base}/${encodeURIComponent(file)}`, kind, name: path.basename(file) }
}

/** 注册「我的图片与视频」相关 IPC；重复注册会抛，所以只从 registerWallpaperEngine 调一次 */
function registerCustomIpc(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('we:pickCustom', async (event, options?: { startIn?: string }) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? getWin()
    /* 重启后配置里还留着上次的路径：先登记，再打开对话框 */
    const startIn = typeof options?.startIn === 'string' && path.isAbsolute(options.startIn) ? path.dirname(options.startIn) : undefined
    const dialogOptions: import('electron').OpenDialogOptions = {
      title: '选一张图片或视频当壁纸',
      buttonLabel: '用它当壁纸',
      properties: ['openFile'],
      filters: [
        { name: '图片与视频', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'mp4', 'webm', 'mov', 'mkv'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    }
    if (startIn && (await fsPromises.stat(startIn).catch(() => null))) dialogOptions.defaultPath = startIn
    const result = win ? await dialog.showOpenDialog(win, dialogOptions) : await dialog.showOpenDialog(dialogOptions)
    if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true }
    const granted = await grantCustom(result.filePaths[0])
    return { ...granted, path: result.filePaths[0] }
  })

  ipcMain.handle('we:customMedia', async (_event, options?: { path?: string }) => {
    const file = typeof options?.path === 'string' ? options.path : ''
    if (!file) return { ok: false, error: '还没选文件' }
    const granted = await grantCustom(file)
    return { ...granted, path: file }
  })

  ipcMain.handle('we:customClear', async () => {
    customAllow.clear()
    return { ok: true }
  })
}

/** 在 registerIpc() 里调一次；getWin 用来把 `ready` 推给渲染端 */
export function registerWallpaperEngine(getWin: () => BrowserWindow | null): void {
  const requireCjs = createRequire(__filename)
  const activate = requireCjs('./wepkg/mod-main.cjs') as (api: WeApi) => (() => void) | void
  const cleanup: (() => void)[] = []

  const api: WeApi = {
    rpc: {
      handle: (name, fn) => {
        ipcMain.handle(`we:${name}`, (_event, options) => fn(options))
      },
      send: (name, payload) => {
        const win = getWin()
        if (win && !win.isDestroyed()) {
          win.webContents.send(`we:${name}`, payload)
        }
      }
    },
    log: {
      info: (...args) => debugLog('[wallpaper]', ...args),
      error: (...args) => warnLog('wallpaper', args[1] ?? args[0])
    },
    onDispose: (fn) => cleanup.push(fn)
  }

  const teardown = activate(api)
  registerCustomIpc(getWin)
  dispose = () => {
    cleanup.forEach((fn) => {
      try {
        fn()
      } catch {
        /* 端口可能已经关了 */
      }
    })
    if (typeof teardown === 'function') {
      try {
        teardown()
      } catch {
        /* 同上 */
      }
    }
    stopCustomServer()
    dispose = null
  }
}

/** 退出前关掉扫描起的回环端口，别让进程被一个 http server 拽住 */
export function disposeWallpaperEngine(): void {
  dispose?.()
}
