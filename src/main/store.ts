import { recordStyle, type NowPlayingStyle } from '../shared/recordStyles'
import { app, safeStorage } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { writeAtomic } from './writeAtomic'
import { dirname, join } from 'node:path'

export type ThemeMode = 'system' | 'light' | 'dark'
export type PlayMode = 'order' | 'repeat-all' | 'repeat-one' | 'shuffle'

export interface AppConfig {
  baseUrl: string
  username: string
  /** 保持登录：勾选后密码/令牌落盘并在下次启动自动进入；未勾选时凭据只活在本次进程内 */
  keepLogin: boolean
  /** 记住用户名：勾选后登录页回填 NAS 地址与用户名；未勾选则每次都是全新空白登录页 */
  rememberUser: boolean
  token?: string
  password?: string
  accessCode?: string
  deviceId: string
  theme: ThemeMode
  volume: number
  minimizeToTray: boolean
  playMode: PlayMode
  /** v2.11.0 均衡器：开关 + 10 段增益（dB，-12..+12） */
  eqOn?: boolean
  eqBands?: number[]
  /** v2.11.1 跨曲目交叉淡入淡出：叠化秒数，0=关 */
  crossfadeSec?: number
  lyricSource?: 'auto' | 'local' | 'online'
  rememberPlayback?: boolean
  collagePaused?: boolean
  immersiveParams?: Record<string, string | number | boolean>
  lyricsView?: 'regular' | 'effect'
  nowPlayingStyle?: NowPlayingStyle
  /** 全屏沉浸特效风格（18 档，key 由渲染层注册表决定，主进程只做透传） */
  immersiveStyle?: string
  /** 全屏空间：关 / 影厅 */
  immersiveSpace?: 'flat' | 'cinema'
  /** 每档全屏样式各自的微调（强度 / 字号 / 排版） */
  immersiveTuning?: Partial<
    Record<string, { intensity?: number; fontScale?: number; presentation?: 'motion' | 'sweep' | 'line'; layout?: 'center' | 'left' | 'stagger' }>
  >
  /** 背景类型：通用 / 莫奈 / 漫游 / 隐现 / 嵌入 / 空 / 壁纸引擎 */
  immersiveBgMode?: 'common' | 'monet' | 'nomand' | 'latent' | 'url' | 'sora' | 'wallpaper'
  /** 隐现背景的参数（显示图层 / 颜色来源 / 三个开关 / 三条流体滑杆） */
  immersiveBgTuning?: Record<string, unknown>
  /** 歌词样式的公共参数（迷字旋转 / 旧排版 / 呼吸浮动 / 单词间距 / 防重叠） */
  immersiveLyric?: Record<string, unknown>
  /** 字体页 + 字幕页共用的一份设置（主进程只透传，结构由渲染层定义） */
  immersiveText?: Record<string, unknown>
  collageEffectMode?: 'rotate' | 'fixed'
  collageEffect?: 'drift' | 'dissolve' | 'wave' | 'fly'
  /** 拼贴特效多选组合（同时生效），至少一种 */
  collageEffects?: ('drift' | 'dissolve' | 'wave' | 'fly')[]
  collageSpeed?: 'slow' | 'normal' | 'fast'
  collageRotateSec?: number
  /** 封面磁盘缓存上限（GB） */
  coverCacheLimitGB?: number
  localFolders?: string[]
  localTracks?: LocalTrack[]
}

export interface LocalTrack {
  guid: string
  title: string
  artistName: string
  localPath: string
  size: number
  ext: string
  /** 时长（秒），来自内嵌标签或容器头 */
  duration?: number
  album?: string
  bitRate?: number
  sampleRate?: number
  bitDepth?: number
  channels?: number
  /** 内嵌封面在封面缓存里的键（lc_<md5>） */
  coverId?: string
}

interface DiskConfig {
  baseUrl?: string
  username?: string
  keepLogin?: boolean
  rememberUser?: boolean
  tokenEnc?: string
  passwordEnc?: string
  accessCodeEnc?: string
  deviceId?: string
  theme?: ThemeMode
  volume?: number
  minimizeToTray?: boolean
  playMode?: PlayMode
  eqOn?: boolean
  eqBands?: number[]
  /** v2.11.1 跨曲目交叉淡入淡出：叠化秒数，0=关 */
  crossfadeSec?: number
  lyricSource?: 'auto' | 'local' | 'online'
  rememberPlayback?: boolean
  collagePaused?: boolean
  lyricsView?: string
  nowPlayingStyle?: string
  immersiveStyle?: string
  immersiveSpace?: string
  immersiveTuning?: Partial<
    Record<string, { intensity?: number; fontScale?: number; presentation?: 'motion' | 'sweep' | 'line'; layout?: 'center' | 'left' | 'stagger' }>
  >
  immersiveBgMode?: string
  immersiveText?: Record<string, unknown>
  immersiveBgTuning?: Record<string, unknown>
  immersiveLyric?: Record<string, unknown>
  /** 每档自己的子菜单参数，键为 `样式.参数` */
  immersiveParams?: Record<string, string | number | boolean>
  collageEffectMode?: string
  collageEffect?: string
  collageEffects?: string[]
  collageSpeed?: string
  collageRotateSec?: number
  coverCacheLimitGB?: number
  localFolders?: string[]
  localTracks?: LocalTrack[]
}

const plain = (b64?: string): string | undefined => {
  if (!b64) return undefined
  try {
    if (b64.startsWith('dpapi:')) return safeStorage.decryptString(Buffer.from(b64.slice(6), 'base64'))
    if (b64.startsWith('plain:')) return Buffer.from(b64.slice(6), 'base64').toString('utf8')
  } catch {
    return undefined
  }
  return undefined
}

const seal = (text?: string): string | undefined => {
  if (!text) return undefined
  if (safeStorage.isEncryptionAvailable()) {
    return 'dpapi:' + safeStorage.encryptString(text).toString('base64')
  }
  throw new Error('系统安全存储不可用，取消「保持登录」后可临时登录')
}

/** 改名前的 userData 目录名，用于一次性配置迁移 */
const LEGACY_DIRS = ['als-music-desktop', 'fn-music-desktop', 'als-music', 'Алс-music']

export class ConfigStore {
  private file: string
  private data: AppConfig
  private protectedFields: Pick<DiskConfig, 'tokenEnc' | 'passwordEnc' | 'accessCodeEnc'> = {}

  constructor() {
    this.file = join(app.getPath('userData'), 'config.json')
    this.migrateLegacy()
    this.data = this.read()
  }

  /**
   * 应用改名会换 userData 目录，导致原有 NAS 地址、账号、本地曲库等配置「消失」。
   * 首次启动新名字时，从旧目录搬一份 config.json 过来。
   */
  private migrateLegacy(): void {
    try {
      if (existsSync(this.file)) return
      const parent = dirname(app.getPath('userData'))
      for (const name of LEGACY_DIRS) {
        const src = join(parent, name, 'config.json')
        if (existsSync(src)) {
          writeAtomic(this.file, readFileSync(src))
          return
        }
      }
    } catch {
      /* 迁移失败不阻塞启动，走全新配置 */
    }
  }

  private read(): AppConfig {
    let disk: DiskConfig = {}
    try {
      if (existsSync(this.file)) {
        const parsed = JSON.parse(readFileSync(this.file, 'utf8'))
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) disk = parsed
      }
    } catch {
      disk = {}
    }
    return {
      baseUrl: disk.baseUrl ?? '',
      username: disk.username ?? '',
      // 旧版配置里没有这两个字段：一律按「没勾选」处理，
      // 这样卸载重装（config.json 残留）也不会自动登录、不会预填任何账号信息
      keepLogin: disk.keepLogin === true,
      rememberUser: disk.rememberUser === true,
      deviceId: disk.deviceId || randomBytes(16).toString('hex'),
      theme: disk.theme === 'light' || disk.theme === 'dark' ? disk.theme : 'system',
      volume: typeof disk.volume === 'number' ? disk.volume : 0.8,
      minimizeToTray: disk.minimizeToTray ?? true,
      playMode: disk.playMode === 'repeat-all' || disk.playMode === 'repeat-one' || disk.playMode === 'shuffle' ? disk.playMode : 'order',
      eqOn: disk.eqOn === true,
      crossfadeSec: typeof disk.crossfadeSec === 'number' ? Math.max(0, Math.min(10, disk.crossfadeSec)) : 3,
      lyricSource: disk.lyricSource === 'local' || disk.lyricSource === 'online' ? disk.lyricSource : 'auto',
      rememberPlayback: disk.rememberPlayback !== false,
      collagePaused: disk.collagePaused === true,
      immersiveParams: disk.immersiveParams,
      eqBands: Array.isArray(disk.eqBands)
        ? disk.eqBands.slice(0, 10).map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-12, Math.min(12, v)) : 0))
        : undefined,
      lyricsView: disk.lyricsView === 'effect' ? 'effect' : 'regular',
      nowPlayingStyle: recordStyle(disk.nowPlayingStyle),
      immersiveStyle: disk.immersiveStyle as AppConfig['immersiveStyle'],
      immersiveSpace: disk.immersiveSpace as AppConfig['immersiveSpace'],
      immersiveTuning: disk.immersiveTuning as AppConfig['immersiveTuning'],
      immersiveBgMode: disk.immersiveBgMode as AppConfig['immersiveBgMode'],
      immersiveBgTuning: disk.immersiveBgTuning as AppConfig['immersiveBgTuning'],
      immersiveLyric: disk.immersiveLyric as AppConfig['immersiveLyric'],
      immersiveText: disk.immersiveText as AppConfig['immersiveText'],
      collageEffectMode: disk.collageEffectMode as AppConfig['collageEffectMode'],
      collageEffect: disk.collageEffect as AppConfig['collageEffect'],
      collageEffects: Array.isArray(disk.collageEffects)
        ? (disk.collageEffects.filter((e) => ['drift', 'dissolve', 'wave', 'fly'].includes(e)) as AppConfig['collageEffects'])
        : undefined,
      collageSpeed: disk.collageSpeed === 'slow' || disk.collageSpeed === 'fast' ? disk.collageSpeed : 'normal',
      collageRotateSec: typeof disk.collageRotateSec === 'number' ? disk.collageRotateSec : undefined,
      coverCacheLimitGB: typeof disk.coverCacheLimitGB === 'number' ? Math.min(5, Math.max(1, Math.round(disk.coverCacheLimitGB))) : 2,
      localFolders: Array.isArray(disk.localFolders) ? disk.localFolders.filter(f => typeof f === 'string') : [],
      localTracks: Array.isArray(disk.localTracks) ? disk.localTracks.filter(t => t && typeof t.localPath === 'string') : []
    }
  }

  private write(credentialsChanged: boolean): void {
    const protect = (value: string | undefined, prior: string | undefined): string | undefined => {
      if (!this.data.keepLogin) return undefined
      if (!credentialsChanged && typeof prior === 'string' && prior.startsWith('dpapi:')) return prior
      return seal(value)
    }
    const disk: DiskConfig = {
      // 没勾「记住用户名」时不落地址/用户名；没勾「保持登录」时不落密码/令牌
      baseUrl: this.data.keepLogin || this.data.rememberUser ? this.data.baseUrl : '',
      // 勾了保持登录也要留账号名，否则令牌过期后无法静默重登；
      // 但它不会出现在登录页（预填由 rememberUser 决定）
      username: this.data.keepLogin || this.data.rememberUser ? this.data.username : '',
      keepLogin: this.data.keepLogin,
      rememberUser: this.data.rememberUser,
      tokenEnc: protect(this.data.token, this.protectedFields.tokenEnc),
      passwordEnc: protect(this.data.password, this.protectedFields.passwordEnc),
      accessCodeEnc: protect(this.data.accessCode, this.protectedFields.accessCodeEnc),
      deviceId: this.data.deviceId,
      theme: this.data.theme,
      volume: this.data.volume,
      minimizeToTray: this.data.minimizeToTray,
      playMode: this.data.playMode,
      eqOn: this.data.eqOn,
      eqBands: this.data.eqBands,
      crossfadeSec: this.data.crossfadeSec,
      lyricSource: this.data.lyricSource,
      rememberPlayback: this.data.rememberPlayback,
      collagePaused: this.data.collagePaused,
      immersiveParams: this.data.immersiveParams,
      lyricsView: this.data.lyricsView,
      nowPlayingStyle: this.data.nowPlayingStyle,
      immersiveStyle: this.data.immersiveStyle,
      immersiveSpace: this.data.immersiveSpace,
      immersiveTuning: this.data.immersiveTuning,
      immersiveBgMode: this.data.immersiveBgMode,
      immersiveBgTuning: this.data.immersiveBgTuning,
      immersiveLyric: this.data.immersiveLyric,
      immersiveText: this.data.immersiveText,
      collageEffectMode: this.data.collageEffectMode,
      collageEffect: this.data.collageEffect,
      collageEffects: this.data.collageEffects,
      collageSpeed: this.data.collageSpeed,
      collageRotateSec: this.data.collageRotateSec,
      coverCacheLimitGB: this.data.coverCacheLimitGB,
      localFolders: this.data.localFolders,
      localTracks: this.data.localTracks
    }
    writeAtomic(this.file, JSON.stringify(disk))
    this.protectedFields = { tokenEnc: disk.tokenEnc, passwordEnc: disk.passwordEnc, accessCodeEnc: disk.accessCodeEnc }
  }

  all(): AppConfig {
    return this.data
  }

  /**
   * app ready 后再解密机密字段。
   * safeStorage 在 app ready 前不可用，构造时解密必然失败（这正是
   * 「每次重启都要重新登录」的根因），故在 whenReady 里调用一次。
   */
  hydrate(): void {
    let disk: DiskConfig = {}
    try {
      if (existsSync(this.file)) disk = JSON.parse(readFileSync(this.file, 'utf8')) || {}
    } catch {
      disk = {}
    }
    this.protectedFields = { tokenEnc: disk.tokenEnc, passwordEnc: disk.passwordEnc, accessCodeEnc: disk.accessCodeEnc }
    this.data = {
      ...this.data,
      // 只有勾了「保持登录」才解密凭据；否则即便磁盘上残留旧密码/令牌也不使用
      token: this.data.keepLogin ? plain(disk.tokenEnc) : undefined,
      password: this.data.keepLogin ? plain(disk.passwordEnc) : undefined,
      accessCode: this.data.keepLogin ? plain(disk.accessCodeEnc) : undefined
    }
    if (Object.values(this.protectedFields).some(v => typeof v === 'string' && v.startsWith('plain:'))) {
      try { this.write(false) } catch { /* 下次保存时再次尝试升级旧版凭据 */ }
    }
  }

  /** 只暴露给渲染进程的非敏感字段 */
  publicView(): Omit<AppConfig, 'token' | 'password' | 'accessCode'> {
    const { token: _t, password: _p, accessCode: _a, localTracks: _tracks, ...rest } = this.data
    return rest
  }

  patch(patch: Partial<AppConfig>): void {
    const previous = this.data
    this.data = { ...previous, ...patch }
    try {
      this.write(['baseUrl', 'username', 'keepLogin', 'token', 'password', 'accessCode'].some(key => key in patch))
    } catch (error) {
      this.data = previous
      throw error
    }
  }
}

