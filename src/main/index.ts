import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { parseFile } from 'music-metadata'
import { FnosClient, FnosError, normalizeBase } from './fnos/client'
import type { FnUser } from './fnos/types'
import { deleteNasFile } from './nasfs'
import { clearCovers, listCovers } from './coverCache'
import {
  fillMissingLyrics,
  scanLocalHealth,
  scanNasHealth,
  setCoverDirGetter,
  type HealthProgress,
  type HealthReport
} from './health'
import { ApiSessions } from './platforms/api/sessions'
import { Updater } from './update'
import channel from './update-channel.json'
import type { UpdateAction } from '../shared/updates'
import { registerPlatformIpc } from './platforms'
import { cancelAll as cancelAllPlatformLogins } from './platforms/web'
import { MediaProxy } from './proxy'
import { ConfigStore, type AppConfig, type LocalTrack } from './store'
import { debugLog, warnLog } from './log'
import { disposeWallpaperEngine, registerWallpaperEngine } from './wewall'

type Reply<T> = { ok: true; data: T } | { ok: false; code: number; msg: string }

const AUDIO_EXTS = new Set([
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

/** 构建时烧进产物的版本号；界面/标题栏都以它为准，运行时读也不会有偏差 */
const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : app.getVersion()

// 升级或更改展示名时，沿用旧版的配置和 Chromium 会话。
if (app.isPackaged) {
  const profile = join(app.getPath('appData'), 'anc-music-desktop')
  app.setPath('userData', profile)
  app.setPath('sessionData', profile)
} else if (process.env['FN_DEV_UD']) {
  app.setPath('userData', process.env['FN_DEV_UD'])
  app.setPath('sessionData', process.env['FN_DEV_UD'])
}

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

/** 取窗口/托盘图标：优先 ico（任务栏最可靠），失败退回 png */
function appIconPath(): string {
  const packedIco = join(process.resourcesPath ?? '', 'icon.ico')
  if (app.isPackaged && existsSync(packedIco)) return packedIco
  const devIco = join(app.getAppPath(), 'build', 'icon.ico')
  if (existsSync(devIco)) return devIco
  return join(app.getAppPath(), 'build', 'icon.png')
}

/**
 * 封面缓存目录：打包版放软件安装目录（用户要求），目录不可写时退回 userData。
 * dev 模式直接用 userData。
 */
function coverCacheDir(): string {
  const fallback = join(app.getPath('userData'), 'cover-cache')
  if (!app.isPackaged) return fallback
  try {
    const dir = join(dirname(app.getPath('exe')), 'cover-cache')
    mkdirSync(dir, { recursive: true })
    const probe = join(dir, '.write-test')
    writeFileSync(probe, '1')
    rmSync(probe, { force: true })
    return dir
  } catch {
    return fallback
  }
}

const store = new ConfigStore()
const client = new FnosClient(store.all().deviceId)
const mediaAccess = randomUUID()
let authRevision = 0
let scanRevision = 0
let chosenDirectory: string | undefined
function checkScan(revision: number): void {
  if (revision !== scanRevision) throw new FnosError(-1, '曲库已更改，未覆盖当前内容')
}

/* 曲库体检（v2.11.2）：同一时间只跑一轮；报告落盘在 userData，重启后还能看上一次的结论 */
let healthBusy = false
let healthFilling = false
let healthCancel = false
const healthSessions = new ApiSessions()
/* 体检要知道「已抽过的封面缓存」在哪，避免把抽过的封面又判成没封面 */
setCoverDirGetter(() => coverCacheDir())
let healthLast: Partial<Record<'local' | 'nas', HealthReport>> | null = null

function healthFilePath(): string {
  return join(app.getPath('userData'), 'health-report.json')
}

function loadHealthReports(): Partial<Record<'local' | 'nas', HealthReport>> {
  if (healthLast) return healthLast
  try {
    const raw = readFileSync(healthFilePath(), 'utf8')
    healthLast = JSON.parse(raw) as Partial<Record<'local' | 'nas', HealthReport>>
  } catch {
    healthLast = {}
  }
  return healthLast
}

function saveHealthReport(report: HealthReport): void {
  const all = { ...loadHealthReports(), [report.scope]: report }
  healthLast = all
  try {
    writeFileSync(healthFilePath(), JSON.stringify(all), 'utf8')
  } catch {
    /* 写不进盘只影响下次启动的回看，不影响本次结论 */
  }
}

// 临时诊断：任何未捕获异常都打印出来（v2.7 冒烟测试）
process.on('uncaughtException', (e) => warnLog('[fatal]', e))
process.on('unhandledRejection', (e) => warnLog('[fatal-async]', e))

let win: BrowserWindow | null = null
let tray: Tray | null = null
let lyricWin: BrowserWindow | null = null
let lyricBarBounds: Electron.Rectangle | null = null
let proxy: MediaProxy | null = null
let quitting = false

/** v2.11.3：GPU 健康状态（给设置页展示 / 重试硬件加速用） */
const gpuInfo: { lowPerf: boolean; fails: number; lastReason?: string; lastAt?: number } = {
  lowPerf: false,
  fails: 0
}
/** 重置 GPU 崩溃计数（下次启动重试硬件加速） */
const gpuRetryFn: { run: (() => boolean) | null } = { run: null }

async function guard<T>(fn: () => Promise<T>): Promise<Reply<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    if (e instanceof FnosError) return { ok: false, code: e.code, msg: e.message }
    return { ok: false, code: -1, msg: e instanceof Error ? e.message : '未知错误' }
  }
}

client.onUnauthorized = () => {
  client.token = ''
  try { store.patch({ token: undefined }) } catch (err) { warnLog('auth:expired', err) }
  win?.webContents.send('auth:expired')
}

async function autoConnect(): Promise<{ user: FnUser; baseUrl: string } | null> {
  const cfg = store.all()
  const revision = ++authRevision
  const trial = new FnosClient(client.deviceId)
  if (!cfg.keepLogin) {
    // 没勾「保持登录」：不自动进，凭据只在本次进程内有效
    debugLog('[auto-connect] skip: keep-login off')
    return null
  }
  if (!cfg.baseUrl) {
    debugLog('[auto-connect] skip: no baseUrl')
    return null
  }
  trial.baseUrl = cfg.baseUrl

  if (cfg.token) {
    trial.token = cfg.token
    try {
      const user = await trial.me()
      if (revision !== authRevision) return null
      client.baseUrl = trial.baseUrl
      client.token = trial.token
      return { user, baseUrl: cfg.baseUrl }
    } catch (e) {
      debugLog('[auto-connect] saved token invalid:', e instanceof Error ? e.message : e)
      if (revision !== authRevision) return null
      trial.token = ''
    }
  }
  if (cfg.username && cfg.password) {
    try {
      const res = await trial.login(cfg.username, cfg.password, cfg.accessCode)
      const user = res.user ?? (await trial.me())
      if (revision !== authRevision) return null
      store.patch({ token: trial.token })
      client.baseUrl = trial.baseUrl
      client.token = trial.token
      debugLog('[auto-connect] silent re-login with saved credentials OK')
      return { user, baseUrl: cfg.baseUrl }
    } catch (e) {
      debugLog('[auto-connect] silent re-login failed:', e instanceof Error ? e.message : e)
      return null
    }
  }
  debugLog('[auto-connect] no saved credentials')
  return null
}

/**
 * 登录页可预填的内容。
 * 没勾「保持登录 / 记住用户名」时一律返回空串 ——
 * 这样全新安装（或卸载重装后残留了 config.json）的登录页永远是干净的空白表单。
 */
function loginPrefill(): Omit<AppConfig, 'token' | 'password' | 'accessCode'> {
  const view = store.publicView()
  const cfg = store.all()
  return {
    ...view,
    baseUrl: cfg.keepLogin || cfg.rememberUser ? view.baseUrl : '',
    username: cfg.rememberUser ? view.username : ''
  }
}

/** 全局媒体键：不聚焦窗口也能上/下一首、播放暂停（被别的软件占用时静默跳过） */
function registerMediaKeys(): void {
  const fire = (action: 'toggle' | 'next' | 'prev'): void => {
    if (win && !win.isDestroyed()) win.webContents.send('media:key', action)
  }
  const pairs: Array<[string, 'toggle' | 'next' | 'prev']> = [
    ['MediaPlayPause', 'toggle'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev']
  ]
  for (const [key, action] of pairs) {
    try {
      if (!globalShortcut.isRegistered(key)) globalShortcut.register(key, () => fire(action))
    } catch (e) {
      warnLog('[media] shortcut register failed', key + ' ' + String(e))
    }
  }
}
/**
 * 桌面歌词浮窗（v2.10.191）：无边框 + 透明 + 置顶 + 不进任务栏。
 * 载入同一个 index.html，用 ?ancLyric=1 让渲染层走精简歌词条视图。
 * 它不跑播放器（独立窗口没有 audio 实例），歌词/曲名由主窗口经 IPC 推进来。
 */
function createLyricWindow(): BrowserWindow {
  if (lyricWin && !lyricWin.isDestroyed()) return lyricWin
  const w = new BrowserWindow({
    width: 480,
    height: 122,
    minWidth: 300,
    minHeight: 86,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    title: 'Anc 桌面歌词',
    icon: appIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })
  // 'screen-saver' 层才能压在别的全屏应用（PPT / 浏览器全屏 / 游戏窗口化）上面
  w.setAlwaysOnTop(true, 'screen-saver')
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  // 位置记忆（本进程内）：关掉再开会回到上次拖到的地方
  if (lyricBarBounds) {
    w.setBounds(lyricBarBounds)
  } else {
    // 默认落在主窗口上沿偏右（避免压到底部任务栏和右下角常驻托盘），之后由用户自己拖
    try {
      const base = win?.getBounds()
      const x = base ? base.x + Math.round(base.width * 0.35) : 900
      const y = base ? base.y + 72 : 80
      w.setPosition(Math.round(x), Math.round(y))
    } catch {
      /* 屏幕信息拿不到就用系统默认位置 */
    }
  }

  protectWindow(w)
  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  if (devUrl) void w.loadURL(`${devUrl}${devUrl.includes('?') ? '&' : '?'}ancLyric=1`)
  else void w.loadFile(join(__dirname, '../renderer/index.html'), { query: { ancLyric: '1' } })

  // 透明窗口在部分 Windows 显卡下不会触发 ready-to-show，这里用 did-finish-load + 兜底定时器双保险
  const reveal = (): void => {
    if (!w || w.isDestroyed()) return
    if (!w.isVisible()) w.showInactive()
    win?.webContents.send('desklyric:open', true)
  }
  w.once('ready-to-show', reveal)
  w.webContents.once('did-finish-load', () => setTimeout(reveal, 60))
  setTimeout(reveal, 1500)
  w.on('close', () => {
    try {
      lyricBarBounds = w.getBounds()
    } catch {
      /* 记不下位置不影响关闭 */
    }
  })
  w.on('closed', () => {
    lyricWin = null
    win?.webContents.send('desklyric:open', false)
  })
  lyricWin = w
  return w
}

function toggleLyricWindow(force?: boolean): boolean {
  const open = Boolean(lyricWin && !lyricWin.isDestroyed() && lyricWin.isVisible())
  const want = typeof force === 'boolean' ? force : !open
  if (want) {
    const w = createLyricWindow()
    if (!w.isVisible()) w.showInactive()
    win?.webContents.send('desklyric:open', true)
    return true
  }
  if (lyricWin && !lyricWin.isDestroyed()) lyricWin.close()
  return false
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 1000,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#0b0b10',
    title: 'Anc',
    icon: appIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  Menu.setApplicationMenu(null)

  win.once('ready-to-show', () => win?.show())

  win.on('close', (e) => {
    if (!quitting && store.all().minimizeToTray) {
      e.preventDefault()
      win?.hide()
    }
  })

  win.on('closed', () => {
    win = null
  })

  protectWindow(win)
  const devUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
  /**
   * 自测开关：`electron . --anc-debug` 时给页面挂 `?ancDebug=1`，
   * 渲染层据此才暴露 window.__ancPlayer（帧率基准脚本要注入假现场）。
   * 正常启动 / 安装后启动都不会带这个参数，调试钩子对用户不可见。
   */
  const debugHook = !app.isPackaged && process.argv.includes('--anc-debug')
  if (devUrl) void win.loadURL(`${devUrl}${debugHook ? (devUrl.includes('?') ? '&' : '?') + 'ancDebug=1' : ''}`)
  else
    void win.loadFile(join(__dirname, '../renderer/index.html'), debugHook ? { query: { ancDebug: '1' } } : undefined)
}

function createTray(): void {
  const iconPath = appIconPath()
  if (!existsSync(iconPath)) return
  const img = nativeImage.createFromPath(iconPath)
  tray = new Tray(img.resize({ width: 18, height: 18 }))
  tray.setToolTip('Anc')
  const refresh = (): void => {
    tray?.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: '显示主界面',
          click: () => {
            win?.show()
            win?.focus()
          }
        },
        { type: 'separator' },
        {
          label: '退出',
          click: () => {
            quitting = true
            app.quit()
          }
        }
      ])
    )
  }
  refresh()
  tray.on('click', () => {
    win?.isVisible() ? win.hide() : (win?.show(), win?.focus())
  })
}

function webLink(input: unknown): string | undefined {
  if (typeof input !== 'string' || input.length > 4096 || /[\x00-\x1f\\]/u.test(input)) return
  try {
    const parsed = new URL(input)
    if (parsed.username || parsed.password || !['http:', 'https:'].includes(parsed.protocol)) return
    return parsed.href
  } catch { return }
}

function protectWindow(window: BrowserWindow): void {
  const contents = window.webContents
  contents.setWindowOpenHandler(({ url }) => {
    const target = webLink(url)
    if (target) void shell.openExternal(target).catch(() => {})
    return { action:'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    const dev = !app.isPackaged && process.env['ELECTRON_RENDERER_URL']
    if (dev && webLink(url) && new URL(url).origin === new URL(dev).origin) return
    event.preventDefault()
    const target = webLink(url)
    if (target) void shell.openExternal(target).catch(() => {})
  })
  contents.on('will-attach-webview', event => event.preventDefault())
}

const updater = new Updater({
  channel, current:APP_VERSION, directory:join(app.getPath('userData'), 'online-updates'),
  notify: state => {
    if (win && !win.isDestroyed()) win.webContents.send('update:changed',state)
  },
  launch: async (file, restart) => {
    if (!app.isPackaged || process.platform !== 'win32' || process.arch !== 'x64') throw Error('unsupported')
    const args = ['--updated','/S','/currentuser']
    if (restart) args.push('--force-run')
    // NSIS 的 /D 必须是最后一个参数，路径不能额外加引号。
    args.push('/D=' + dirname(process.execPath))
    await new Promise<void>((resolve, reject) => {
      const child = spawn(file,args,{ detached:true, windowsHide:true, windowsVerbatimArguments:true,
        argv0:'"' + file + '"', stdio:'ignore' })
      child.once('error', reject)
      child.once('spawn', () => { child.unref(); resolve() })
    })
    if (restart) app.quit()
  }
})

function scheduleUpdateCheck(): void {
  if (!app.isPackaged) return
  setTimeout(() => {
    const state = updater.view()
    if (state.auto && state.status === 'idle' && !quitting) void updater.action('check')
  }, 25_000).unref()
}

function registerIpc(): void {
  function checkMain(event: Electron.IpcMainInvokeEvent): void {
    if (event.sender !== win?.webContents || !event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
      throw Error('请求来源无效')
    }
  }
  ipcMain.handle('update:state', event => { checkMain(event); return updater.view() })
  ipcMain.handle('update:auto', (event, enable: boolean) => {
    checkMain(event)
    return updater.setAuto(enable === true)
  })
  ipcMain.handle('update:action', async (event, action: UpdateAction) => {
    checkMain(event)
    if (action === 'restart' || action === 'atQuit') {
      if (!win || updater.view().status !== 'ready') return updater.view()
      const later = action === 'atQuit'
      const reply = await dialog.showMessageBox(win, {
        type:'question', title:'Anc', message: later ? '退出播放器时安装更新？' : '现在重启并安装更新？',
        detail:later ? '当前播放会继续，下次退出时自动安装。' : '播放将暂停，更新完成后重新打开播放器。',
        buttons: [later ? '退出时安装' : '重启更新','取消'], defaultId:1,cancelId:1
      })
      if (reply.response !== 0) return updater.view()
    }
    return updater.action(action)
  })

  ipcMain.handle('app:info', () => ({
    version: APP_VERSION,
    proxyPort: proxy?.port ?? 0,
    platform: process.platform
  }))

  // v2.11.3：当前渲染模式（硬件/软件）与 GPU 崩溃计数
  ipcMain.handle('app:gpu-info', () => ({
    accelerated: !gpuInfo.lowPerf,
    lowPerf: gpuInfo.lowPerf,
    fails: gpuInfo.fails,
    lastReason: gpuInfo.lastReason ?? null,
    lastAt: gpuInfo.lastAt ?? null
  }))

  // 清掉崩溃计数并重启：想强制再试一次硬件加速时用
  ipcMain.handle('app:gpu-retry', () => {
    const ok = gpuRetryFn.run ? gpuRetryFn.run() : false
    return { ok }
  })

  ipcMain.handle('auth:status', async () =>
    guard(async () => {
      const cfg = store.all()
      return {
        connected: Boolean(client.token),
        baseUrl: cfg.keepLogin || cfg.rememberUser ? cfg.baseUrl : '',
        username: cfg.rememberUser ? cfg.username : '',
        hasSaved: Boolean(cfg.keepLogin && cfg.baseUrl && cfg.username && cfg.password),
        config: loginPrefill()
      }
    })
  )

  ipcMain.handle('auth:auto', async () =>
    guard(async () => {
      const result = await autoConnect()
      return { result, config: loginPrefill(), proxyPort: proxy?.port ?? 0 }
    })
  )

  ipcMain.handle(
    'auth:login',
    async (
      _e,
      payload: {
        baseUrl: string
        username: string
        password: string
        accessCode?: string
        remember?: boolean
        keepLogin?: boolean
        rememberUser?: boolean
      }
    ) =>
      guard(async () => {
        const base = normalizeBase(payload.baseUrl)
        const keepLogin = payload.keepLogin !== false
        const rememberUser = payload.rememberUser !== false
        const revision = ++authRevision
        const trial = new FnosClient(client.deviceId)
        trial.baseUrl = base
        const res = await trial.login(payload.username, payload.password, payload.accessCode || undefined)
        const user = res.user ?? (await trial.me())
        if (revision !== authRevision) throw new FnosError(-1, '登录请求已取消')
        store.patch({
          baseUrl: base,
          username: payload.username,
          token: trial.token,
          // 不勾保持登录：只在内存里留到本次关闭，磁盘上不写密码
          password: keepLogin ? payload.password : undefined,
          accessCode: keepLogin ? payload.accessCode || undefined : undefined,
          keepLogin,
          rememberUser
        })
        client.baseUrl = base
        client.token = trial.token
        return { user, baseUrl: base, config: loginPrefill() }
      })
  )

  ipcMain.handle(
    'auth:logout',
    async () =>
      await guard(async () => {
        store.patch({ token: undefined, password: undefined, accessCode: undefined, keepLogin: false })
        const revision = ++authRevision
        await client.logout()
        if (revision === authRevision) client.baseUrl = ''
        return { config: loginPrefill() }
      })
  )

  // 彻底忘记本机登录信息：把地址、用户名、密码、令牌和两个记住开关一起清掉，
  // 用于注销 / 把软件交给别人前复位成「全新安装」的样子
  ipcMain.handle(
    'auth:forget',
    async () =>
      await guard(async () => {
        store.patch({
          baseUrl: '',
          username: '',
          token: undefined,
          password: undefined,
          accessCode: undefined,
          keepLogin: false,
          rememberUser: false
        })
        ++authRevision
        client.token = ''
        client.baseUrl = ''
        return { config: loginPrefill() }
      })
  )

  ipcMain.handle('api:call', async (_e, payload: { path: string; method?: string; query?: Record<string, unknown>; body?: unknown; timeout?: number }) =>
    guard(async () => {
      const path = String(payload?.path ?? '')
      if (!path.startsWith('/') || path.includes('..')) throw new FnosError(-1, '非法接口路径')
      return await client.raw(path, {
        method: payload.method ?? 'GET',
        query: payload.query as Record<string, string | number> | undefined,
        body: payload.body,
        timeout: typeof payload.timeout === 'number' && payload.timeout > 0 ? payload.timeout : undefined
      })
    })
  )

  // 拍点分析需要整首音频的原始字节；渲染层是 file:// 页面，安全策略不允许它直接 fetch
  // http://127.0.0.1，所以由主进程代取。只放行本机代理的 /stream 与 /local/stream。
  ipcMain.handle('beat:audio', async (_e, url: string) => {
    try {
      const u = new URL(String(url))
      if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null
      if (u.pathname !== '/stream' && u.pathname !== '/local/stream') return null
      const p = proxy?.port ?? 0
      if (!p) return null
      u.port = String(p)
      const r = await fetch('http://127.0.0.1:' + p + u.pathname + u.search, { headers: { 'x-anc-client': mediaAccess } })
      if (!r.ok) return null
      return new Uint8Array(await r.arrayBuffer())
    } catch {
      return null
    }
  })

  // 莫奈背景要逐像素 getImageData，而渲染层是 file:// 页面、封面走 http://127.0.0.1 代理，
  // canvas 会被判跨源污染、读不回像素。所以由主进程把封面取成 dataURL 再交给烘焙 ——
  // Folia 的 mon etBackground 也是先把图读成 DataURL 才进 canvas 的。
  ipcMain.handle('image:data-url', async (_e, url: string) => {
    try {
      const u = new URL(String(url))
      if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost') return null
      if (u.pathname !== '/cover' && u.pathname !== '/local/cover') return null
      const p = proxy?.port ?? 0
      if (!p) return null
      u.port = String(p)
      const r = await fetch('http://127.0.0.1:' + p + u.pathname + u.search, { headers: { 'x-anc-client': mediaAccess } })
      if (!r.ok) return null
      const type = r.headers.get('content-type') ?? 'image/jpeg'
      if (!type.startsWith('image/')) return null
      const buf = Buffer.from(await r.arrayBuffer())
      if (buf.length > 24 * 1024 * 1024) return null
      return `data:${type};base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  })

  /* ------------------------------------------------------------------ *
   * 莫奈的「自选全局背景图」（Folia 的 backgroundSource = uploaded-global）
   * 存在 userData 下，读取时给 dataURL，渲染层不用碰文件系统。
   * ------------------------------------------------------------------ */
  const MONET_MIME: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp'
  }
  const monetPath = (ext: string): string => join(app.getPath('userData'), `monet-bg.${ext}`)
  const readMonet = (): string | null => {
    for (const ext of Object.keys(MONET_MIME)) {
      const p = monetPath(ext)
      if (!existsSync(p)) continue
      try {
        const buf = readFileSync(p)
        return `data:${MONET_MIME[ext]};base64,${buf.toString('base64')}`
      } catch {
        return null
      }
    }
    return null
  }

  ipcMain.handle('monet:get', async () => readMonet())

  ipcMain.handle('monet:choose', async () => {
    if (!win) return null
    const r = await dialog.showOpenDialog(win, {
      title: '选择背景图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    const src = r.filePaths[0]
    const ext = (extname(src).slice(1) || 'jpg').toLowerCase()
    if (!MONET_MIME[ext]) throw new Error('不支持的图片格式')
    const tmp = monetPath(randomUUID() + '.tmp')
    try {
      const info = await stat(src)
      if (!info.isFile() || !info.size || info.size > 24 * 1024 * 1024) throw new Error('无效的图片大小')
      const buf = await readFile(src)
      const valid = ext === 'webp'
        ? buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'
        : !nativeImage.createFromBuffer(buf).isEmpty()
      if (!valid) throw new Error('无效的图片')
      // A failed import must leave the last selected picture available.
      await writeFile(tmp, buf, { flag: 'wx' })
      await rename(tmp, monetPath(ext))
      for (const k of Object.keys(MONET_MIME)) {
        if (k !== ext) await rm(monetPath(k), { force: true })
      }
      win?.webContents.send('monet:changed')
      return `data:${MONET_MIME[ext]};base64,${buf.toString('base64')}`
    } catch {
      await rm(tmp, { force: true }).catch(() => undefined)
      throw new Error('背景图片无法保存')
    }
  })

  ipcMain.handle('monet:clear', async () => {
    for (const k of Object.keys(MONET_MIME)) {
      const p = monetPath(k)
      if (existsSync(p)) rmSync(p, { force: true })
    }
    win?.webContents.send('monet:changed')
    return true
  })

  ipcMain.handle('config:patch', (_e, patch: Record<string, unknown>) =>
    guard(async () => {
      const allowed = [
        'theme',
        'volume',
        'minimizeToTray',
        'rememberPlayback',
        'lyricSource',
        'eqOn',
        'eqBands',
        'crossfadeSec',
        'immersiveParams',
        'collagePaused',
        'playMode',
        'lyricsView',
        'nowPlayingStyle',
        // 全屏沉浸：样式档位与每档微调参数都要能落盘
        'immersiveStyle',
        'immersiveSpace',
        'immersiveTuning',
        // 第三维：背景类型与它的参数、歌词样式的公共参数
        'immersiveBgMode',
        'immersiveBgTuning',
        'immersiveLyric',
        // Folia「字体」「字幕」两页的全局设置（17 档共用）
        'immersiveText',
        'collageEffectMode',
        'collageEffect',
        'collageEffects',
        'collageSpeed',
        'collageRotateSec',
        'coverCacheLimitGB'
      ] as const
      const next: Record<string, unknown> = {}
      for (const key of allowed) if (key in patch) next[key] = patch[key]
      if (!Object.keys(next).length) throw new Error('该项设置不可更改')
      store.patch(next)
      return loginPrefill()
    })
  )

  // ---------- 本地音乐曲库 ----------

  ipcMain.handle('local:choose-folder', async () => {
    if (!win) return null
    const res = await dialog.showOpenDialog(win, {
      title: '选择音乐文件夹',
      properties: ['openDirectory']
    })
    chosenDirectory = res.canceled ? undefined : res.filePaths[0]
    return chosenDirectory ?? null
  })

  ipcMain.handle('local:list', () =>
    guard(async () => {
      const cfg = store.all()
      return { folders: cfg.localFolders ?? [], tracks: cfg.localTracks ?? [] }
    })
  )

  ipcMain.handle('local:rescan', () =>
    guard(async () => {
      const folders = store.all().localFolders ?? []
      const revision = ++scanRevision
      const tracks: LocalTrack[] = []
      const cc = { n: 0, seen: new Set<string>() }
      for (const f of folders) await scanLocalFolder(f, 0, tracks, cc)
      tracks.sort((a, b) => a.artistName.localeCompare(b.artistName, 'zh') || a.title.localeCompare(b.title, 'zh'))
      checkScan(revision)
      store.patch({ localTracks: tracks })
      return { folders, tracks }
    })
  )

  ipcMain.handle('local:add-folder', async (_e, folder: string) =>
    guard(async () => {
      if (!folder || (folder !== chosenDirectory && !store.all().localFolders?.includes(folder))) throw new FnosError(-1, '请重新选择音乐文件夹')
      if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new FnosError(-1, '文件夹不存在')
      const revision = ++scanRevision
      const folders = store.all().localFolders ?? []
      const next = folders.includes(folder) ? folders : [...folders, folder]
      const tracks: LocalTrack[] = []
      const cc = { n: 0, seen: new Set<string>() }
      for (const f of next) await scanLocalFolder(f, 0, tracks, cc)
      tracks.sort((a, b) => a.artistName.localeCompare(b.artistName, 'zh') || a.title.localeCompare(b.title, 'zh'))
      checkScan(revision)
      chosenDirectory = undefined
      store.patch({ localFolders: next, localTracks: tracks })
      return { folders: next, tracks }
    })
  )

  ipcMain.handle('local:remove-folder', (_e, folder: string) =>
    guard(async () => {
      ++scanRevision
      const folders = (store.all().localFolders ?? []).filter((f) => f !== folder)
      const tracks = (store.all().localTracks ?? []).filter((track) =>
        folders.some((root) => {
          const path = relative(root, track.localPath)
          return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
        })
      )
      store.patch({ localFolders: folders, localTracks: tracks })
      return { folders, tracks }
    })
  )

  // 资源管理器定位 / 打开文件夹
  ipcMain.handle('local:reveal', (_e, filePath: string) =>
    guard(async () => {
      if (!store.all().localTracks?.some(t => t.localPath === filePath) || !existsSync(filePath)) {
        throw new FnosError(-1, '文件不存在或已移出曲库')
      }
      shell.showItemInFolder(filePath)
      return true
    })
  )

  ipcMain.handle('local:open-folder', (_e, folder: string) =>
    guard(async () => {
      if (!store.all().localFolders?.includes(folder) || !(await stat(folder).catch(() => null))?.isDirectory()) {
        throw new FnosError(-1, '文件夹不存在或已移出曲库')
      }
      const error = await shell.openPath(folder)
      if (error) throw new FnosError(-1, '无法打开文件夹')
      return true
    })
  )

  // 许可目录由主进程指定，页面无需传入本地路径。
  ipcMain.handle('app:open-licenses', () =>
    guard(async () => {
      const folder = app.isPackaged ? join(process.resourcesPath, 'lyrics') : join(app.getAppPath(), 'vendor')
      const error = await shell.openPath(folder)
      if (error) throw new FnosError(-1, '无法打开许可文件夹')
      return true
    })
  )

  // 用系统浏览器打开外部页面（Apple Music 全曲跳转这类场景只放行 http(s)）
  ipcMain.handle('app:open-external', (_e, url: string) =>
    guard(async () => {
      const target = webLink(url)
      if (!target) throw new FnosError(-1, '链接无效')
      await shell.openExternal(target)
      return true
    })
  )

  // 从本地音乐库移除单曲；deleteFile=true 时把物理文件移到回收站
  ipcMain.handle('local:remove-track', (_e, filePath: string, deleteFile?: boolean) =>
    guard(async () => {
      if (!filePath) throw new FnosError(-1, '缺少文件路径')
      const cfg = store.all()
      if (!cfg.localTracks?.some(t => t.localPath === filePath)) throw new FnosError(-1, '文件已不在曲库中')
      let trashed = false
      if (deleteFile && existsSync(filePath)) {
        await shell.trashItem(filePath)
        trashed = true
      }
      ++scanRevision
      const tracks = (store.all().localTracks ?? []).filter(t => t.localPath !== filePath)
      store.patch({ localTracks: tracks })
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('local:changed')
      return { folders: store.all().localFolders ?? [], tracks, trashed }
    })
  )

  // ---------- 曲库体检（v2.11.2）----------
  ipcMain.handle('health:latest', () => guard(async () => loadHealthReports()))
  ipcMain.handle('health:cancel', () => guard(async () => {
    healthCancel = true
    return true
  }))
  ipcMain.handle('health:scan', (_e, scope: 'local' | 'nas') =>
    guard(async () => {
      if (healthBusy) throw new FnosError(-1, '已经在体检了，先等这一轮跑完（或点取消）')
      healthBusy = true
      healthCancel = false
      const send = (p: HealthProgress): void => {
        for (const w of BrowserWindow.getAllWindows()) w.webContents.send('health:progress', p)
      }
      try {
        let report: HealthReport
        if (scope === 'nas') {
          if (!client.token) throw new FnosError(-1, '还没连上 NAS，先登录再体检 NAS 曲库')
          report = await scanNasHealth(client, { shouldCancel: () => healthCancel, onProgress: send })
        } else {
          const tracks = (store.all().localTracks ?? []) as LocalTrack[]
          if (!tracks.length) throw new FnosError(-1, '本地曲库是空的：先去「本地音乐」加文件夹并扫描')
          report = await scanLocalHealth(tracks, { shouldCancel: () => healthCancel, onProgress: send })
        }
        saveHealthReport(report)
        return report
      } finally {
        healthBusy = false
        healthCancel = false
      }
    })
  )
  ipcMain.handle(
    'health:fix-lyrics',
    (_e, items: { title: string; artist: string; durationSec?: number }[]) =>
      guard(async () => {
        if (healthFilling) throw new FnosError(-1, '补词正在进行')
        healthFilling = true
        healthCancel = false
        try {
          return await fillMissingLyrics(items ?? [], {
            neteaseCookie: healthSessions.get('netease') ?? '',
            shouldCancel: () => healthCancel,
            onProgress: (done, total, title) => {
              for (const w of BrowserWindow.getAllWindows())
                w.webContents.send('health:fill-progress', { done, total, title })
            }
          })
        } finally {
          healthFilling = false
          healthCancel = false
        }
      })
  )

  // 删除 NAS 曲库里的歌：飞牛音乐接口没有删除能力，只能落 NAS 文件系统（WebDAV DELETE）
  ipcMain.handle('nas:delete-track', (_e, guid: string, pathHint?: string) =>
    guard(async () => {
      if (typeof guid !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(guid) || !client.token) {
        throw new FnosError(-1, '请登录飞牛并选择飞牛曲库中的歌曲')
      }
      // 以当前账号的实时元数据为准，不能直接使用旧队列或渲染进程传来的路径。
      const account = client.token
      const md = await client.raw<{ guid?: string; audioSpec?: { path?: string } }>('/track/metadata', {
        query: { guid }
      })
      const nasPath = md?.audioSpec?.path
      if (account !== client.token || (md?.guid && md.guid !== guid) || (pathHint && pathHint !== nasPath)) {
        throw new FnosError(-1, '飞牛账号或文件位置已变化，请刷新曲库后重新选择')
      }
      if (!nasPath || !/^\/vol\d+\/[^/]+\/[^/]+\/.+/.test(nasPath) ||
          nasPath.split('/').slice(1).some(part => !part || part === '.' || part === '..') ||
          !AUDIO_EXTS.has(extname(nasPath).toLowerCase())) {
        throw new FnosError(-1, '无法确认飞牛音频文件的位置，已取消删除')
      }
      const cfg = store.all()
      let res
      try {
        res = await deleteNasFile(
          { baseUrl: client.baseUrl || cfg.baseUrl, username: cfg.username, password: cfg.password ?? '' },
          nasPath
        )
      } catch (e) {
        warnLog('[nas:delete] failed', `${nasPath} :: ${e instanceof Error ? e.message : e}`)
        throw e
      }
      warnLog('[nas:delete] ok', `${nasPath} via=${res.via}`)
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('nas:changed')
      return res
    })
  )

  // 让飞牛音乐重新扫描音乐库：外部改动（回收站还原、别的客户端删歌）不会自动进索引，
  // 只有触发一次 /shared-library/scan 才会重算，扫描完成后再让界面刷新
  ipcMain.handle('nas:rescan', () =>
    guard(async () => {
      const libs = await client.raw<{
        list?: { guid: string; path: string; contentLastChangedAt?: number }[]
      }>('/shared-library/list')
      const list = libs?.list ?? []
      if (!list.length) throw new FnosError(-1, '飞牛音乐里没有找到音乐库')
      const before = new Map(list.map((l) => [l.guid, l.contentLastChangedAt ?? 0]))
      for (const l of list) {
        await client.raw('/shared-library/scan', { method: 'POST', body: { guid: l.guid } })
      }
      const started = Date.now()
      let changed = false
      // 扫描是异步任务：轮询 contentLastChangedAt，变更即认为索引已重算
      while (Date.now() - started < 45000) {
        await new Promise((r) => setTimeout(r, 1500))
        const d = await client.raw<{ list?: { guid: string; contentLastChangedAt?: number }[] }>(
          '/shared-library/list'
        )
        const now = d?.list ?? []
        changed = now.some((l) => (l.contentLastChangedAt ?? 0) !== before.get(l.guid))
        if (changed) break
      }
      if (changed) await new Promise((r) => setTimeout(r, 1200))
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('nas:changed')
      return { scanOk: true, libraries: list.length, changed, elapsedMs: Date.now() - started }
    })
  )

  // ---------- 封面缓存 ----------

  ipcMain.handle('covercache:stats', () =>
    guard(async () => {
      const dir = proxy?.getCoverCacheDir()
      if (!dir || !existsSync(dir)) return { count: 0, bytes: 0, dir: '' }
      const covers = await listCovers(dir)
      return { count: covers.length, bytes: covers.reduce((sum, item) => sum + item.size, 0), dir }
    })
  )

  ipcMain.handle('covercache:clear', () =>
    guard(async () => {
      const dir = proxy?.getCoverCacheDir()
      if (dir && existsSync(dir)) await clearCovers(dir)
      return true
    })
  )

  ipcMain.handle('win:minimize', () => win?.minimize())
  ipcMain.handle('win:toggle-maximize', () => {
    if (!win) return false
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  // 系统级全屏：DOM 全屏在无边框窗口里不一定收起任务栏，这里直接交给 Electron
  ipcMain.handle('win:set-fullscreen', (_e, flag: boolean) => {
    if (!win) return false
    win.setFullScreen(Boolean(flag))
    return win.isFullScreen()
  })
  ipcMain.handle('win:close', () => win?.close())
  ipcMain.handle('win:is-maximized', () => win?.isMaximized() ?? false)

  // 桌面歌词浮窗：开/关 + 主窗口把歌词状态推进去
  ipcMain.handle('desklyric:toggle', (_e, force?: boolean) => toggleLyricWindow(force))
  ipcMain.handle(
    'desklyric:is-open',
    () => Boolean(lyricWin && !lyricWin.isDestroyed() && lyricWin.isVisible())
  )
  ipcMain.handle('desklyric:debug', () => {
    if (!lyricWin || lyricWin.isDestroyed()) return null
    return {
      bounds: lyricWin.getBounds(),
      visible: lyricWin.isVisible(),
      alwaysOnTop: lyricWin.isAlwaysOnTop(),
      opacity: lyricWin.getOpacity(),
      minimizable: lyricWin.isMinimizable(),
      main: win?.getBounds() ?? null,
      display: {
        bounds: screen.getPrimaryDisplay().bounds,
        workArea: screen.getPrimaryDisplay().workArea,
        scale: screen.getPrimaryDisplay().scaleFactor
      }
    }
  })
  ipcMain.on('desklyric:push', (_e, payload: unknown) => {
    if (lyricWin && !lyricWin.isDestroyed()) lyricWin.webContents.send('desklyric:data', payload)
  })
  ipcMain.on('desklyric:close', () => toggleLyricWindow(false))
  // 浮窗里点关闭/锁定，交给主窗口持久化
  ipcMain.on('desklyric:locked', (_e, locked: boolean) => {
    if (lyricWin && !lyricWin.isDestroyed()) lyricWin.setResizable(!locked)
  })

  // 多平台账号（网易云 / 酷狗 / QQ / Spotify / Apple / 汽水）
  registerPlatformIpc(() => win)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // 智能 GPU 策略（v2.11.3）：默认启用硬件加速（液态玻璃 UI 依赖 GPU 渲染）。
  // 老版逻辑是「崩溃一次就永久写标记 → 之后每次都以软件渲染启动」，一次偶发崩溃（驱动更新、
  // 远程桌面切换、拔外接屏）就会把用户长期钉在 CPU 合成上，hero 拼贴墙的模糊动画直接卡成 PPT。
  // 现在改成计数重试：连续 2 次 GPU 崩溃才降级软件渲染 + 轻量视觉；
  // 硬件模式下稳定跑满 90 秒就清零计数，下次崩溃又能重新试一次硬件。
  const gpuStateFile = join(app.getPath('userData'), 'gpu-state.json')
  const legacyGpuFlag = join(app.getPath('userData'), 'gpu-failed.flag')
  const GPU_FAIL_LIMIT = 2
  type GpuState = { fails: number; lastReason?: string; lastAt?: number }
  const readGpuState = (): GpuState => {
    try {
      const raw = JSON.parse(readFileSync(gpuStateFile, 'utf8')) as Partial<GpuState>
      return { fails: Math.max(0, Number(raw?.fails) || 0), lastReason: raw?.lastReason, lastAt: raw?.lastAt }
    } catch {
      return { fails: 0 }
    }
  }
  const writeGpuState = (s: GpuState): void => {
    try {
      writeFileSync(gpuStateFile, JSON.stringify(s))
    } catch {
      /* ignore */
    }
  }
  let gpuState = readGpuState()
  if (existsSync(legacyGpuFlag)) {
    // 老版本的空标记文件迁移成「1 次失败」（还没到降级线，这次照样上硬件）
    if (!gpuState.fails) {
      gpuState = { fails: 1, lastReason: 'legacy-flag', lastAt: Date.now() }
      writeGpuState(gpuState)
    }
    try {
      rmSync(legacyGpuFlag, { force: true })
    } catch {
      /* ignore */
    }
  }
  let lowPerf = false
  const syncGpuInfo = (): void => {
    gpuInfo.lowPerf = lowPerf
    gpuInfo.fails = gpuState.fails
    gpuInfo.lastReason = gpuState.lastReason
    gpuInfo.lastAt = gpuState.lastAt
  }
  if (gpuState.fails >= GPU_FAIL_LIMIT) {
    app.disableHardwareAcceleration()
    lowPerf = true
    debugLog(`[gpu] ${gpuState.fails} consecutive crashes (${gpuState.lastReason ?? '?'}) -> software rendering + lite UI`)
  } else if (gpuState.fails > 0) {
    debugLog(`[gpu] retry hardware acceleration (fail ${gpuState.fails}/${GPU_FAIL_LIMIT})`)
  }
  syncGpuInfo()
  gpuRetryFn.run = () => {
    writeGpuState({ fails: 0 })
    gpuInfo.lowPerf = false
    gpuInfo.fails = 0
    try {
      if (!quitting) {
        quitting = true
        app.relaunch()
        app.quit()
      }
    } catch {
      return false
    }
    return true
  }

  // 硬件模式下稳定 90s：说明这次 GPU 是好的，把历史崩溃计数清掉
  const gpuHealthyTimer = setTimeout(() => {
    if (lowPerf || quitting || !gpuState.fails) return
    gpuState = { fails: 0 }
    writeGpuState(gpuState)
    syncGpuInfo()
    debugLog('[gpu] stable 90s -> crash counter cleared')
  }, 90_000)
  if (typeof gpuHealthyTimer.unref === 'function') gpuHealthyTimer.unref()

  // GPU 进程异常退出：累加计数并自动重启（到降级线后才转软件渲染）
  app.on('child-process-gone', (_e, details) => {
    if (details.type !== 'GPU') return
    if (details.reason !== 'crashed' && details.reason !== 'launch-failed' && details.reason !== 'abnormal-exit' && details.reason !== 'oom') return
    gpuState = { fails: gpuState.fails + 1, lastReason: details.reason, lastAt: Date.now() }
    writeGpuState(gpuState)
    syncGpuInfo()
    debugLog(`[gpu] crash #${gpuState.fails} (${details.reason}, exitCode=${details.exitCode})`)
    if (!quitting) {
      quitting = true
      app.relaunch()
      app.quit()
    }
  })

  app.on('second-instance', () => {
    if (win) {
      if (!win.isVisible()) win.show()
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  void app.whenReady().then(async () => {
    debugLog('[boot] whenReady entered')
    // 任务栏图标/分组与 NSIS 快捷方式的 AppUserModelID 保持一致，避免任务栏图标缓存错乱
    if (process.platform === 'win32') app.setAppUserModelId('com.youchao.ancmusic')
    // safeStorage 需要 app ready：解密持久化的 token/密码
    try {
      store.hydrate()
      proxy = new MediaProxy(
        () => (client.token ? client : null),
        47821,
        coverCacheDir(),
        () => store.all().coverCacheLimitGB ?? 2,
        (guid, spec) => {
          if (win && !win.isDestroyed()) win.webContents.send('nas:audio-spec', guid, spec)
        },
        mediaAccess,
        (path) => !!store.all().localTracks?.some(t => t.localPath === path)
      )
      await proxy.start()
      const mediaOrigin = 'http://127.0.0.1:' + proxy.port + '/'
      // Only the main player can use this process's media bridge. Browser logins
      // live in their own sessions. The key never appears in URLs or saved queues.
      session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['http://127.0.0.1/*'] }, (details, next) => {
        if (details.url.startsWith(mediaOrigin) && win && !win.isDestroyed() &&
            details.webContentsId === win.webContents.id && !details.frame?.parent) {
          details.requestHeaders['X-Anc-Client'] = mediaAccess
        }
        next({ requestHeaders: details.requestHeaders })
      })
      debugLog('[boot] proxy ok, port=', proxy.port)
      registerIpc()
      // 壁纸引擎背景（Wonder 插件移植）：扫描本机 Wallpaper Engine 库 + 回环只读服务
      try {
        registerWallpaperEngine(() => win)
      } catch (error) {
        warnLog('wallpaper:register', error)
      }

      // 旧版本扫描的本地曲目没有标签/时长/封面：后台补扫一次，避免升级后还显示 0:00 和裂图
      const cfg = store.all()
      const stale = (cfg.localTracks ?? []).some((t) => !t.duration)
      if (stale && (cfg.localFolders ?? []).length) {
        const revision = scanRevision
        void (async () => {
          try {
            const folders = cfg.localFolders ?? []
            const tracks: LocalTrack[] = []
            const cc = { n: 0, seen: new Set<string>() }
            for (const f of folders) await scanLocalFolder(f, 0, tracks, cc)
            if (tracks.length && scanRevision === revision) {
              tracks.sort(
                (a, b) => a.artistName.localeCompare(b.artistName, 'zh') || a.title.localeCompare(b.title, 'zh')
              )
              store.patch({ localTracks: tracks })
              debugLog('[local] migrated', tracks.length)
            }
          } catch (e) {
            warnLog('[local] migrate failed', e)
          }
        })()
      }
    } catch (e) {
      warnLog('[boot] startup failed', e)
    }

    // ---- dev 专用 E2E 钩子（环境变量触发，打包版不生效） ----
    const devLogin = process.env['FN_DEV_LOGIN']
    if (devLogin && !app.isPackaged) {
      const [baseUrl, username, password] = devLogin.split('|')
      if (baseUrl && username && password) {
        store.patch({ baseUrl: normalizeBase(baseUrl), username, password, token: undefined })
      }
    }
    const devShot = process.env['FN_DEV_SHOT']
    const devPlay = process.env['FN_DEV_PLAY'] === '1'
    const devPage = process.env['FN_DEV_PAGE'] ?? ''

    createWindow()
    registerMediaKeys()
    createTray()
    debugLog('[boot] window created')
    scheduleUpdateCheck()

    // 轻量视觉模式：通知渲染层降级（去模糊、去动画）
    if (lowPerf && win) {
      win.webContents.once('did-finish-load', () => {
        win?.webContents.send('perf:low')
      })
    }

    if ((devShot || devPlay) && !app.isPackaged && win) {
      const w = win
      const done = (): void => {
        void (async () => {
          try {
            if (devPage) {
              // 直达指定侧边栏页面（歌单/歌曲/设置/专辑...），可选再点某个按钮
              const nav = await w.webContents.executeJavaScript(
                `(() => { const el = [...document.querySelectorAll('.nav-item')].find(n => n.textContent.includes(${JSON.stringify(devPage)})); if (el) el.click(); return !!el })()`
              )
              debugLog('[dev-e2e] nav to', devPage, nav)
              if (process.env['FN_DEV_CLICK']) {
                await new Promise((r) => setTimeout(r, 3000))
                const clickRes = await w.webContents.executeJavaScript(
                  `(() => { const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(process.env['FN_DEV_CLICK'])})); if (btn) btn.click(); return !!btn })()`
                )
                debugLog('[dev-e2e] clicked button:', clickRes)
              }
            }
            if (devPlay) {
              // 先截主页（今日推荐 Hero）
              writeFileSync(devShot || 'ui-shot.png', (await w.webContents.capturePage()).toPNG())
              debugLog('[dev-e2e] home shot saved')
              const clicked = await w.webContents.executeJavaScript(
                `(() => { const r = document.querySelector('.tr-row'); if (r) r.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return !!r })()`
              )
              debugLog('[dev-e2e] clicked row:', clicked)
            }
          } catch (e) {
            debugLog('[dev-e2e] click err:', e)
          }
          setTimeout(() => {
            void (async () => {
              try {
            if (devPlay) {
              // 打开全屏播放页
              await w.webContents.executeJavaScript(
                `(() => { const el = document.querySelector('.np-art'); if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true })); return !!el })()`
              )
              debugLog('[dev-e2e] now playing opened')
            } else if (process.env['FN_DEV_CTX'] === '1') {
              // 右键菜单测试
              await w.webContents.executeJavaScript(
                `(() => { const r = document.querySelector('.tr-row'); if (r) { const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 120, clientY: b.top + 20 })) } return !!r })()`
              )
              debugLog('[dev-e2e] ctx opened')
              const ctxState = await w.webContents.executeJavaScript(
                `(() => { const m = document.querySelector('.ctx-menu'); return { menu: !!m, text: m ? m.textContent.slice(0, 80) : '' } })()`
              )
              debugLog('[dev-e2e] ctx state:', JSON.stringify(ctxState))
            }
              } catch (e) {
                debugLog('[dev-e2e] open err:', e)
              }
              setTimeout(() => {
                void (async () => {
                  try {
                    const img = await w.webContents.capturePage()
                    writeFileSync(devShot ? devShot.replace('.png', '-np.png') : 'ui-np.png', img.toPNG())
                    debugLog('[dev-e2e] nowplaying shot saved')
                    const state = await w.webContents.executeJavaScript(
                      `(() => ({ np: !!document.querySelector('.nowplaying'), vinyl: !!document.querySelector('.vinyl-disc'), lyrics: (document.querySelector('.np-lyrics')||{textContent:''}).textContent.slice(0,120), toast: (document.querySelector('.toast')||{textContent:''}).textContent }))()`
                    )
                    debugLog('[dev-e2e] state:', JSON.stringify(state))
                  } catch (e) {
                    debugLog('[dev-e2e] shot err:', e)
                  }
                  quitting = true
                  app.quit()
                })()
              }, devPlay ? 5000 : 0)
            })()
          }, devPlay ? 10000 : 3500)
        })()
      }
      w.webContents.once('did-finish-load', () => setTimeout(done, devPlay ? 6000 : 2500))
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  let installingOnExit = false
  app.on('before-quit', event => {
    if (installingOnExit) { event.preventDefault(); return }
    if (updater.view().atQuit && updater.view().status === 'ready') {
      event.preventDefault()
      installingOnExit = true
      void updater.onExit().catch(() => {}).finally(() => {
        installingOnExit = false
        void updater.action('defer')
        app.quit()
      })
      return
    }
    void updater.action('cancel')
    quitting = true
    try {
      if (lyricWin && !lyricWin.isDestroyed()) lyricWin.destroy()
    } catch {}
    try {
      disposeWallpaperEngine()
    } catch {}
    try {
      cancelAllPlatformLogins()
    } catch {}
    try {
      globalShortcut.unregisterAll()
    } catch {}
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      quitting = true
      app.quit()
    }
  })
}
