import { contextBridge, ipcRenderer } from 'electron'
import type { UpdateAction, UpdateView } from '../shared/updates'

const api = {
  info: () => ipcRenderer.invoke('app:info'),
  authStatus: () => ipcRenderer.invoke('auth:status'),
  authAuto: () => ipcRenderer.invoke('auth:auto'),
  login: (payload: {
    baseUrl: string
    username: string
    password: string
    accessCode?: string
    remember?: boolean
    keepLogin?: boolean
    rememberUser?: boolean
  }) => ipcRenderer.invoke('auth:login', payload),
  logout: () => ipcRenderer.invoke('auth:logout'),
  forget: () => ipcRenderer.invoke('auth:forget'),
  call: (payload: {
    path: string
    method?: string
    query?: Record<string, unknown>
    body?: unknown
    timeout?: number
  }) => ipcRenderer.invoke('api:call', payload),
  patchConfig: (patch: Record<string, unknown>) => ipcRenderer.invoke('config:patch', patch),
  local: {
    chooseFolder: () => ipcRenderer.invoke('local:choose-folder'),
    list: () => ipcRenderer.invoke('local:list'),
    rescan: () => ipcRenderer.invoke('local:rescan'),
    addFolder: (folder: string) => ipcRenderer.invoke('local:add-folder', folder),
    removeFolder: (folder: string) => ipcRenderer.invoke('local:remove-folder', folder),
    /** 在资源管理器里定位到该文件（自动打开所在文件夹并选中） */
    reveal: (filePath: string) => ipcRenderer.invoke('local:reveal', filePath),
    /** 直接打开某个文件夹 */
    openFolder: (folder: string) => ipcRenderer.invoke('local:open-folder', folder),
    /** 从本地音乐库移除单曲（deleteFile=true 时把文件移到回收站） */
    removeTrack: (filePath: string, deleteFile: boolean) =>
      ipcRenderer.invoke('local:remove-track', filePath, deleteFile),
    /** 本地音乐库发生变化（增删/重扫）后通知页面刷新 */
    onLocalChanged: (cb: () => void) => {
      const handler = (): void => cb()
      ipcRenderer.on('local:changed', handler)
      return () => {
        ipcRenderer.removeListener('local:changed', handler)
      }
    }
  },
  coverCache: {
    stats: () => ipcRenderer.invoke('covercache:stats'),
    clear: () => ipcRenderer.invoke('covercache:clear')
  },
  /** 曲库体检（v2.11.2）：扫本地/NAS、看进度、取消、一键补词 */
  health: {
    scan: (scope: 'local' | 'nas') => ipcRenderer.invoke('health:scan', scope),
    cancel: () => ipcRenderer.invoke('health:cancel'),
    latest: () => ipcRenderer.invoke('health:latest'),
    fixLyrics: (items: { title: string; artist: string; durationSec?: number }[]) =>
      ipcRenderer.invoke('health:fix-lyrics', items),
    onProgress: (cb: (p: unknown) => void) => {
      const handler = (_e: unknown, p: unknown): void => cb(p)
      ipcRenderer.on('health:progress', handler)
      return () => {
        ipcRenderer.removeListener('health:progress', handler)
      }
    },
    onFillProgress: (cb: (p: unknown) => void) => {
      const handler = (_e: unknown, p: unknown): void => cb(p)
      ipcRenderer.on('health:fill-progress', handler)
      return () => {
        ipcRenderer.removeListener('health:fill-progress', handler)
      }
    }
  },
  /** 拍点分析：让主进程代取整首音频字节（渲染层是 file:// 页面，不能直接跨源 fetch） */
  beatAudio: (url: string) => ipcRenderer.invoke('beat:audio', url),
  onNasAudioSpec: (cb: (guid: string, spec: Record<string, string | number>) => void) => {
    const handler = (_: Electron.IpcRendererEvent, guid: string, spec: Record<string, string | number>): void => cb(guid, spec)
    ipcRenderer.on('nas:audio-spec', handler)
    return () => { ipcRenderer.removeListener('nas:audio-spec', handler) }
  },
  /** 封面转 dataURL：莫奈背景要逐像素 getImageData，跨源代理图会被 canvas 拒读 */
  imageDataUrl: (url: string) => ipcRenderer.invoke('image:data-url', url),
  /** 莫奈「自选全局背景图」（对应 Folia 的 backgroundSource = uploaded-global） */
  monetImage: {
    get: () => ipcRenderer.invoke('monet:get'),
    choose: () => ipcRenderer.invoke('monet:choose'),
    clear: () => ipcRenderer.invoke('monet:clear'),
    /** 自选图换了/清了 —— 让全屏层重烘一次 */
    onChanged: (cb: () => void) => {
      const handler = (): void => cb()
      ipcRenderer.on('monet:changed', handler)
      return () => {
        ipcRenderer.removeListener('monet:changed', handler)
      }
    }
  },
  nas: {
    /** 删除 NAS 曲库里的歌（服务端删不了，走 WebDAV 删文件）；path 为 audioSpec.path */
    removeTrack: (guid: string, path?: string) => ipcRenderer.invoke('nas:delete-track', guid, path),
    /** 让飞牛音乐重新扫描音乐库（外部改动只有扫描后才进索引），返回是否已扫完 */
    rescan: () => ipcRenderer.invoke('nas:rescan'),
    /** NAS 曲库发生变化（删歌成功）后通知页面刷新 */
    onChanged: (cb: () => void) => {
      const handler = (): void => cb()
      ipcRenderer.on('nas:changed', handler)
      return () => {
        ipcRenderer.removeListener('nas:changed', handler)
      }
    }
  },
  /**
   * 多平台账号（v2.10.134）：两条通道 ——
   * 扫码真接口（netease / kugou），官方登录页（其余平台）；另有统一歌词接口。
   */
  platforms: {
    list: () => ipcRenderer.invoke('platforms:list'),
    openApple: (url?: string) => ipcRenderer.invoke('platforms:apple-open', url),
    playApple: (region: string, id: string, request: number, volume: number) =>
      ipcRenderer.invoke('platforms:apple-play', region, id, request, volume),
    appleLists: (region: string, section: import('../shared/applePanel').AppleCollection, id = '') =>
      ipcRenderer.invoke('platforms:apple-lists', region, section, id),
    appleBounds: (area: import('../shared/applePanel').AppleRect | null) => ipcRenderer.send('platforms:apple-bounds', area),
    appleCommand: (action: import('../shared/applePanel').ApplePanelAction) => ipcRenderer.send('platforms:apple-command', action),
    onAppleState: (fn: (event: import('../shared/applePanel').ApplePanelEvent) => void) => {
      const handler = (_: Electron.IpcRendererEvent, event: import('../shared/applePanel').ApplePanelEvent) => fn(event)
      ipcRenderer.on('platforms:apple-state', handler)
      return () => { ipcRenderer.removeListener('platforms:apple-state', handler) }
    },
    stopApplePlayback: (): Promise<void> => ipcRenderer.invoke('platforms:apple-stop'),
    spotify: (action: 'prepare'|'load'|'reload'|'browser'|'close', page: import('../shared/spotify').SpotifyPage = 'home',
        query?: string, current?: boolean) => ipcRenderer.invoke('platforms:spotify', action, page, query, current),
    spotifyBounds: (bounds: import('../shared/spotify').PlayerRect | null) => ipcRenderer.send('platforms:spotify-bounds', bounds),
    onSpotifyFailed: (fn: () => void) => {
      ipcRenderer.on('platforms:spotify-failed', fn)
      return () => { ipcRenderer.removeListener('platforms:spotify-failed', fn) }
    },
    login: (id: string) => ipcRenderer.invoke('platforms:login', id),
    qrStart: (id: string) => ipcRenderer.invoke('platforms:qr-start', id),
    qrPoll: (id: string, key: string) => ipcRenderer.invoke('platforms:qr-poll', id, key),
    qrCancel: (id: string, key: string) => ipcRenderer.invoke('platforms:qr-cancel', id, key),
    lyric: (id: string, query: string, trackId?: string) => ipcRenderer.invoke('platforms:lyric', id, query, trackId),
    sync: (id: string, region?: string) => ipcRenderer.invoke('platforms:sync', id, region),
    logout: (id: string) => ipcRenderer.invoke('platforms:logout', id),
    cancel: (id: string) => ipcRenderer.invoke('platforms:cancel', id),
    /** 曲库（v2.10.137）：设置里选定的平台，主界面就从这里取歌 */
    libSearch: (id: string, kw: string, region?: 'cn' | 'tw') => ipcRenderer.invoke('platforms:lib-search', id, kw, region),
    favorites: (id: string, offset = 0) => ipcRenderer.invoke('platforms:favorites', id, offset),
    setFavorite: (id: string, track: string, liked: boolean, scope: string,
      metadata?: {title?:string;albumId?:string}) =>
      ipcRenderer.invoke('platforms:set-favorite', id, track, liked, scope, metadata),
    serverCatalog: (id: string, kind: 'songs' | 'albums' | 'playlists') =>
      ipcRenderer.invoke('platforms:server-catalog', id, kind),
    libHome: (id: string, region?: 'cn' | 'tw', part?: 'songs' | 'albums') => ipcRenderer.invoke('platforms:lib-home', id, region, part),
    sodaRadio: (station: string) => ipcRenderer.invoke('platforms:qishui-radio', station),
    libPlaylistTracks: (id: string, pid: string) =>
      ipcRenderer.invoke('platforms:lib-playlist-tracks', id, pid),
    libAlbumTracks: (id: string, aid: string, region?: 'cn' | 'tw') => ipcRenderer.invoke('platforms:lib-album-tracks', id, aid, region),
    libArtist: (id: string, artistId: string) => ipcRenderer.invoke('platforms:lib-artist', id, artistId),
    libPlaylistMeta: (id: string, pid: string) =>
      ipcRenderer.invoke('platforms:lib-playlist-meta', id, pid),
    libAlbumMeta: (id: string, aid: string, region?: 'cn' | 'tw') => ipcRenderer.invoke('platforms:lib-album-meta', id, aid, region),
    libStream: (id: string, trackId: string, requestId: number) => ipcRenderer.invoke('platforms:lib-stream', id, trackId, requestId),
    onAudioSpec: (cb: (requestId: number, spec: Record<string, string | number>) => void) => {
      const handler = (_: Electron.IpcRendererEvent, id: number, spec: Record<string, string | number>): void => cb(id, spec)
      ipcRenderer.on('platforms:audio-spec', handler)
      return () => { ipcRenderer.removeListener('platforms:audio-spec', handler) }
    },
    /** 自建服务器（v2.10.194）：Navidrome / Emby / Jellyfin */
    serverGet: (id: string) => ipcRenderer.invoke('platforms:server-get', id),
    serverSave: (id: string, input: { baseUrl: string; username: string; password: string }) =>
      ipcRenderer.invoke('platforms:server-save', id, input),
    serverTest: (id: string) => ipcRenderer.invoke('platforms:server-test', id),
    serverClear: (id: string) => ipcRenderer.invoke('platforms:server-clear', id),
    onChanged: (cb: () => void) => {
      const handler = (): void => cb()
      ipcRenderer.on('platforms:changed', handler)
      return () => {
        ipcRenderer.removeListener('platforms:changed', handler)
      }
    }
  },
  /**
   * 在线歌词（v2.10.193）：本地曲目按歌名 + 歌手 + 时长去网易云 / 酷狗 / QQ 多源搜，
   * 择优返回一条（带字级时间戳的优先）。返回结构见 main/lyrics/online.ts 的 OnlineLyricHit。
   */
  lyrics: {
    online: (title: string, artist: string, durationSec: number, force = false) =>
      ipcRenderer.invoke('lyrics:online', { title, artist, durationSec, force }),
    /** 歌曲自带歌词（v2.10.200）：本地音乐找同目录同名 .lrc / .txt / .krc */
    sibling: (filePath: string) => ipcRenderer.invoke('lyrics:sibling', { filePath }),
    /** 歌词缓存（v2.10.195）：设置页「缓存」显示占用 / 一键清空 */
    cacheStats: () => ipcRenderer.invoke('lyrics:cache-stats'),
    cacheClear: () => ipcRenderer.invoke('lyrics:cache-clear'),
    /**
     * 字级歌词库（v2.11.12）：离线回填攒下的「真逐字」歌词，按歌名+歌手+时长查。
     * 命中就直接用，不走网络。
     */
    wordbank: (title: string, artist: string, durationSec: number) =>
      ipcRenderer.invoke('lyrics:wordbank', { title, artist, durationSec }),
    wordbankStats: () => ipcRenderer.invoke('lyrics:wordbank-stats'),
    /**
     * 后台补到字级时的推送（v2.11.12）：整句已经上屏，主进程后台重查命中 KRC/字级 LRC 后
     * 推一条过来，渲染层就地把当前这首换成逐字，不跳播放位置。
     */
    onWordLevel: (cb: (hit: unknown) => void) => {
      const handler = (_e: unknown, hit: unknown): void => cb(hit)
      ipcRenderer.on('lyrics:word-level', handler as never)
      return () => {
        ipcRenderer.removeListener('lyrics:word-level', handler as never)
      }
    }
  },
  window: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('win:toggle-maximize'),
    setFullscreen: (flag: boolean) => ipcRenderer.invoke('win:set-fullscreen', flag),
    close: () => ipcRenderer.invoke('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:is-maximized')
  },
  app: {
    openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),
    openLicenses: () => ipcRenderer.invoke('app:open-licenses'),
    /** v2.11.3：当前渲染模式（硬件加速 / 软件渲染）与 GPU 崩溃计数 */
    gpuInfo: () =>
      ipcRenderer.invoke('app:gpu-info') as Promise<{
        accelerated: boolean
        lowPerf: boolean
        fails: number
        lastReason: string | null
        lastAt: number | null
      }>,
    /** 清掉 GPU 崩溃计数并重启，强制再试一次硬件加速 */
    gpuRetry: () => ipcRenderer.invoke('app:gpu-retry') as Promise<{ ok: boolean }>
  },
  /** 桌面歌词浮窗（v2.10.191）：主窗口开关它并推进歌词状态，浮窗那边订阅 deskLyric.onData */
  deskLyric: {
    toggle: (force?: boolean) => ipcRenderer.invoke('desklyric:toggle', force),
    isOpen: (): Promise<boolean> => ipcRenderer.invoke('desklyric:is-open'),
    debug: () => ipcRenderer.invoke('desklyric:debug'),
    push: (payload: unknown) => ipcRenderer.send('desklyric:push', payload),
    close: () => ipcRenderer.send('desklyric:close'),
    setLocked: (locked: boolean) => ipcRenderer.send('desklyric:locked', locked),
    onData: (cb: (data: unknown) => void) => {
      const handler = (_e: unknown, data: unknown): void => cb(data)
      ipcRenderer.on('desklyric:data', handler)
      return (): void => {
        ipcRenderer.removeListener('desklyric:data', handler)
      }
    },
    onOpen: (cb: (open: boolean) => void) => {
      const handler = (_e: unknown, open: boolean): void => cb(open)
      ipcRenderer.on('desklyric:open', handler)
      return (): void => {
        ipcRenderer.removeListener('desklyric:open', handler)
      }
    }
  },
  onAuthExpired: (cb: () => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('auth:expired', handler)
    return () => ipcRenderer.removeListener('auth:expired', handler)
  },
  onPerfLow: (cb: () => void) => {
    const handler = (): void => cb()
    ipcRenderer.on('perf:low', handler)
    return () => ipcRenderer.removeListener('perf:low', handler)
  },
  /** 全局媒体键：键盘上的播放/暂停、上一首、下一首 */
  onMediaKey: (cb: (action: 'toggle' | 'next' | 'prev') => void) => {
    const handler = (_e: unknown, action: 'toggle' | 'next' | 'prev'): void => cb(action)
    ipcRenderer.on('media:key', handler)
    return () => ipcRenderer.removeListener('media:key', handler)
  },
  /**
   * 壁纸引擎背景（Folia 插件「壁纸引擎背景 1.2.3」移植）。
   * 主进程扫描本机 Wallpaper Engine 库，并用回环只读服务把壁纸文件交给渲染端；
   * 渲染端只拿到 id 和 URL，不接触真实路径。
   */
  wallpaper: {
    library: (options?: { refresh?: boolean }) => ipcRenderer.invoke('we:library', options),
    webFrame: (id: string) => ipcRenderer.invoke('we:webFrame', { id }),
    releaseWebFrame: (id: string) => ipcRenderer.invoke('we:releaseWebFrame', { id }),
    sceneFrame: (options: { id: string; fit?: string; fps?: number }) =>
      ipcRenderer.invoke('we:sceneFrame', options),
    releaseSceneFrame: (id: string) => ipcRenderer.invoke('we:releaseSceneFrame', { id }),
    ping: () => ipcRenderer.invoke('we:ping'),
    /** 主进程扫描完 / 服务就绪 */
    onReady: (cb: (payload: { base: string | null }) => void) => {
      const handler = (_e: unknown, payload: { base: string | null }): void => cb(payload)
      ipcRenderer.on('we:ready', handler)
      return () => ipcRenderer.removeListener('we:ready', handler)
    },
    /** 用系统浏览器打开（原插件只放行 GitHub issue 链接，这里原样保留） */
    openExternal: (url: string) => ipcRenderer.invoke('we:openExternal', { url }),
    /**
     * 「我的图片与视频」：系统文件对话框选片 → 主进程登记并回一个只读 URL。
     * 只服务用户亲手选过的文件，路径不裸露给渲染端。
     */
    pickCustom: (options?: { startIn?: string }) => ipcRenderer.invoke('we:pickCustom', options),
    customMedia: (path: string) => ipcRenderer.invoke('we:customMedia', { path }),
    customClear: () => ipcRenderer.invoke('we:customClear')
  },
  update: {
    state: (): Promise<UpdateView> => ipcRenderer.invoke('update:state'),
    auto: (enabled: boolean): Promise<UpdateView> => ipcRenderer.invoke('update:auto',enabled),
    action: (action: UpdateAction): Promise<UpdateView> => ipcRenderer.invoke('update:action',action),
    onChanged: (cb: (state: UpdateView) => void) => {
      const listener = (_: Electron.IpcRendererEvent, state: UpdateView): void => cb(state)
      ipcRenderer.on('update:changed',listener)
      return () => { ipcRenderer.removeListener('update:changed',listener) }
    }
  }
}

contextBridge.exposeInMainWorld('fn', api)

export type FnBridge = typeof api
