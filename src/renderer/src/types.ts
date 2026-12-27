import type { NowPlayingStyle } from '../../shared/recordStyles'
import type { ImmSpaceKey, ImmStyleKey } from './store'

export interface Artist {
  guid: string
  name: string
  coverId?: string
  coverGuid?: string
  albumCount?: number
  trackCount?: number
  [key: string]: unknown
}

export interface Album {
  guid: string
  name: string
  coverId?: string
  coverGuid?: string
  artists?: Artist[]
  artistName?: string
  trackCount?: number
  year?: number
  releaseDate?: string
  [key: string]: unknown
}

export interface AudioSpec {
  duration?: number
  format?: string
  codec?: string
  preview?: boolean
  catalogOnly?: boolean
  stream?: boolean
  fullDurationMs?: number
  /** 试听片段在原版里的起点，明确的 0 和未知起点必须区分。 */
  clipStartMs?: number
  bitRate?: number
  streamBytes?: number
  /** 已扣除文件头的音频帧长度，只有取到流内完整块头时才有值。 */
  audioBytes?: number
  streamDurationSec?: number
  estimatedBitRate?: boolean
  sampleRate?: number
  bitDepth?: number
  channels?: number
  [key: string]: unknown
}

export interface Track {
  guid: string
  title: string
  /** 曲库标注单独保存，不参与播放流的格式、码率或无损判断。 */
  catalogSpec?: AudioSpec
  artists?: Artist[]
  album?: Album
  audioSpec?: AudioSpec
  coverId?: string
  coverGuid?: string
  trackNo?: number
  discNo?: number
  isFavorite?: boolean
  size?: number
  /** 本地音乐文件绝对路径（本地曲库歌曲才有） */
  localPath?: string
  /** 这条数据来自哪个平台（平台曲库才有；飞牛/本地曲库为空） */
  sourcePlatform?: string
  /** 平台内部的原始 id（网易云 songId / 酷狗 hash / QQ songmid） */
  platformId?: string
  /** 只能在线播放（没有本地文件） */
  onlineOnly?: boolean
  [key: string]: unknown
}

export interface Playlist {
  radioGroup?: string
  isLiked?: boolean
  guid: string
  name: string
  coverId?: string
  coverGuid?: string
  trackCount?: number
  description?: string
  sourcePlatform?: string
  platformId?: string
  [key: string]: unknown
}

export interface Paged<T> {
  list: T[]
  total: number
}

export interface User {
  guid?: string
  username?: string
  nickname?: string
  avatar?: string
  [key: string]: unknown
}

export type { NowPlayingStyle } from '../../shared/recordStyles'
export type CollageEffect = 'drift' | 'dissolve' | 'wave' | 'fly'
export type CollageSpeed = 'slow' | 'normal' | 'fast'

export interface LocalTrack {
  guid: string
  title: string
  artistName: string
  localPath: string
  size: number
  ext: string
  /** 时长（秒） */
  duration?: number
  album?: string
  bitRate?: number
  sampleRate?: number
  bitDepth?: number
  channels?: number
  /** 内嵌封面缓存键（lc_<md5>） */
  coverId?: string
}

export interface AppConfig {
  baseUrl: string
  username: string
  /** 保持登录：勾选后下次启动自动进入；未勾选则关闭软件即失效 */
  keepLogin: boolean
  /** 记住用户名：勾选后登录页回填地址与用户名；未勾选则保持空白 */
  rememberUser: boolean
  deviceId: string
  theme: 'system' | 'light' | 'dark'
  volume: number
  minimizeToTray: boolean
  playMode: 'order' | 'repeat-all' | 'repeat-one' | 'shuffle'
  /** v2.11.0 均衡器开关 */
  eqOn?: boolean
  /** v2.11.0 均衡器 10 段增益（dB，-12..+12，31.5Hz→16kHz） */
  eqBands?: number[]
  rememberPlayback?: boolean
  collagePaused?: boolean
  /** v2.11.1 跨曲目交叉淡入淡出秒数（0=关） */
  crossfadeSec?: number
  lyricsView?: 'regular' | 'effect'
  nowPlayingStyle?: NowPlayingStyle
  immersiveStyle?: ImmStyleKey
  /**
   * 全屏场景（v2.10.77 起，v2.10.79 收成 Folia 的两格）。
   * 与 immersiveStyle 正交 —— flat 关 / cinema 影厅。
   */
  immersiveSpace?: ImmSpaceKey
  /** 每档歌词样式各自的微调（强度 / 字号 / 排版），换样式不互相覆盖 */
  immersiveTuning?: Partial<
    Record<ImmStyleKey, { intensity?: number; fontScale?: number; presentation?: 'motion' | 'sweep' | 'line'; layout?: 'center' | 'left' | 'stagger' }>
  >
  /**
   * Folia「字体」页 + 「字幕」页的全局设置（v2.10.167）。
   * 这两页在 Folia 里 17 档共用一份值（切档不跟着变），所以单独存一层，
   * 不塞进 immersiveTuning（那份是每档各自的）。
   */
  immersiveText?: {
    /* 字体页 5 项：预览文本只是预览本身，落盘这 4 项 */
    fontFace?: 'sans' | 'serif' | 'mono' | 'custom'
    fontFamily?: string
    bottomSubtitle?: boolean
    fontSize?: number
    autoWeight?: boolean
    textOpacity?: number
    /* 字幕页 12 项 */
    subHidden?: boolean
    subRows?: 1 | 2 | 3
    subFirstLine?: 'translation' | 'original'
    subPreviewNext?: boolean
    subSubLine?: 'translation' | 'original'
    subOpacity?: number
    subBg?: boolean
    subBlur?: boolean
    harmonyShow?: boolean
    harmonyBg?: boolean
    subInheritFont?: boolean
    subScale?: number
    /** 智能动感模式：关 / 只用已分析 / 开启（「全局」「默认」两页共有） */
    beatMode?: 'off' | 'analyzed' | 'on'
    renderScale?: 'hd' | .5 | .75 | 1 | 1.5 | 2
    autoQuality?: boolean
    antialias?: 'auto' | 'on' | 'off'
  }
  /**
   * 背景类型（v2.10.79，对应 Folia 的 6 格；v2.10.177 起加第 7 格壁纸引擎）：
   * common 通用 / monet 莫奈 / nomand 漫游 / latent 隐现 / url 嵌入 / sora 空 / wallpaper 壁纸引擎
   */
  immersiveBgMode?: 'common' | 'monet' | 'nomand' | 'latent' | 'url' | 'sora' | 'wallpaper'
  /** 背景类型自己的参数（隐现那一档的流体/取色与三个开关） */
  immersiveBgTuning?: {
    displayMode?: 'dithering' | 'mesh' | 'both'
    /* 通用背景（Folia 的 bg-common 4 个控件，v2.10.118） */
    bgCommonDisableVignette?: boolean
    bgCommonDisableGeo?: boolean
    bgCommonCoverColor?: boolean
    bgCommonCoverOpacity?: number
    colorSource?: 'cover-theme' | 'cover-only'
    overlayEnabled?: boolean
    latentDynamicOnly?: boolean
    beatBoost?: boolean
    latentMeshSpeed?: number
    /** 流体随音频加速（Folia: meshAudioSpeed）；v2.10.95 起改这个键名 */
    latentMeshAudioSpeed?: number
    /** @deprecated 旧键，仅作迁移来源，不再驱动渲染 */
    audioSpeed?: number
    meshDistortion?: number
    meshSwirl?: number
    latentOverlayOpacity?: number
    latentDitherSpeed?: number
    latentDitherAudioSpeed?: number
    latentDitherSize?: number
    latentDitherOpacity?: number
    /** @deprecated 旧单地址，v2.10.94 起已迁移进 immBgUrls；仅作迁移来源 */
    embedUrl?: string
    /** 嵌入档列表（Folia: url_background_list / url_background_selected_id） */
    immBgUrls?: { id: string; url: string; note: string }[]
    immBgUrlSel?: string | null
    /* 莫奈背景（字段照 Folia 的 monetBackgroundTuning） */
    monetSource?: 'cover-derived' | 'uploaded-global'
    monetLayout?: 'full-overlay' | 'half-pane-gradient'
    monetBlurPx?: number
    monetOverlayOpacity?: number
    monetGrayscale?: number
    monetSaturation?: number
    monetWash?: number
    monetHalfPaneOffsetX?: number
    monetWashColorMode?: 'theme' | 'custom'
    monetWashCustomColor?: string
    monetDriftEnabled?: boolean
    monetDriftStrength?: number
    monetStreaks?: boolean
    /* 漫游背景（字段照 Folia 的 nomandBackgroundTuning，19 项，v2.10.93） */
    nomandSource?: 'cover-derived' | 'uploaded-global'
    nomandFit?: 'contain' | 'cover'
    nomandAsciiScale?: number
    nomandAsciiMotion?: number
    nomandAsciiOriginalColors?: boolean
    nomandAsciiInverted?: boolean
    nomandEffect?: 'dithering' | 'fluted-glass' | 'paper-texture' | 'halftone-dots' | 'lens-distortion' | 'ascii'
    nomandDitherType?: '2x2' | '4x4' | '8x8'
    nomandSize?: number
    nomandColorSteps?: number
    nomandOriginalColors?: boolean
    nomandInverted?: boolean
    nomandGlassSize?: number
    nomandGlassDistortion?: number
    nomandGlassBlur?: number
    nomandPaperContrast?: number
    nomandPaperRoughness?: number
    nomandPaperFiber?: number
    nomandDotSize?: number
    nomandDotRadius?: number
    nomandDotContrast?: number
    nomandDotOriginalColors?: boolean
    nomandDotInverted?: boolean
    nomandLensSpread?: number
    nomandLensBulge?: number
    nomandLensDispersion?: number
    nomandOverlayEnabled?: boolean
    nomandOverlayOpacity?: number
    /* 空档（Folia: sora 的 blank） */
    soraBlank?: boolean
    /* 壁纸引擎（v2.10.177，Folia 插件 wallpaper-engine-bg 1.2.3 的整套参数） */
    wpLibrary?: 'we' | 'custom'
    wpMode?: 'random' | 'fixed' | 'desktop'
    wpSeed?: number
    wpReshuffle?: 'song' | 'hour' | 'session'
    wpLiveOnly?: boolean
    wpSceneFps?: number
    wpFit?: 'cover' | 'contain' | 'fill'
    wpMotion?: number
    wpBlur?: number
    wpDim?: number
    wpSaturation?: number
    wpReadability?: number
    wpVignette?: number
    wpRate?: number
    wpSyncPause?: boolean
    wpShowInfo?: boolean
    wpPickId?: string | null
    wpCustomId?: string | null
  }
  /** 歌词样式的公共参数（对应 Folia 图三底部那一行） */
  immersiveLyric?: {
    enableWordRotation?: boolean
    useLegacyLayout?: boolean
    breathingFloatMultiplier?: number
    wordSpacing?: number
    avoidOverlap?: boolean
  }
  /**
   * 每档自己的子菜单参数（v2.10.83，照 Folia 的「歌词动画」页）。
   * 扁平存法：键是 `样式.参数`，例如 lumiere.dark = 0.75。
   * 换样式时各档互不覆盖。
   */
  immersiveParams?: Record<string, number | boolean | string>
  /** 主页拼贴墙：固定特效 or 轮换 */
  collageEffectMode?: 'rotate' | 'fixed'
  /** 固定时使用的特效（老配置单选，回退用） */
  collageEffect?: CollageEffect
  /** 固定特效多选组合：选多个时按轮换间隔自动切换 */
  collageEffects?: CollageEffect[]
  /** 拼贴动效速度 */
  collageSpeed?: CollageSpeed
  /** 轮换间隔（秒） */
  collageRotateSec?: number
  /** 封面磁盘缓存上限（GB），满后自动清理最旧的封面 */
  coverCacheLimitGB?: number
  localFolders?: string[]
  /**
   * 歌词来源（v2.10.193）
   *   local  只用本地（NAS 曲库 / 文件内嵌）的歌词
   *   online 只用在线（网易云 / 酷狗 / QQ）的歌词，拿不到就是没有
   *   auto   优先在线，在线没有匹配就用本地（默认）
   */
  lyricSource?: LyricSourceMode
}

export type LyricSourceMode = 'auto' | 'local' | 'online'

/** 曲库体检（v2.11.2）—— 与主进程 main/health.ts 的类型保持一致 */
export type HealthScope = 'local' | 'nas'

export interface HealthItem {
  guid: string
  title: string
  artist: string
  scope: HealthScope
  path?: string
  size?: number
  duration?: number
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
  bad: HealthItem[]
  noLyric: HealthItem[]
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

export type Route =
  | { name: 'home' }
  | { name: 'songs' }
  | { name: 'albums' }
  | { name: 'artists' }
  | { name: 'playlists' }
  | { name: 'favorites' }
  | { name: 'recent-added' }
  | { name: 'recent-played' }
  | { name: 'album'; guid: string }
  | { name: 'artist'; guid: string }
  | { name: 'playlist'; guid: string }
  | { name: 'search'; q: string; tab?: 'tracks' | 'artists' | 'albums' }
  | { name: 'local'; filter?: { kind: 'artist' | 'album'; label: string } }
  | { name: 'health' }
  | { name: 'settings' }

export interface LrcLine {
  time: number
  text: string
  /** 句级高亮结束的绝对秒数。可来自字幕结束标记或附近句子的节奏估计。 */
  endTime?: number
  /** 原生字级时间戳（enhanced-lrc / QRC / YRC / KRC 有，普通 LRC 没有） */
  words?: { start: number; end: number; text: string }[]
  /** 行级译文（网易云 tlyric / QQ trans / 本地 LRC 的译词条），没有就是 undefined */
  translation?: string
}
