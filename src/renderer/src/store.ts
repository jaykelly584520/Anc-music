import { create } from 'zustand'
import { appleInternal, appleRegion, delegatesApple, openAppleMusic } from './applePlayback'
import type { AppleTrackEvent } from '../../shared/applePanel'
import { stopApplePanel, useApplePanel } from './applePanel'
import { backgroundUrl } from './backgroundUrl'
import { api, primeLibrary, resetLibraryCache, type LibrarySeed } from './api'
import type { AppConfig, AudioSpec, LrcLine, LyricSourceMode, NowPlayingStyle, Route, Track, User } from './types'
import type { ImmersiveMode } from './components/immersive/enterMode'
import { lyricDuration, rebaseLyrics, validClipStart, nasStreamSpec, platformLines, playingSpec, probedSpec, trackWithPlayback, withStreamRate } from './platformPlayback'
import { activeLineIndex, artistNames, extractLrc, streamUrl, trackDuration } from './utils'
import { parseLyricText, attachTranslation, disqualifyLocalLyric, lyricBodyCount } from './lyricParse'
import { offsetLines, paceLyricLines } from './lyricTiming'
import { isSelfHosted, parseGuid, platformLibrary, type PlatformSource } from './platformLibrary'
import { createSodaQueue } from './sodaQueue'
import { isSodaStation, playlistStation, type SodaStation } from '../../shared/sodaRadio'
import { canSwitchSource, loadSource, sourceRevision, setSource as applySource } from './source'
import { filterPlaybackQueue, withoutNas } from './logoutQueue'
import { pushEq, currentEq } from './eqBus'
import { modes, type PlayMode } from './playModes'
export type { PlayMode } from './playModes'

/**
 * 全屏「歌词样式」（对应 Folia 的 Visualizer）——与场景正交的另一维。
 * 名字照 Folia 的 17 格：
 *   商籁 凝彩 绘光 花火 町景 雾笺 流光
 *   心象 云阶 浮名 倾诉 回环 莫奈 时计
 *   群唱 镜台 静止
 * 外加 Anc 自己的「无尽磁贴」（磁贴墙，Folia 没有）。
 */
export type ImmStyleKey =
  | 'tune'
  | 'metaphor'
  | 'sonnet'
  | 'tempera'
  | 'lumiere'
  | 'hanabi'
  | 'machi'
  | 'nebbia'
  | 'cadenza'
  | 'diorama'
  | 'cappella'
  | 'fume'
  | 'partita'
  | 'pendolo'
  | 'classic'
  | 'monet'
  | 'claddagh'
  | 'tilt'
  | 'still'
  | 'bravais'
  | 'rings'
  | 'aurora'
/** 各样式分别保存歌词显示、动效强度、字号和对齐方式。 */
export interface ImmTuning {
  intensity: number
  fontScale: number
  presentation: 'motion' | 'sweep' | 'line'
  layout: 'center' | 'left' | 'stagger'
}
export const IMM_TUNING_DEFAULT: ImmTuning = { intensity: 1, fontScale: 1, layout: 'center', presentation: 'motion' }

/**
 * Folia「字体」页与「字幕」页的全局设置（v2.10.167）。
 * 这两页在 Folia 里 17 档**共用同一份值** —— 切档它们不跟着变，
 * 所以独立于 ImmTuning（那份是每档各自的强度/字号/排版）。
 * 区间与默认值照 Folia 面板抓到的真值。
 */
export interface ImmText {
  /* 字体页：预览文本（神文之诗 / 野芝麻）只影响预览，不落盘；正文 4 项 */
  fontFace: 'sans' | 'serif' | 'mono' | 'custom'
  fontFamily: string
  bottomSubtitle: boolean
  fontSize: number
  autoWeight: boolean
  textOpacity: number
  /* 字幕页 12 项 */
  subHidden: boolean
  subRows: 1 | 2 | 3
  subFirstLine: 'translation' | 'original'
  subPreviewNext: boolean
  subSubLine: 'translation' | 'original'
  subOpacity: number
  subBg: boolean
  subBlur: boolean
  harmonyShow: boolean
  harmonyBg: boolean
  subInheritFont: boolean
  subScale: number
  /* 「全局」「默认」两页共有的那一段：智能动感模式 */
  beatMode: 'off' | 'analyzed' | 'on'
  renderScale: 'hd' | 0.5 | 0.75 | 1 | 1.5 | 2
  autoQuality: boolean
  antialias: 'auto' | 'on' | 'off'
}
export const IMM_TEXT_DEFAULT: ImmText = {
  fontFace: 'sans',
  fontFamily: '微软雅黑',
  bottomSubtitle: false,
  fontSize: 1,
  autoWeight: true,
  textOpacity: 1,
  /* 底部字幕需要单独开启，默认只展示样式本身的歌词。 */
  subHidden: false,
  subRows: 1,
  subFirstLine: 'translation',
  subPreviewNext: false,
  subSubLine: 'translation',
  subOpacity: 0.6,
  subBg: true,
  subBlur: true,
  harmonyShow: true,
  harmonyBg: true,
  subInheritFont: true,
  subScale: 1,
  beatMode: 'analyzed',
  renderScale: 'hd',
  autoQuality: true,
  antialias: 'auto'
}

/* ------------------------------------------------------------------ *
 * 第三维：背景类型（v2.10.79，对应 Folia 图四的 6 格）
 *   common 通用 / monet 莫奈 / nomand 漫游 / latent 隐现 / url 嵌入 / sora 空
 * 「隐现」下面挂的子参数照 Folia 的原键：显示图层 / 颜色来源 / 三个开关 + 三个滑杆。
 * ------------------------------------------------------------------ */
export type ImmBgMode = 'common' | 'monet' | 'nomand' | 'latent' | 'url' | 'sora' | 'wallpaper'
export const IMM_BG_KEYS: ImmBgMode[] = [
  'common',
  'monet',
  'nomand',
  'latent',
  'url',
  'sora',
  'wallpaper'
]
export const IMM_BG_LABEL: Record<ImmBgMode, string> = {
  common: '通用',
  monet: '莫奈',
  nomand: '漫游',
  latent: '隐现',
  url: '嵌入',
  sora: '空',
  wallpaper: '壁纸引擎'
}
function normalizeBg(v?: string): ImmBgMode {
  return v && (IMM_BG_KEYS as string[]).includes(v) ? (v as ImmBgMode) : 'latent'
}

/**
 * 老配置里的旧 key（stage / nebula / aurora / prism）已经不存在了，
 * 升级后必须落回流光，否则 styleDef 找不到会整层崩。
 */
function normalizeStyle(v?: string): ImmStyleKey {
  return v && (IMM_STYLE_KEYS as string[]).includes(v) ? (v as ImmStyleKey) : 'cadenza'
}

/** 嵌入背景的一条记录，字段与 Folia 的 url_background_list 项一致 */
export interface ImmBgUrlItem {
  id: string
  url: string
  note: string
}

export interface ImmBgTuning {
  /* ---- 通用档（Folia 的 bg-common，v2.10.118 补齐）----
     Folia 这一档的 render 是三层叠：封面色洗（可选）→ 主题底色 → 几何图形 + 粒子 + 晕影。
     对应设置面板 Fe() 的 4 个控件，之前 Anc 这张表是空的，所以「背景」页签空空如也。 */
  /** 关掉晕影（Folia: common.disableVignette） */
  bgCommonDisableVignette: boolean
  /** 关掉几何背景（Folia: common.disableGeometricBackground） */
  bgCommonDisableGeo: boolean
  /** 用封面色彩当背景（Folia: common.useCoverColorBg，默认 false） */
  bgCommonCoverColor: boolean
  /** 封面背景叠色不透明度（Folia: common.opacity，默认 .75） */
  bgCommonCoverOpacity: number
  /** 显示图层：像素 / 流体 / 混合（Folia: dithering / mesh / both） */
  displayMode: 'dithering' | 'mesh' | 'both'
  /** 颜色来源：封面与主题 / 仅封面取色（Folia: cover-theme / cover-only） */
  colorSource: 'cover-theme' | 'cover-only'
  /** 叠层开关（Folia: overlayEnabled） */
  overlayEnabled: boolean
  /** 仅在播放页启用动态效果（Folia: dynamicOnlyInPlayer） */
  latentDynamicOnly: boolean
  /** 增强节拍响应 */
  beatBoost: boolean
  /** 流体基础速度（Folia: meshSpeed，0–2，默认 .3） */
  latentMeshSpeed: number
  /** 流体随音频加速（Folia: meshAudioSpeed，0–2，默认 2） */
  latentMeshAudioSpeed: number
  /** 流体扭曲（Folia: meshDistortion，0–2，默认 .8） */
  meshDistortion: number
  /** 流体旋转（Folia: meshSwirl，0–1，默认 .1） */
  meshSwirl: number
  /** 叠层浓度（Folia: overlayOpacity，0–1，默认 .35） */
  latentOverlayOpacity: number
  /** 点阵速度（Folia: ditheringSpeed，0–2，默认 .1） */
  latentDitherSpeed: number
  /** 点阵随音频加速（Folia: ditheringAudioSpeed，0–2，默认 1.2） */
  latentDitherAudioSpeed: number
  /** 点阵尺寸（Folia: ditheringSize，0.5–8，默认 2.5） */
  latentDitherSize: number
  /** 点阵透明度（Folia: ditheringOpacity，0–1，默认 .55） */
  latentDitherOpacity: number
  /* ---- 嵌入档（v2.10.94 起照 Folia 的 url_background_list 模型）----
     Folia 不存单个地址，存一个列表 + 一个选中 id；每项是 {id, url, note}，
     note 默认取 url。渲染时取选中项，铺一个 iframe 当背景。 */
  /** 背景网页列表（Folia: url_background_list） */
  immBgUrls: ImmBgUrlItem[]
  /** 当前选中的那一项 id（Folia: url_background_selected_id） */
  immBgUrlSel: string | null
  /* ---- 莫奈背景：字段与取值范围照抄 Folia 的 monetBackgroundTuning ---- */
  /** 取色来源：由封面派生 / 用一张自己上传的全局面板图（Folia: cover-derived / uploaded-global） */
  monetSource: 'cover-derived' | 'uploaded-global'
  /** 铺法：整屏叠 / 半屏渐变（Folia: full-overlay / half-pane-gradient） */
  monetLayout: 'full-overlay' | 'half-pane-gradient'
  /** 底图模糊半径（px，0–60，Folia: backgroundBlurPx） */
  monetBlurPx: number
  /** 叠层浓度（0–1，Folia: backgroundOverlayOpacity） */
  monetOverlayOpacity: number
  /** 灰度（0–1，Folia: backgroundGrayscale） */
  monetGrayscale: number
  /** 饱和度（0–2，Folia: backgroundSaturation） */
  monetSaturation: number
  /** 洗色（0–1，Folia: backgroundWash） */
  monetWash: number
  /** 半屏偏移（-40–40，Folia: backgroundHalfPaneOffsetX） */
  monetHalfPaneOffsetX: number
  /** 洗色取色：自定义色 / 用主题色（Folia: custom / theme） */
  monetWashColorMode: 'theme' | 'custom'
  /** 洗色自定义色（#rrggbb） */
  monetWashCustomColor: string
  /** 背景漂移（Folia: backgroundDriftEnabled） */
  monetDriftEnabled: boolean
  /** 漂移强度（0–1，Folia: backgroundDriftStrength） */
  monetDriftStrength: number
  /** 竖条纹（Folia: backgroundStreaksEnabled） */
  monetStreaks: boolean
  /* 漫游背景，封面显示方式独立于自定义图片。 */
  /** 图片来源：跟封面 / 自选全局图（Folia: cover-derived / uploaded-global） */
  nomandSource: 'cover-derived' | 'uploaded-global'
  nomandFit: 'contain' | 'cover'
  /** 像素画、玻璃、纸张、网点、镜头和字符画 */
  nomandEffect: 'dithering' | 'fluted-glass' | 'paper-texture' | 'halftone-dots' | 'lens-distortion' | 'ascii'
  nomandAsciiScale: number
  nomandAsciiMotion: number
  nomandAsciiOriginalColors: boolean
  nomandAsciiInverted: boolean
  /** 像素画图案（Folia: ditheringType，2x2 / 4x4 / 8x8） */
  nomandDitherType: '2x2' | '4x4' | '8x8'
  /** 网点尺寸（Folia: size，.5–20，默认 3） */
  nomandSize: number
  /** 色阶数量（Folia: colorSteps，1–7，默认 4） */
  nomandColorSteps: number
  /** 保留图片原色（Folia: originalColors） */
  nomandOriginalColors: boolean
  /** 反转图片明度（Folia: inverted） */
  nomandInverted: boolean
  /** 纹理尺寸（Folia: flutedGlassSize，.1–1，默认 .5） */
  nomandGlassSize: number
  /** 纹理扭曲（Folia: flutedGlassDistortion，0–1，默认 .5） */
  nomandGlassDistortion: number
  /** 纹理模糊（Folia: flutedGlassBlur，0–1，默认 .08） */
  nomandGlassBlur: number
  /** 纸张对比度（Folia: paperTextureContrast，0–1，默认 .32） */
  nomandPaperContrast: number
  /** 纸张粗糙度（Folia: paperTextureRoughness，0–1，默认 .42） */
  nomandPaperRoughness: number
  /** 纸张纤维（Folia: paperTextureFiber，0–1，默认 .3） */
  nomandPaperFiber: number
  /** 网点尺寸（Folia: halftoneDotsSize，.1–1，默认 .5） */
  nomandDotSize: number
  /** 网点半径（Folia: halftoneDotsRadius，.1–2，默认 1.25） */
  nomandDotRadius: number
  /** 网点对比度（Folia: halftoneDotsContrast，0–1，默认 .4） */
  nomandDotContrast: number
  /** 网点保留原色（Folia: halftoneDotsOriginalColors） */
  nomandDotOriginalColors: boolean
  /** 网点反转明度（Folia: halftoneDotsInverted） */
  nomandDotInverted: boolean
  /** 色彩分离（Folia: lensDistortionSpread，0–1，默认 .45） */
  nomandLensSpread: number
  /** 镜头膨胀（Folia: lensDistortionBulge，-1–1，默认 .3） */
  nomandLensBulge: number
  /** 色彩色散（Folia: lensDistortionDispersion，0–1，默认 .65） */
  nomandLensDispersion: number
  /** 可读性叠色（Folia: overlayEnabled） */
  nomandOverlayEnabled: boolean
  /** 叠色透明度（Folia: overlayOpacity，0–1，默认 .35） */
  nomandOverlayOpacity: number
  /* ---- 空档 ---- */
  /** 纯空（Folia: sora 的 blank；关掉就露出底图） */
  soraBlank: boolean
  /* ---- 壁纸引擎（v2.10.177，插件 wallpaper-engine-bg 1.2.3） ---- */
  /** 取图来源：壁纸引擎库 / 我的图片与视频 */
  wpLibrary: 'we' | 'custom'
  /** 壁纸来源：伪随机 / 指定 / 跟随桌面 */
  wpMode: 'random' | 'fixed' | 'desktop'
  wpSeed: number
  wpReshuffle: 'song' | 'hour' | 'session'
  wpLiveOnly: boolean
  wpSceneFps: number
  wpFit: 'cover' | 'contain' | 'fill'
  wpMotion: number
  wpBlur: number
  wpDim: number
  wpSaturation: number
  wpReadability: number
  wpVignette: number
  wpRate: number
  wpSyncPause: boolean
  wpShowInfo: boolean
  wpPickId: string | null
  wpCustomId: string | null
}
export const IMM_BG_TUNING_DEFAULT: ImmBgTuning = {
  bgCommonDisableVignette: false,
  bgCommonDisableGeo: false,
  bgCommonCoverColor: false,
  bgCommonCoverOpacity: 0.75,
  displayMode: 'both',
  colorSource: 'cover-theme',
  overlayEnabled: true,
  latentDynamicOnly: true,
  /* v2.10.88：隐现（Folia 的 latent）14 个默认值换成 noLyricLines 里 ba 导出的真值 */
  beatBoost: true,
  latentMeshSpeed: 0.3,
  latentMeshAudioSpeed: 2,
  meshDistortion: 0.8,
  meshSwirl: 0.1,
  latentOverlayOpacity: 0.35,
  latentDitherSpeed: 0.1,
  latentDitherAudioSpeed: 1.2,
  latentDitherSize: 2.5,
  latentDitherOpacity: 0.55,
  immBgUrls: [],
  immBgUrlSel: null,
  monetSource: 'cover-derived',
  monetLayout: 'full-overlay',
  /* v2.10.88：13 个默认值全部换成 Folia 的真值（noLyricLines Sa 导出 = registry 里的 D）。
     上一版按语义猜的 40 / 0.35 / 0 正是「糊成一片、不像莫奈」的根因。 */
  monetBlurPx: 6,
  monetOverlayOpacity: 0.74,
  monetGrayscale: 0,
  monetSaturation: 1.05,
  monetWash: 0.34,
  monetHalfPaneOffsetX: 0,
  monetWashColorMode: 'theme',
  monetWashCustomColor: '#8fb7ff',
  monetDriftEnabled: true,
  monetDriftStrength: 0.5,
  monetStreaks: true,
  /* v2.10.93：漫游 19 项默认值全部换成 Folia 的真值
     （noLyricLines 里的 Pe 导出，registry 的 nomand/tuning.ts 用的就是它） */
  nomandSource: 'cover-derived',
  nomandFit: 'contain',
  nomandAsciiScale: 2.5,
  nomandAsciiMotion: 0.1,
  nomandAsciiOriginalColors: true,
  nomandAsciiInverted: false,
  nomandEffect: 'dithering',
  nomandDitherType: '8x8',
  nomandSize: 3,
  nomandColorSteps: 4,
  nomandOriginalColors: false,
  nomandInverted: false,
  nomandGlassSize: 0.5,
  nomandGlassDistortion: 0.5,
  nomandGlassBlur: 0.08,
  nomandPaperContrast: 0.32,
  nomandPaperRoughness: 0.42,
  nomandPaperFiber: 0.3,
  nomandDotSize: 0.5,
  nomandDotRadius: 1.25,
  nomandDotContrast: 0.4,
  nomandDotOriginalColors: false,
  nomandDotInverted: false,
  nomandLensSpread: 0.45,
  nomandLensBulge: 0.3,
  nomandLensDispersion: 0.65,
  nomandOverlayEnabled: true,
  nomandOverlayOpacity: 0.35,
  /* Folia 真值：noLyricLines 的 Fe = { blank: false } —— 默认是画粒子星空，
     只有打开「纯空」才留白。上一版按截图猜成 true，这里改正。 */
  soraBlank: false,
  /* 壁纸引擎（v2.10.177，Folia 插件 wallpaper-engine-bg 1.2.3 的默认值逐项照抄） */
  wpLibrary: 'we',
  wpMode: 'random',
  wpSeed: 20261105,
  wpReshuffle: 'song',
  wpLiveOnly: true,
  wpSceneFps: 30,
  wpFit: 'cover',
  wpMotion: 20,
  wpBlur: 0,
  wpDim: 0.06,
  wpSaturation: 1.05,
  wpReadability: 15,
  wpVignette: 0.3,
  wpRate: 1,
  wpSyncPause: true,
  wpShowInfo: false,
  /** 指定壁纸时选中的那张（'w-431960-<id>' / 'l-<id>'） */
  wpPickId: null,
  /** 「我的文件」里选中的那张（图片/视频，走 grantId 落地） */
  wpCustomId: null
}
const clampNumBg = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** 嵌入背景的 id，格式与 Folia 的 pd() 一致 */
function makeBgUrlId(): string {
  return `url-bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 嵌入列表归一（对应 Folia 的 qt() / Kt()）：丢掉没 url 的项，补齐 id 与 note。
 * 老版本只存了单个 embedUrl，升级时自动搬成列表第一项，不让用户重填一遍。
 */
function normalizeBgUrls(raw: unknown, legacyUrl?: unknown): ImmBgUrlItem[] {
  const out: ImmBgUrlItem[] = []
  if (Array.isArray(raw)) {
    for (const it of raw) {
      if (!it || typeof it !== 'object') continue
      const o = it as Record<string, unknown>
      const url = backgroundUrl(o.url)
      if (!url) continue
      const id = typeof o.id === 'string' && o.id.trim() && !out.some(item => item.id === o.id) ? o.id.trim() : makeBgUrlId()
      const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim() : url
      out.push({ id, url, note })
    }
  }
  const old = backgroundUrl(legacyUrl)
  if (!out.length && old) out.push({ id: makeBgUrlId(), url: old, note: old })
  return out
}

function normalizeBgTuning(map?: AppConfig['immersiveBgTuning']): ImmBgTuning {
  const m = map ?? {}
  const urls = normalizeBgUrls(m.immBgUrls, m.embedUrl)
  const selRaw = typeof m.immBgUrlSel === 'string' ? m.immBgUrlSel : null
  return {
    bgCommonDisableVignette:
      typeof m.bgCommonDisableVignette === 'boolean' ? m.bgCommonDisableVignette : false,
    bgCommonDisableGeo: typeof m.bgCommonDisableGeo === 'boolean' ? m.bgCommonDisableGeo : false,
    bgCommonCoverColor: typeof m.bgCommonCoverColor === 'boolean' ? m.bgCommonCoverColor : false,
    bgCommonCoverOpacity: clampNumBg(
      typeof m.bgCommonCoverOpacity === 'number' ? m.bgCommonCoverOpacity : 0.75,
      0,
      1
    ),
    displayMode:
      m.displayMode === 'dithering' || m.displayMode === 'mesh' || m.displayMode === 'both'
        ? m.displayMode
        : IMM_BG_TUNING_DEFAULT.displayMode,
    colorSource:
      m.colorSource === 'cover-only' || m.colorSource === 'cover-theme'
        ? m.colorSource
        : IMM_BG_TUNING_DEFAULT.colorSource,
    overlayEnabled: typeof m.overlayEnabled === 'boolean' ? m.overlayEnabled : IMM_BG_TUNING_DEFAULT.overlayEnabled,
    latentDynamicOnly: typeof m.latentDynamicOnly === 'boolean' ? m.latentDynamicOnly : true,
    beatBoost: typeof m.beatBoost === 'boolean' ? m.beatBoost : true,
    latentMeshSpeed: clampNumBg(typeof m.latentMeshSpeed === 'number' ? m.latentMeshSpeed : 0.3, 0, 2),
    /* v2.10.95：Folia 的键是 meshAudioSpeed；旧配置里存的是 audioSpeed，这里做一次迁移 */
    latentMeshAudioSpeed: clampNumBg(
      typeof m.latentMeshAudioSpeed === 'number'
        ? m.latentMeshAudioSpeed
        : typeof m.audioSpeed === 'number'
          ? m.audioSpeed
          : 2,
      0,
      2
    ),
    meshDistortion: clampNumBg(typeof m.meshDistortion === 'number' ? m.meshDistortion : 0.8, 0, 2),
    meshSwirl: clampNumBg(typeof m.meshSwirl === 'number' ? m.meshSwirl : 0.1, 0, 1),
    latentOverlayOpacity: clampNumBg(
      typeof m.latentOverlayOpacity === 'number' ? m.latentOverlayOpacity : 0.35,
      0,
      1
    ),
    latentDitherSpeed: clampNumBg(typeof m.latentDitherSpeed === 'number' ? m.latentDitherSpeed : 0.1, 0, 2),
    latentDitherAudioSpeed: clampNumBg(
      typeof m.latentDitherAudioSpeed === 'number' ? m.latentDitherAudioSpeed : 1.2,
      0,
      2
    ),
    latentDitherSize: clampNumBg(typeof m.latentDitherSize === 'number' ? m.latentDitherSize : 2.5, 0.5, 8),
    latentDitherOpacity: clampNumBg(
      typeof m.latentDitherOpacity === 'number' ? m.latentDitherOpacity : 0.55,
      0,
      1
    ),
    immBgUrls: urls,
    /* 选中项不在列表里就落到第一项（Folia 删项后的行为就是自动选第一项） */
    immBgUrlSel: selRaw && urls.some((u) => u.id === selRaw) ? selRaw : urls[0]?.id ?? null,
    monetSource: m.monetSource === 'uploaded-global' ? 'uploaded-global' : 'cover-derived',
    monetLayout: m.monetLayout === 'half-pane-gradient' ? 'half-pane-gradient' : 'full-overlay',
    monetBlurPx: clampNumBg(typeof m.monetBlurPx === 'number' ? m.monetBlurPx : 6, 0, 60),
    monetOverlayOpacity: clampNumBg(typeof m.monetOverlayOpacity === 'number' ? m.monetOverlayOpacity : 0.74, 0, 1),
    monetGrayscale: clampNumBg(typeof m.monetGrayscale === 'number' ? m.monetGrayscale : 0, 0, 1),
    monetSaturation: clampNumBg(typeof m.monetSaturation === 'number' ? m.monetSaturation : 1.05, 0, 2),
    monetWash: clampNumBg(typeof m.monetWash === 'number' ? m.monetWash : 0.34, 0, 1),
    monetHalfPaneOffsetX: clampNumBg(typeof m.monetHalfPaneOffsetX === 'number' ? m.monetHalfPaneOffsetX : 0, -40, 40),
    monetWashColorMode: m.monetWashColorMode === 'custom' ? 'custom' : 'theme',
    monetWashCustomColor:
      typeof m.monetWashCustomColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(m.monetWashCustomColor.trim())
        ? m.monetWashCustomColor.trim().toLowerCase()
        : '#8fb7ff',
    monetDriftEnabled: typeof m.monetDriftEnabled === 'boolean' ? m.monetDriftEnabled : true,
    monetDriftStrength: clampNumBg(typeof m.monetDriftStrength === 'number' ? m.monetDriftStrength : 0.5, 0, 1),
    monetStreaks: typeof m.monetStreaks === 'boolean' ? m.monetStreaks : true,
    /* ---- 漫游 19 项（v2.10.93）：一字不差照 Folia 的 go() 归一规则 ---- */
    nomandSource: m.nomandSource === 'uploaded-global' ? 'uploaded-global' : 'cover-derived',
    nomandFit: m.nomandFit === 'cover' ? 'cover' : 'contain',
    nomandAsciiScale: Math.round(2 * clampNumBg(typeof m.nomandAsciiScale === 'number' ? m.nomandAsciiScale : 2.5, 1, 4)) / 2,
    nomandAsciiMotion: clampNumBg(typeof m.nomandAsciiMotion === 'number' ? m.nomandAsciiMotion : 0.1, 0, 1.5),
    nomandAsciiOriginalColors: typeof m.nomandAsciiOriginalColors === 'boolean' ? m.nomandAsciiOriginalColors : true,
    nomandAsciiInverted: typeof m.nomandAsciiInverted === 'boolean' ? m.nomandAsciiInverted : false,
    nomandEffect:
      m.nomandEffect === 'fluted-glass' ||
      m.nomandEffect === 'paper-texture' ||
      m.nomandEffect === 'halftone-dots' ||
      m.nomandEffect === 'lens-distortion' ||
      m.nomandEffect === 'ascii' ||
      m.nomandEffect === 'dithering'
        ? m.nomandEffect
        : 'dithering',
    nomandDitherType:
      m.nomandDitherType === '2x2' || m.nomandDitherType === '4x4' || m.nomandDitherType === '8x8'
        ? m.nomandDitherType
        : '8x8',
    nomandSize: clampNumBg(typeof m.nomandSize === 'number' ? m.nomandSize : 3, 0.5, 20),
    nomandColorSteps: Math.round(clampNumBg(typeof m.nomandColorSteps === 'number' ? m.nomandColorSteps : 4, 1, 7)),
    nomandOriginalColors: typeof m.nomandOriginalColors === 'boolean' ? m.nomandOriginalColors : false,
    nomandInverted: typeof m.nomandInverted === 'boolean' ? m.nomandInverted : false,
    nomandGlassSize: Math.max(0.1, typeof m.nomandGlassSize === 'number' ? m.nomandGlassSize : 0.5),
    nomandGlassDistortion: clampNumBg(
      typeof m.nomandGlassDistortion === 'number' ? m.nomandGlassDistortion : 0.5,
      0,
      1
    ),
    nomandGlassBlur: clampNumBg(typeof m.nomandGlassBlur === 'number' ? m.nomandGlassBlur : 0.08, 0, 1),
    nomandPaperContrast: clampNumBg(typeof m.nomandPaperContrast === 'number' ? m.nomandPaperContrast : 0.32, 0, 1),
    nomandPaperRoughness: clampNumBg(
      typeof m.nomandPaperRoughness === 'number' ? m.nomandPaperRoughness : 0.42,
      0,
      1
    ),
    nomandPaperFiber: clampNumBg(typeof m.nomandPaperFiber === 'number' ? m.nomandPaperFiber : 0.3, 0, 1),
    nomandDotSize: Math.max(0.1, typeof m.nomandDotSize === 'number' ? m.nomandDotSize : 0.5),
    nomandDotRadius: clampNumBg(typeof m.nomandDotRadius === 'number' ? m.nomandDotRadius : 1.25, 0.1, 2),
    nomandDotContrast: clampNumBg(typeof m.nomandDotContrast === 'number' ? m.nomandDotContrast : 0.4, 0, 1),
    nomandDotOriginalColors: typeof m.nomandDotOriginalColors === 'boolean' ? m.nomandDotOriginalColors : false,
    nomandDotInverted: typeof m.nomandDotInverted === 'boolean' ? m.nomandDotInverted : false,
    nomandLensSpread: clampNumBg(typeof m.nomandLensSpread === 'number' ? m.nomandLensSpread : 0.45, 0, 1),
    nomandLensBulge: clampNumBg(typeof m.nomandLensBulge === 'number' ? m.nomandLensBulge : 0.3, -1, 1),
    nomandLensDispersion: clampNumBg(
      typeof m.nomandLensDispersion === 'number' ? m.nomandLensDispersion : 0.65,
      0,
      1
    ),
    nomandOverlayEnabled: typeof m.nomandOverlayEnabled === 'boolean' ? m.nomandOverlayEnabled : true,
    nomandOverlayOpacity: clampNumBg(
      typeof m.nomandOverlayOpacity === 'number' ? m.nomandOverlayOpacity : 0.35,
      0,
      1
    ),
    soraBlank: typeof m.soraBlank === 'boolean' ? m.soraBlank : false,
    wpLibrary: m.wpLibrary === 'custom' ? 'custom' : 'we',
    wpMode:
      m.wpMode === 'fixed' || m.wpMode === 'desktop' ? (m.wpMode as 'fixed' | 'desktop') : 'random',
    wpSeed: typeof m.wpSeed === 'number' ? Math.min(99999999, Math.max(0, Math.round(m.wpSeed))) : 20261105,
    wpReshuffle:
      m.wpReshuffle === 'hour' || m.wpReshuffle === 'session'
        ? (m.wpReshuffle as 'hour' | 'session')
        : 'song',
    wpLiveOnly: typeof m.wpLiveOnly === 'boolean' ? m.wpLiveOnly : true,
    wpSceneFps:
      typeof m.wpSceneFps === 'number' ? Math.min(60, Math.max(15, Math.round(m.wpSceneFps))) : 30,
    wpFit: m.wpFit === 'contain' || m.wpFit === 'fill' ? (m.wpFit as 'contain' | 'fill') : 'cover',
    wpMotion: typeof m.wpMotion === 'number' ? Math.min(100, Math.max(0, m.wpMotion)) : 20,
    wpBlur: typeof m.wpBlur === 'number' ? Math.min(40, Math.max(0, m.wpBlur)) : 0,
    wpDim: typeof m.wpDim === 'number' ? Math.min(0.85, Math.max(0, m.wpDim)) : 0.06,
    wpSaturation: typeof m.wpSaturation === 'number' ? Math.min(2, Math.max(0, m.wpSaturation)) : 1.05,
    wpReadability:
      typeof m.wpReadability === 'number' ? Math.min(100, Math.max(0, m.wpReadability)) : 15,
    wpVignette: typeof m.wpVignette === 'number' ? Math.min(1, Math.max(0, m.wpVignette)) : 0.3,
    wpRate: typeof m.wpRate === 'number' ? Math.min(2, Math.max(0.25, m.wpRate)) : 1,
    wpSyncPause: typeof m.wpSyncPause === 'boolean' ? m.wpSyncPause : true,
    wpShowInfo: typeof m.wpShowInfo === 'boolean' ? m.wpShowInfo : false,
    wpPickId: typeof m.wpPickId === 'string' && m.wpPickId.trim() ? m.wpPickId.trim() : null,
    wpCustomId: typeof m.wpCustomId === 'string' && m.wpCustomId.trim() ? m.wpCustomId.trim() : null
  }
}

/* ------------------------------------------------------------------ *
 * 歌词样式的公共参数（Folia 图三底部那一行，键名照它的与 Visualizer 源码）
 *   迷字旋转 / 排版模式 / 呼吸浮动 / 单词间距 / 防文字重叠
 * ------------------------------------------------------------------ */
export interface ImmLyricOpts {
  /** 迷字旋转（Folia: enableWordRotation） */
  enableWordRotation: boolean
  /** 排版模式（Folia: useLegacyLayout，旧排版=关） */
  useLegacyLayout: boolean
  /** 呼吸浮动 0–2，Folia 默认 1.00x */
  breathingFloatMultiplier: number
  /** 单词间距 0–2，Folia 默认 0.70x */
  wordSpacing: number
  /** 防文字重叠（Folia: avoidOverlap） */
  avoidOverlap: boolean
}
export const IMM_LYRIC_DEFAULT: ImmLyricOpts = {
  enableWordRotation: true,
  useLegacyLayout: false,
  breathingFloatMultiplier: 1,
  wordSpacing: 0.7,
  avoidOverlap: true
}
function normalizeLyric(map?: AppConfig['immersiveLyric']): ImmLyricOpts {
  const m = map ?? {}
  return {
    enableWordRotation:
      typeof m.enableWordRotation === 'boolean' ? m.enableWordRotation : IMM_LYRIC_DEFAULT.enableWordRotation,
    useLegacyLayout:
      typeof m.useLegacyLayout === 'boolean' ? m.useLegacyLayout : IMM_LYRIC_DEFAULT.useLegacyLayout,
    breathingFloatMultiplier: clampNumBg(
      typeof m.breathingFloatMultiplier === 'number' ? m.breathingFloatMultiplier : 1,
      0,
      2
    ),
    wordSpacing: clampNumBg(typeof m.wordSpacing === 'number' ? m.wordSpacing : 0.7, 0, 2),
    avoidOverlap: typeof m.avoidOverlap === 'boolean' ? m.avoidOverlap : IMM_LYRIC_DEFAULT.avoidOverlap
  }
}
/** 每档子菜单参数的读入：只认标量，键必须是 `样式.参数` 的形状 */
function normalizeParams(v?: AppConfig['immersiveParams']): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {}
  if (!v || typeof v !== 'object') return out
  for (const [k, val] of Object.entries(v)) {
    if (!/^[a-z]+\.[A-Za-z]+$/.test(k)) continue
    if (typeof val === 'number' && Number.isFinite(val)) out[k] = val
    else if (typeof val === 'boolean' || typeof val === 'string') out[k] = val
  }
  return out
}
/** 歌词来源策略，非法值回落到自动，优先歌曲自带的歌词。 */
export function normalizeLyricSource(v: unknown): LyricSourceMode {
  return v === 'local' || v === 'online' ? v : 'auto'
}

/** v2.11.0：均衡器 10 段增益归一（缺段/非法/超范围一律夹到 -12..+12 dB） */
export const EQ_FLAT_BANDS: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
export function normalizeEqBands(v: unknown): number[] {
  if (!Array.isArray(v) || v.length < 10) return [...EQ_FLAT_BANDS]
  return v.slice(0, 10).map((raw) => {
    const n = typeof raw === 'number' ? raw : Number(raw)
    if (!Number.isFinite(n)) return 0
    return Math.max(-12, Math.min(12, n))
  })
}

const IMM_STYLE_KEYS: ImmStyleKey[] = [
  'tune',
  'sonnet',
  'tempera',
  'lumiere',
  'hanabi',
  'machi',
  'nebbia',
  'metaphor',
  'cadenza',
  'diorama',
  'cappella',
  'fume',
  'partita',
  'pendolo',
  'classic',
  'monet',
  'claddagh',
  'tilt',
  'still',
  'bravais',
  'rings',
  'aurora'
]

/**
 * 全屏「场景」——与歌词样式正交的另一维（v2.10.77 起，v2.10.79 收成 Folia 的两格）。
 * 它只决定画面在什么空间里放映（有没有房间、屏幕在哪、多大），
 * 不决定字怎么动 —— 那是 ImmStyleKey 的事。两维自由组合。
 *
 *   flat   关   ，无空间，画面照旧铺满整屏（原点，保证老观感不回归）
 *   cinema 影厅 ，内容被投进一块银幕里，有帷幔、台口、座椅与厅灯
 */
export type ImmSpaceKey = 'flat' | 'cinema'
const IMM_SPACE_KEYS: ImmSpaceKey[] = ['flat', 'cinema']

/** 磁盘上的场景值一律校验；不认识的回落成 flat，脏配置不会让全屏打不开 */
function normalizeSpace(v?: string): ImmSpaceKey {
  return v && (IMM_SPACE_KEYS as string[]).includes(v) ? (v as ImmSpaceKey) : 'flat'
}

const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** 把磁盘上的微调读成完整四档；缺字段/越界一律回落到安全值，不会因为脏配置把画面弄坏 */
function normalizeTuning(map?: AppConfig['immersiveTuning']): Record<ImmStyleKey, ImmTuning> {
  const out = {} as Record<ImmStyleKey, ImmTuning>
  for (const k of IMM_STYLE_KEYS) {
    const t = map?.[k]
    out[k] = {
      intensity: clampNum(typeof t?.intensity === 'number' ? t.intensity : 1, 0.4, 2),
      fontScale: clampNum(typeof t?.fontScale === 'number' ? t.fontScale : 1, 0.8, 1.4),
      presentation: t?.presentation === 'line' || t?.presentation === 'sweep' ? t.presentation : 'motion',
      layout: t?.layout === 'left' || t?.layout === 'stagger' ? t.layout : 'center'
    }
  }
  return out
}

/** 把磁盘上的字体/字幕设置读成完整一份；缺字段/越界一律回落，脏配置不会把画面弄坏 */
function normalizeText(t?: AppConfig['immersiveText']): ImmText {
  const d = IMM_TEXT_DEFAULT
  const face = t?.fontFace
  const rows = t?.subRows
  return {
    fontFace: face === 'serif' || face === 'mono' || face === 'custom' ? face : 'sans',
    fontFamily: typeof t?.fontFamily === 'string' ? t.fontFamily.replace(/[^\p{L}\p{N} ._\-]/gu, '').slice(0, 80) : d.fontFamily,
    bottomSubtitle: t?.bottomSubtitle === true,
    fontSize: clampNum(typeof t?.fontSize === 'number' ? t.fontSize : d.fontSize, 0.85, 1.4),
    autoWeight: typeof t?.autoWeight === 'boolean' ? t.autoWeight : d.autoWeight,
    textOpacity: clampNum(typeof t?.textOpacity === 'number' ? t.textOpacity : d.textOpacity, 0.2, 1),
    subHidden: typeof t?.subHidden === 'boolean' ? t.subHidden : d.subHidden,
    subRows: rows === 1 || rows === 2 || rows === 3 ? rows : d.subRows,
    subFirstLine: t?.subFirstLine === 'original' ? 'original' : 'translation',
    subPreviewNext: typeof t?.subPreviewNext === 'boolean' ? t.subPreviewNext : d.subPreviewNext,
    subSubLine: t?.subSubLine === 'original' ? 'original' : 'translation',
    subOpacity: clampNum(typeof t?.subOpacity === 'number' ? t.subOpacity : d.subOpacity, 0.2, 1),
    subBg: typeof t?.subBg === 'boolean' ? t.subBg : d.subBg,
    subBlur: typeof t?.subBlur === 'boolean' ? t.subBlur : d.subBlur,
    harmonyShow: typeof t?.harmonyShow === 'boolean' ? t.harmonyShow : d.harmonyShow,
    harmonyBg: typeof t?.harmonyBg === 'boolean' ? t.harmonyBg : d.harmonyBg,
    subInheritFont: typeof t?.subInheritFont === 'boolean' ? t.subInheritFont : d.subInheritFont,
    subScale: clampNum(typeof t?.subScale === 'number' ? t.subScale : d.subScale, 0.85, 1.4),
    beatMode: t?.beatMode === 'off' || t?.beatMode === 'on' ? t.beatMode : 'analyzed',
    renderScale: t?.renderScale === .5 || t?.renderScale === .75 || t?.renderScale === 1 || t?.renderScale === 1.5 || t?.renderScale === 2 ? t.renderScale : 'hd',
    autoQuality: t?.autoQuality !== false,
    antialias: t?.antialias === 'on' || t?.antialias === 'off' ? t.antialias : 'auto'
  }
}

/** 歌曲右键菜单上下文 */
export interface CtxMenu {
  fromQueue?: boolean
  /** 从底部控制条打开时，按菜单右下角定位。 */
  above?: boolean
  x: number
  y: number
  track: Track
  list: Track[]
  index: number
}

const audio = new Audio()
audio.preload = 'auto'
// 频谱分析需要 Web Audio 接管；代理已返回 access-control-allow-origin:*，可安全跨域采样
audio.crossOrigin = 'anonymous'

/**
 * 真实音频时钟（v2.10.199）
 *
 * 为什么要有这个：状态里的 `currentTime` 来自 `timeupdate`，实测只有 ~4Hz。
 * 歌词样式以前拿它做锚点、再用 `performance.now()` 插值，有两个先天问题：
 *   1) seek / 暂停 / 换曲后，要等下一次 timeupdate（最多 250ms）才知道时间跳了，
 *      这 250ms 里字还在按旧位置往前走 —— 就是「某些样式歌词时间对不上」；
 *   2) 墙钟和音频时钟不是同一个时基（掉帧、音频设备抖动、播放速率变化都会累积偏差），
 *      几分钟后就能差出半句。
 * 直接用 `audio.currentTime` 就没有这些问题：它是浏览器根据音频硬件时基算出来的，
 * 读一次是纯取值（不触发重排），60fps 每帧读完全没问题。
 */
let seekGeneration = 0
/** 播放位置跳转时，动效直接定位，连续播放才做过渡。 */
export const seekRevision = (): number => seekGeneration
export const liveAudioTime = (): number => (audio ? audio.currentTime : 0)
export const liveAudioSeeking = (): boolean => Boolean(audio?.seeking)

/** 音频此刻是否真的在推进（暂停/未加载时为 false） */
export const liveAudioPlaying = (): boolean => assignedRequest === audioRequest && !audio.paused && !audio.ended

/**
 * v2.10.191：下一首预热器。
 * 只负责把下一首的字节塞进 Chromium 的 media cache（muted + 不出声、不进 WebAudio 图），
 * 等真的切过去时新源通常已经能立刻 canplay，切歌的「等一下才出声」被抹掉大半。
 */
const warmAudio = new Audio()
warmAudio.preload = 'auto'
warmAudio.muted = true
warmAudio.crossOrigin = 'anonymous'
let warmSrc = ''

/**
 * 淡变：切歌/暂停用过渡增益斜坡代替硬切，去掉「咔哒」和突兀的断音。
 * v2.10.192：淡变改由 Web Audio 的 GainNode 音频时钟驱动，不再用 requestAnimationFrame。
 * 旧实现里「淡出完成 → 换源」这一步挂在一个 rAF 回调上，而开特效时主线程被
 * Pixi/paper-shaders 每帧占满、窗口不可见时 rAF 直接停跑，回调可能永远不来，
 * 于是「切了下一首但播不出来」。现在的分工：
 *   - audio.volume = 用户音量（手动调，永远不被淡变改写）
 *   - gain.gain    = 过渡值（0..1），linearRampToValueAtTime 由音频线程推进
 *   - 关键副作用（换源/暂停）另有超时兜底，不依赖任何回调是否准时到达
 */
const FADE_OUT_MS = 150
const FADE_IN_MS = 260
/** 过渡增益节点：首次建 Web Audio 图时由 analyser 注入；拿不到就退化为音量斜坡 */
let gainRef: GainNode | null = null
export function bindFadeGain(g: GainNode | null): void {
  gainRef = g
  if (g) {
    const t = g.context.currentTime
    g.gain.cancelScheduledValues(t)
    g.gain.setValueAtTime(1, t)
  }
}
let fadeDeadline = 0
let fadeDoneCb: (() => void) | null = null
let fadeTimer = 0

function cancelFade(): void {
  if (fadeTimer) {
    window.clearTimeout(fadeTimer)
    fadeTimer = 0
  }
  fadeDoneCb = null
  fadeDeadline = 0
  const g = gainRef
  if (g) {
    const t = g.context.currentTime
    g.gain.cancelScheduledValues(t)
    g.gain.setValueAtTime(g.gain.value, t)
  }
}

/** 直接按到某个过渡值（不铺斜坡），换源 / 暂停恢复前用 */
function setFadeGain(v: number): void {
  fadeDeadline = 0
  const g = gainRef
  if (g) {
    const t = g.context.currentTime
    g.gain.cancelScheduledValues(t)
    g.gain.setValueAtTime(Math.max(0, Math.min(1, v)), t)
  }
}

/**
 * target 是「过渡增益」0..1（1 = 正常出声），与 audio.volume（用户音量）解耦。
 * done 只是通知，关键副作用另有超时兜底，绝不押在它身上。
 */
function fadeVolumeTo(target: number, ms: number, done?: () => void): void {
  cancelFade()
  const to = Math.max(0, Math.min(1, target))
  const g = gainRef

  if (!g) {
    /* 退化路径：没有 Web Audio 图时改元素音量，但用 setTimeout 而不是 rAF —— 
       rAF 停跑就是这次 bug 的成因，这里不能再用 */
    const uv = usePlayer.getState().volume
    const from = uv > 0 ? audio.volume / uv : 0
    const t0 = performance.now()
    fadeDeadline = t0 + ms + 120
    fadeDoneCb = done ?? null
    const step = (): void => {
      const p = ms > 0 ? Math.min(1, (performance.now() - t0) / ms) : 1
      const level = usePlayer.getState().volume
      audio.volume = Math.max(0, Math.min(1, (from + (to - from) * p) * level))
      if (p < 1) {
        fadeTimer = window.setTimeout(step, 16)
      } else {
        fadeTimer = 0
        fadeDeadline = 0
        const d = fadeDoneCb
        fadeDoneCb = null
        d?.()
      }
    }
    step()
    return
  }

  const t0 = g.context.currentTime
  const from = g.gain.value
  g.gain.cancelScheduledValues(t0)
  g.gain.setValueAtTime(from, t0)
  if (ms <= 0 || Math.abs(from - to) < 0.002) {
    g.gain.setValueAtTime(to, t0)
    fadeDeadline = 0
    fadeDoneCb = null
    done?.()
    return
  }
  g.gain.linearRampToValueAtTime(to, t0 + ms / 1000)
  fadeDeadline = performance.now() + ms + 120
  fadeDoneCb = done ?? null
  fadeTimer = window.setTimeout(() => {
    fadeTimer = 0
    fadeDeadline = 0
    const d = fadeDoneCb
    fadeDoneCb = null
    d?.()
  }, ms + 40)
}

const lyricCache = new Map<string, LrcLine[]>()
/** 这份歌词是从哪来的（本地 / netease·逐字 / kugou·逐字 …），排查「怎么又对不上」时看这里 */
const lyricSourceCache = new Map<string, string>()

/** 主进程在线歌词返回的结构（见 src/main/lyrics/online.ts 的 OnlineLyricHit） */
interface OnlineLyricHit {
  source: 'netease' | 'kugou' | 'qq'
  title: string
  artist: string
  raw: string
  translation: string
  format: 'krc' | 'lrc'
  wordLevel: boolean
  lineCount: number
  durationSec: number | null
  durationGap: number | null
  score: number
}
/**
 * v2.10.191：歌词对齐微调。
 * 不少 LRC 早/晚半秒，逐曲存一个偏移（秒），解析后统一平移行时间与逐字时间。
 * 原始行始终留在 lyricCache 里，改偏移是从原始数据重建，不会越改越偏。
 */
const LYRIC_OFFSET_KEY = 'anc:lyric-offset-v1'
let lyricOffsets: Record<string, number> = {}
try {
  const raw = localStorage.getItem(LYRIC_OFFSET_KEY)
  if (raw) lyricOffsets = (JSON.parse(raw) as Record<string, number>) || {}
} catch {
  lyricOffsets = {}
}

function offsetOf(guid: string): number {
  return lyricOffsets[guid] ?? 0
}

/** 只有还在唱的这首才允许写回 state，避免慢请求把别的歌的歌词顶上去 */
let originalLyrics: { guid: string; lines: LrcLine[]; clip?: boolean } | undefined
function visibleLyrics(raw: NonNullable<typeof originalLyrics>, offset: number): LrcLine[] {
  const shifted = offsetLines(raw.lines, offset)
  return raw.clip && assignedRequest === audioRequest && audio.duration > 0 && Number.isFinite(audio.duration)
    ? shifted.filter(line => line.time < audio.duration) : shifted
}
function emitLyrics(guid: string, lines: LrcLine[], clipStart?: number): void {
  if (currentGuid !== guid) return
  const paced = paceLyricLines(lines)
  const clip = clipStart !== undefined
  originalLyrics = { guid, clip, lines: clip ? rebaseLyrics(paced, clipStart) : paced }
  usePlayer.setState({ lyrics: visibleLyrics(originalLyrics, offsetOf(guid)), previewLyrics: [] })
}
let currentGuid = ''
let audioRequest = 0
// 选中曲目和真正换好音频源之间有网络等待、淡出两段空隙。旧媒体事件不能写回新曲目。
let assignedRequest = -1
let resolvingRequest = -1
let transportRevision = 0
let pausing = false
let queueRevision = 0
// A re-selection can cancel a delayed next-song intent without discarding a radio refill or audio source.
let selectionRevision = 0
let loadingCollection = 0
let applePauseRequest = -1
let lyricRequest = 0

function playbackUrl(url: string, port: number): string {
  return port ? `http://127.0.0.1:${port}/remote/stream?u=${encodeURIComponent(url)}` : url
}

function updatePlayingSpec(id: number, spec: AudioSpec, fromBytes = false): void {
  if (id !== audioRequest) return
  const { queue, index } = usePlayer.getState()
  const track = queue[index]
  if (!track || currentGuid !== track.guid || !track.sourcePlatform) return
  const audioSpec = withStreamRate(fromBytes ? probedSpec(track, spec) : playingSpec(track, spec),
    assignedRequest === id ? audio.duration : 0)
  const next = queue.slice()
  next[index] = trackWithPlayback(track, audioSpec)
  usePlayer.setState({ queue: next })
}
function enrichStream(guid: string, measured?: AudioSpec): void {
  const { queue, index } = usePlayer.getState()
  // 预热、交叉淡入也会先拿到下一首的音频头。缓存命中时不会再走代理，
  // 因此规格要留在对应的队列项上，只有当前媒体才能借用 audio.duration。
  const live = guid === currentGuid && guid === queue[index]?.guid && assignedRequest === audioRequest
  if (!guid || (!live && !measured)) return
  const target = live ? index : queue.findIndex(t => t.guid === guid)
  const track = queue[target]
  if (!track) return
  if (measured && ((track.sourcePlatform && track.sourcePlatform !== 'fnos') || track.localPath)) return
  const base = measured ? nasStreamSpec(track, measured) : track.audioSpec
  if (!base) return
  const audioSpec = withStreamRate(base, live ? audio.duration : 0)
  if (track.audioSpec === audioSpec) return
  const next = queue.slice()
  next[target] = trackWithPlayback(track, audioSpec)
  usePlayer.setState({ queue: next })
}
let volumeTimer = 0
// 拖至静音时保留上次音量，首次启动时若配置已为零，恢复到较轻的音量。
let lastAudibleVolume = 0.15
/** v2.11.0：均衡器拖动落盘节流（0 = 无挂起任务） */
let eqPersistTimer = 0
/** v2.11.0：睡眠定时器 ticker（1s 一跳，只在到期时停机） */
let sleepTicker = 0

/**
 * v2.11.0：把音频图拉起来（EQ 只挂在图上，没有图 EQ 就等于没开）。
 * 用动态 import 规避 store ↔ analyser 的静态循环依赖：analyser 已经 import 了 store。
 */
async function mountEqGraph(): Promise<void> {
  try {
    const m = await import('./analyser')
    m.ensureAnalyser()
    const { on, bands } = currentEq()
    m.setEq(on, bands)
  } catch {
    /* 建图失败就退化成「EQ 不生效、但播放照常」，不因为一个音效把播放打断 */
  }
}

/* ============================================================
   v2.11.1 跨曲目交叉淡入淡出
   ------------------------------------------------------------
   做法：曲尾还剩 N 秒时，用一个独立的 <audio>（xAudio）把「下一首」从 0s 起声，
   两条音量做交叉（主音频走 GainNode 的音频时钟淡出，入声走 xAudio.volume 斜坡），
   叠完由主音频「接力」：advance() 带 startAt 从 xAudio 的当前位置继续，
   主音频 260ms 淡入遮住接缝，xAudio 再退场。
   为什么不做双轨常驻：主播放器的时间轴、歌词、seek、淡变全绑在唯一那个 audio 上，
   双轨常驻等于把半个 store 重写；接力只要保证「重叠区间不断声」就达到听感目的。
   ============================================================ */
let xAudio: HTMLAudioElement | null = null
let crossfadeRevision = 0
let xActive = false
let xRampTimer = 0
let xHandoffTimer = 0
/** 接力瞬间 loadTrack 不要把 xAudio 掐掉（它还要垫 300ms） */
let xHandoffGuard = false
/** 正在异步取直链：这段窗口内不要再发第二路入声 */
let xPending = false

function incomingAudio(): HTMLAudioElement {
  if (!xAudio) {
    xAudio = new Audio()
    xAudio.crossOrigin = 'anonymous'
    xAudio.preload = 'auto'
    xAudio.volume = 0
  }
  return xAudio
}

/** 停掉入声（用户暂停 / 手动切歌 / 关掉交叉淡变时调用） */
function cancelCrossfade(): void {
  crossfadeRevision++
  if (xActive) {
    cancelFade()
    if (!audio.paused) {
      audio.volume = usePlayer.getState().volume
      setFadeGain(1)
    }
  }
  if (xRampTimer) {
    window.clearInterval(xRampTimer)
    xRampTimer = 0
  }
  if (xHandoffTimer) {
    window.clearTimeout(xHandoffTimer)
    xHandoffTimer = 0
  }
  xActive = false
  xPending = false
  const x = xAudio
  if (x) {
    if (!x.paused) x.pause()
    x.volume = 0
  }
}

/** 起声 + 交叉 + 排接力 */
function startIncoming(url: string, ms: number, revision: number): void {
  const x = incomingAudio()
  xPending = false
  xActive = true
  x.src = url
  x.currentTime = 0
  x.volume = 0
  x.muted = usePlayer.getState().muted
  void x.play().catch(() => {
    if (revision === crossfadeRevision && xActive) cancelCrossfade()
  })
  const t0 = performance.now()
  xRampTimer = window.setInterval(() => {
    const p = Math.min(1, Math.max(0, (performance.now() - t0) / ms))
    x.volume = usePlayer.getState().volume * p
    if (p >= 1 && xRampTimer) {
      window.clearInterval(xRampTimer)
      xRampTimer = 0
    }
  }, 40)
  /* 主音频同步淡出：两端时长一致才是「交叉」，而不是先后各淡一次 */
  fadeVolumeTo(0, ms)

  xHandoffTimer = window.setTimeout(() => {
    xHandoffTimer = 0
    if (xRampTimer) {
      window.clearInterval(xRampTimer)
      xRampTimer = 0
    }
    if (!xActive || revision !== crossfadeRevision) return
    const pos = x.currentTime || 0
    xActive = false
    xHandoffGuard = true
    advance(false, pos)
    xHandoffGuard = false
    /* 主音频从 pos 起来后会先拉 260ms 淡入；一听到它真的出声（playing），
       就把入声在 120ms 内退掉并暂停 —— 叠太久会变成「同一条旋律错 300ms 的双音」。
       万一主音频迟迟不出声（解码慢），500ms 硬退，避免两路一直叠着。 */
    let xFinished = false
    let xStopTimer = 0
    const finishX = (): void => {
      if (xFinished || revision !== crossfadeRevision) return
      xFinished = true
      if (xStopTimer) {
        window.clearTimeout(xStopTimer)
        xStopTimer = 0
      }
      const t0 = performance.now()
      const ramp = window.setInterval(() => {
        if (revision !== crossfadeRevision) { window.clearInterval(ramp); return }
        const p = Math.max(0, 1 - (performance.now() - t0) / 120)
        x.volume = usePlayer.getState().volume * p
        if (p <= 0) {
          window.clearInterval(ramp)
          x.pause()
          x.volume = 0
        }
      }, 20)
    }
    const onPlaying = (): void => {
      audio.removeEventListener('playing', onPlaying)
      finishX()
    }
    audio.addEventListener('playing', onPlaying)
    xStopTimer = window.setTimeout(() => {
      audio.removeEventListener('playing', onPlaying)
      finishX()
    }, 500)
  }, ms)
}

/** 每次 timeupdate 都问一遍：到没到该叠的区间 */
function maybeStartCrossfade(): void {
  if (xActive || xHandoffGuard || xPending || pausing || assignedRequest !== audioRequest) return
  const st = usePlayer.getState()
  const sec = st.crossfadeSec
  if (!sec || sec < 1) return
  if (audio.paused || !st.playing) return
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return
  if (st.queue.length < 2) return
  if (st.mode === 'repeat-one') return
  const remaining = audio.duration - audio.currentTime
  if (remaining <= 0.15 || remaining > sec) return
  const next = peekNextTrack()
  const cur = st.queue[st.index]
  if (!next || !next.guid || delegatesApple(next)) return
  if (cur && next.guid === cur.guid) return

  const startGuid = cur?.guid ?? ''
  const proxyPort = st.proxyPort
  const revision = ++crossfadeRevision
  const ms = Math.max(300, Math.min(sec * 1000, remaining * 1000))
  const stillOk = (): boolean => {
    const s = usePlayer.getState()
    const c = s.queue[s.index]
    return revision === crossfadeRevision && !xActive && s.playing && !audio.paused &&
      (c?.guid ?? '') === startGuid && peekNextTrack()?.guid === next.guid
  }

  const pl = parseGuid(next.guid)
  if (pl) {
    xPending = true
    /* 平台曲目直链要现取（带登录态），异步回来后再校一次，别叠到已经被切走的曲目上 */
    void platformLibrary
      .stream(pl.platform as PlatformSource, pl.id, 0)
      .then(({ url }) => {
        if (revision !== crossfadeRevision) return
        const left = (audio.duration - audio.currentTime) * 1000
        if (!stillOk() || left < 180 || left > sec * 1000 + 100) { xPending = false; return }
        startIncoming(playbackUrl(url, proxyPort), Math.min(left, ms), revision)
      })
      .catch(() => {
        if (revision === crossfadeRevision) xPending = false
        /* 拿不到直链就退回「曲终再切」，不影响正常播放 */
      })
    return
  }
  const url = next.localPath
    ? `http://127.0.0.1:${proxyPort}/local/stream?p=${encodeURIComponent(next.localPath)}`
    : streamUrl(proxyPort, next.guid)
  if (!url) return
  xPending = true
  startIncoming(url, ms, revision)
}
/** 元数据就绪前拖动进度条：先记住目标秒数，loadedmetadata 时再落下去 */
let pendingSeek: number | null = null
/** 连续解码/加载失败计数：坏文件自动跳过，连续 3 首才停 */
let consecutiveErrors = 0
// Chromium 可能在 error 事件前拒绝 play() 或先发 pause，保留本次播放意图供解码重试判断。
let playIntent = -1
/** 已经走过一次「强制 ffmpeg 兜底」的曲目 guid，防止来回重试打死循环 */
let forceDecodeGuid = ''

function syncMediaSession(track: Track): void {
  if (!('mediaSession' in navigator)) return
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: artistNames(track),
      album: track.album?.name ?? '',
      artwork: []
    })
  } catch {
    /* 忽略不支持的环境 */
  }
}

async function loadLyrics(guid: string, track?: Track, forceOnline = false): Promise<void> {
  /* v2.10.200：缓存不再放在最前面「先命中就返回」。
     原因见下面「自带歌词优先」那一段 —— 磁盘/内存缓存里躺的可能是上一轮的在线词，
     而这首歌其实自带了一份更准的 .lrc，先返回缓存就等于把自带的盖掉。
     现在顺序是：自带 → 在线缓存 → 在线检索。 */
  const revision = ++lyricRequest
  const current = (): boolean => currentGuid === guid && lyricRequest === revision
  usePlayer.setState({ lyricLoading: true })
  try {
    const p = parseGuid(guid)
    if (p && track) {
      const mode = usePlayer.getState().lyricSourceMode
      const preview = track.audioSpec?.preview === true
      const clipStart = preview && validClipStart(track.audioSpec?.clipStartMs, track.audioSpec?.fullDurationMs)
        ? track.audioSpec.clipStartMs : undefined
      const readOnly = preview && clipStart === undefined
      const seconds = lyricDuration(track, trackDuration(track))
      const display = (lines: LrcLine[], label: string): void => {
        if (!current()) return
        lyricSourceCache.set(guid, label + (readOnly ? '·试听阅读' : preview ? '·试听' : ''))
        if (readOnly) usePlayer.setState({ lyrics: [], previewLyrics: lines })
        else emitLyrics(guid, lines, clipStart)
      }
      // 优先原曲 ID，避免同名、现场版、翻唱串词。仅本地模式允许自建服务器自带歌词。
      const server = isSelfHosted(p.platform)
      const native = ['netease', 'kugou', 'qq', 'qishui'].includes(p.platform)
      if ((server && mode !== 'online') || (native && mode !== 'local')) {
        const q = [track.title, artistNames(track)].filter(Boolean).join(' ')
        const res = await window.fn.platforms.lyric(p.platform, q, p.id).catch(() => null)
        if (!current()) return
        if (res?.ok) {
          const lines = server ? parseLyricText(res.data?.raw || '').lines : platformLines(res.data?.lines ?? [])
          const gate = disqualifyLocalLyric(lines, seconds)
          if (lines.length && gate !== 'stale' && gate !== 'filler' && lyricBodyCount(lines) > 0) {
            display(lines, (server ? '服务器' : p.platform === 'qishui' ? '汽水' : '平台') + (hasWordLevel(lines) ? '·逐字' : '·整句'))
            return
          }
        }
      }
      if (mode === 'local') throw new Error('未找到自带歌词')
      const hit = await onlineLyricOf(track, forceOnline, current)
      if (!current()) return
      if (!hit) throw new Error('未匹配到歌词')
      const parsed = parseLyricText(hit.raw)
      if (disqualifyLocalLyric(parsed.lines, seconds)) throw new Error('版本不匹配')
      display(attachTranslation(parsed.lines, hit.translation), hit.source + (hit.wordLevel ? '·逐字' : '·整句'))
      return
    }

    /* -------------------- 本地曲库 / 本地音乐：自带歌词优先 -------------------- */
    const mode = usePlayer.getState().lyricSourceMode

    /* v2.10.200（龙爷的要求）：自带歌词优先，没自带才联网。
       自带 = 本地音乐同目录同名的 .lrc / .txt / .krc(.qrc)（走 lyrics:sibling），
              或 NAS 曲库索引里给这首歌配的那份词（走 /lyric/list）。
       命中就直接上屏、一个网络请求都不发 —— 顺序上它是第一优先级，不会再被在线结果覆盖。
       forceOnline（设置页「重新抓取当前这首」）反过来：跳过自带这份，直接重查在线。 */
    const local = forceOnline
      ? { lines: [] as LrcLine[], wordLevel: false }
      : await readLocalLyrics(guid, mode, track)
    if (!current()) return
    /* 行数门槛与在线那条一致：只有一两行的多半是坏文件/占位 txt，当没有自带词处理 */
    const durationSec = track ? trackDuration(track) / 1000 : 0
    /* v2.11.10：自带这份先过两道门再上屏（disqualifyLocalLyric）——
       ① 伪歌词：满屏只有「作词: / 作曲: / @migu music@」这类制作名单；
       ② 错版：歌词时间轴和音频长度明显不是同一首（末句排到歌外、或只覆盖前小半段）。
       命中任一条就先让位给在线；在线也拿不到时再拿它兜底，绝不让歌变成没词。 */
    const localGate = disqualifyLocalLyric(local.lines, durationSec)
    /* v2.11.40：器乐占位（[00:00.00]纯音乐，请欣赏）只有一行 —— 它不是坏文件，
       它本身就是这首歌的全部「歌词」，不能被三行门槛当坏词毙掉，也不该再去在线找别人的词。 */
    if (local.lines.length === 1 && /纯音乐|純音樂/.test(String(local.lines[0]?.text ?? '').trim())) {
      lyricSourceCache.set(guid, '纯音乐')
      emitLyrics(guid, local.lines)
      return
    }
    /* v2.11.12：自带词本来就是字级的（真逐字，极少但存在）就谁也别动它 */
    if (localGate === null && (mode === 'local' || hasWordLevel(local.lines))) {
      lyricSourceCache.set(guid, hasWordLevel(local.lines) ? '自带·逐字' : '自带')
      emitLyrics(guid, local.lines)
      return
    }

    /* v2.11.12：私有字级库 —— 离线回填从平台拿到的原始逐字时间戳。
       自带这份是整句、库里这首有真逐字，就用库里的：零网络、零延迟。
       「重新抓取」时跳过它，否则点了也永远拿回同一份。 */
    if (!forceOnline && track && track.title) {
      const wb = await wordBankLyricOf(track, durationSec)
      if (!current()) return
      if (wb) {
        lyricCache.set(guid, wb.lines)
        lyricSourceCache.set(guid, `${wb.source}·字级库`)
        emitLyrics(guid, wb.lines)
        return
      }
    }

    if (localGate === null) {
      /* v2.11.38：本地这份能用就直接用，不再先去在线找「逐字版」替换。
         实测那条路会把整首换成原唱/别人翻唱的同一首歌的词：时间轴对不上，
         还捎带一堆「词:某某 / 编曲:某某」制作名单。逐字点亮没有「唱的词对不对」重要。 */
      lyricSourceCache.set(guid, '自带')
      emitLyrics(guid, local.lines)
      return
    }

    if (mode === 'local') throw new Error('这首歌没有自带歌词（「只用本地」模式下不联网）')

    /* 在线这份：内存缓存 → 主进程磁盘缓存 → 三源择优（网易云 / 酷狗 / QQ）。
       磁盘缓存只存「在线」结果，自带那份永远在它前面判，所以不会被旧缓存盖住。 */
    const cached = lyricCache.get(guid)
    if (!forceOnline && cached?.length && !disqualifyLocalLyric(cached, durationSec)) {
      emitLyrics(guid, cached)
      return
    }

    if (!track) throw new Error('这首歌没有自带歌词')
    const hit = await onlineLyricOf(track, forceOnline, current)
    if (!current()) return
    if (!hit) {
      /* 在线三个源都没匹配到：错版/伪歌词那份也比整首没词强，退回自带这份 */
      if (local.lines.length >= 3) {
        lyricSourceCache.set(guid, localGate === 'filler' ? '自带·仅制作名单' : '自带·时间轴可疑')
        emitLyrics(guid, local.lines)
        return
      }
      throw new Error('这首歌没有自带歌词，线上三个源也没匹配到')
    }
    const parsed = parseLyricText(hit.raw)
    if (disqualifyLocalLyric(parsed.lines, durationSec)) throw new Error('在线歌词缺少正文或时间轴不完整')
    const lines = attachTranslation(parsed.lines, hit.translation)
    lyricCache.set(guid, lines)
    lyricSourceCache.set(guid, `${hit.source}${hit.wordLevel ? '·逐字' : '·整句'}`)
    emitLyrics(guid, lines)
  } catch {
    /* v2.10.182：失败不再写负缓存 —— 平台接口偶发超时/限流时，
       下一首切回来还能再取一次；确实没词的曲子只会多打一次请求，无副作用 */
    // 切歌/切换来源时已清空旧词。手动刷新失败，保留本曲之前可读的歌词。
    if (current() && !forceOnline) usePlayer.setState({ lyrics: [], previewLyrics: [] })
  } finally {
    if (current()) usePlayer.setState({ lyricLoading: false })
  }
}

/**
 * 这份词是不是真逐字（v2.11.12）：至少要有一行拆出了多个字级时刻，
 * 只有整句时间戳的一律算「整句」。
 */
function hasWordLevel(lines: LrcLine[]): boolean {
  return lines.some((l) => Array.isArray(l.words) && l.words.length > 1)
}

/**
 * 查私有字级库（v2.11.12）。
 * 库里存的是平台原文（KRC / 增强 LRC），解析、门禁都用与别处同一套函数，
 * 所以不存在「库里塞进来一份看不懂的东西」的风险。
 */
async function wordBankLyricOf(
  track: Track,
  durationSec: number
): Promise<{ lines: LrcLine[]; source: string } | null> {
  try {
    const res = await window.fn.lyrics.wordbank(track.title ?? '', artistNames(track) ?? '', durationSec)
    if (!res || res.ok !== true) return null
    const data = res.data as { raw?: string; source?: string }
    if (!data.raw) return null
    const parsed = parseLyricText(data.raw)
    if (parsed.lines.length < 3) return null
    /* 与在线同一条门：库里的东西也不能是伪歌词/错版 */
    if (disqualifyLocalLyric(parsed.lines, durationSec) !== null) return null
    if (!hasWordLevel(parsed.lines)) return null
    return { lines: parsed.lines, source: data.source || '字级库' }
  } catch {
    return null
  }
}

/**
 * 取这首歌「自带」的那份词并解析。
 *
 * v2.10.200 起本地音乐也走这里了：以前 `local:` 开头直接 return 空，
 * 于是本地磁盘曲目明明目录里有同名 .lrc，却永远只显示在线词（甚至没词）。
 * 现在：
 *   · local:<md5> → 主进程读同目录同名 .lrc / .txt / .krc(.qrc)，命中即用
 *   · 其余 guid   → NAS 曲库索引那份（/lyric/list）
 * 任何失败都退化成空，调用方会去联网。
 */
async function readLocalLyrics(
  guid: string,
  mode: 'auto' | 'local' | 'online',
  track?: Track
): Promise<{ lines: LrcLine[]; wordLevel: boolean }> {
  if (mode === 'online') return { lines: [], wordLevel: false }
  try {
    if (guid.startsWith('local:')) {
      const path = track?.localPath?.trim()
      if (!path) return { lines: [], wordLevel: false }
      const res = await window.fn.lyrics.sibling(path)
      if (!res || res.ok !== true) return { lines: [], wordLevel: false }
      const raw = String((res.data as { raw?: string } | undefined)?.raw ?? '')
      if (!raw) return { lines: [], wordLevel: false }
      /* 自带文件可能是 .krc/.qrc（本来就有逐字），直接按原文解析，别再套 extractLrc */
      const parsed = parseLyricText(raw)
      return {
        lines: parsed.lines,
        wordLevel: parsed.lines.some((l) => Boolean(l.words?.length))
      }
    }
    const raw = await api.lyricRaw(guid)
    const parsed = parseLyricText(extractLrc(raw))
    return {
      lines: parsed.lines,
      wordLevel: parsed.lines.some((l) => Boolean(l.words?.length))
    }
  } catch {
    return { lines: [], wordLevel: false }
  }
}

/**
 * 本地曲目取在线歌词（歌名 + 歌手 + 时长）。任何失败都返回 null，由调用方回落本地。
 * v2.10.195：主进程侧带磁盘缓存，同一首第二次直接 0 网络命中；
 * force=true 跳过缓存（设置页「重新抓取」用）。
 */
async function onlineLyricOf(track: Track, force: boolean, current: () => boolean): Promise<OnlineLyricHit | null> {
  try {
    const durationSec = lyricDuration(track, trackDuration(track))
    const request = () => window.fn.lyrics.online(String(track.title ?? ''), artistNames(track), durationSec, force)
    let res = await request()
    // 只对明确的网络中断或超时补一次，不给预取、已切走的歌曲和正常空结果重试。
    if (res?.ok === false && res.code === -2 && current()) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 800))
      if (!current() || usePlayer.getState().lyricSourceMode === 'local') return null
      res = await request()
    }
    if (!res || res.ok !== true) return null
    return res.data as OnlineLyricHit
  } catch {
    return null
  }
}

/**
 * 预取下一首的在线歌词（v2.10.195）
 *
 * 在线歌词慢在「切过去才开始搜」。这里在当前这首词已经上屏之后，
 * 延后 1.2 秒去把下一首的词先查好落进磁盘缓存；真切过去时直接命中。
 * 用户快速连跳时，1.2 秒内的多次调用只会剩下最后一次真正发出（前面的定时器被替换），
 * 不会给接口造成连打。
 */
let prefetchTimer = 0

/**
 * 「下一首」到底是谁（v2.10.198）
 *
 * 以前预热直接取 queue[index + 1]，那只是队列的下一行；随机模式下真正要放的是
 * playOrder 里的下一格，于是预热到的常是错曲（白跑一趟接口，真切歌还是要等）。
 * 这里按advance同一套规则算，只读不切。
 */
function peekNextTrack(): Track | undefined {
  const st = usePlayer.getState()
  const { queue, index, mode, playOrder } = st
  if (queue.length <= 1 || index < 0 || index >= queue.length) return undefined
  const order =
    playOrder.length === queue.length && playOrder.indexOf(index) >= 0
      ? playOrder
      : buildOrder(mode, queue.length, index)
  const pos = order.indexOf(index)
  if (pos < 0) return undefined
  const targetPos = pos + 1
  if (targetPos >= order.length) {
    /* 顺序播放到队尾会自动停；随机播完一轮会重新洗牌，下一首不可知 —— 都不预热 */
    if (mode === 'order' || mode === 'shuffle') return undefined
    return queue[order[0]]
  }
  return queue[order[targetPos]]
}

function prefetchNextLyric(): void {
  try {
    if (prefetchTimer) window.clearTimeout(prefetchTimer)
    prefetchTimer = 0
    const st = usePlayer.getState()
    if (normalizeLyricSource(st.lyricSourceMode) === 'local') return
    const next = peekNextTrack()
    if (!next || !next.title) return
    /* 平台曲目的词走平台自己的接口，不在这条链上 */
    if (parseGuid(next.guid)) return
    const revision = audioRequest
    const eligible = (): boolean =>
      revision === audioRequest && usePlayer.getState().lyricSourceMode !== 'local' && peekNextTrack()?.guid === next.guid
    prefetchTimer = window.setTimeout(() => {
      prefetchTimer = 0
      /* 1.2 秒里用户可能已经切歌了，重算一遍「下一首」确认没变再发请求 */
      if (!eligible()) return
      void (async (): Promise<void> => {
        /* v2.10.200：下一首自带歌词就不用联网了 —— 切过去时自带那份必然先命中，这一枪纯浪费 */
        if (next.localPath) {
          const sib = await window.fn.lyrics.sibling(next.localPath).catch(() => null)
          if (sib?.ok || !eligible()) return
        }
        const secs = Math.round(trackDuration(next) / 1000)
        await window.fn.lyrics.online(String(next.title ?? ''), artistNames(next), secs)
      })().catch(() => { /* 预取失败不影响当前播放 */ })
    }, 1200)
  } catch {
    /* 预热失败只是没占到便宜，不影响播放 */
  }
}

/** 待上报播放记录的曲目（真正开始发声时上报一次，跳过/加载失败不上报） */
let pendingReportGuid: string | null = null

function resetMedia(): void {
  audio.pause()
  if (audio.hasAttribute('src')) {
    audio.removeAttribute('src')
    audio.load()
  }
}

function stopPlaybackSession(): void {
  cancelPlaybackSave()
  resetLibraryCache()
  lyricCache.clear()
  lyricSourceCache.clear()
  consecutiveErrors = 0
  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = 'none'
    navigator.mediaSession.metadata = null
  }
  ++audioRequest
  ++lyricRequest
  ++transportRevision
  ++queueRevision
  pausing = false
  resolvingRequest = assignedRequest = -1
  pendingSeek = null
  pendingReportGuid = null
  currentGuid = ''
  originalLyrics = undefined
  if (prefetchTimer) window.clearTimeout(prefetchTimer)
  if (sleepTicker) window.clearInterval(sleepTicker)
  sleepTicker = 0
  cancelCrossfade()
  if (xAudio?.hasAttribute('src')) {
    xAudio.removeAttribute('src')
    xAudio.load()
  }
  cancelFade()
  resetMedia()
  warmSrc = ''
  warmAudio.removeAttribute('src')
  warmAudio.load()
  usePlayer.setState({
    pendingPlay: false, playing: false, currentTime: 0, duration: 0, sleepEndsAt: null,
    lyricLoading: false, previewLyrics: [], lyricOffset: 0, audioError: null,
    immersive: false, immQueueOpen: false, sodaQueue: undefined
  })
  try { localStorage.removeItem('anc:last-session') } catch { /* 本机存储不可用 */ }
}

function disconnectNas(config: AppConfig): void {
  const s = usePlayer.getState()
  const { queue, index, playOrder, retained } = withoutNas(s.queue, s.index, s.playOrder)
  if (!retained) {
    stopPlaybackSession()
  } else {
    ++queueRevision
    resetLibraryCache()
    lyricCache.clear()
    lyricSourceCache.clear()
    if (queue.length !== s.queue.length) {
      cancelCrossfade()
      if (prefetchTimer) window.clearTimeout(prefetchTimer)
      warmSrc = ''
      warmAudio.removeAttribute('src')
      warmAudio.load()
    }
    try { localStorage.removeItem('anc:last-session') } catch { /* 不支持本机存储 */ }
  }
  usePlayer.setState({
    queue, index, playOrder, config,
    authError: '', baseUrl: '', authed: false, user: null,
    nasRev: s.nasRev + 1,
    ...(!retained ? { showLyrics: false, showQueue: false, lyrics: [] } : {}),
    ...(s.source === 'fnos' ? { history: [], route: s.route.name === 'settings' || s.route.name === 'local'
      ? s.route : { name: 'home' as const } } : {})
  })
  if (retained) savePlayback(true)
  else if (index >= 0) loadTrack(queue[index], false)
}

/** 播放尝试及其重试都只属于当前操作，包括同一首歌被连续选择的情形。 */
function playAssigned(retries = 0): void {
  if (assignedRequest !== audioRequest) return
  stopApplePanel()
  playIntent = audioRequest
  const revision = ++transportRevision
  pausing = false
  cancelFade()
  if (audio.paused) {
    if (gainRef) setFadeGain(0)
    else audio.volume = 0
  }
  else fadeVolumeTo(1, 90)
  usePlayer.setState({ pendingPlay: true, audioError: null })
  const attempt = (left: number): void => {
    if (revision !== transportRevision || assignedRequest !== audioRequest) return
    void audio.play().then(() => {
      if (revision === transportRevision && assignedRequest === audioRequest && !audio.paused) {
        usePlayer.setState({ pendingPlay: false, playing: true })
      }
    }).catch((e: unknown) => {
      if (revision !== transportRevision || assignedRequest !== audioRequest) return
      if (left > 0 && !audio.error && audio.paused && usePlayer.getState().pendingPlay) {
        window.setTimeout(() => attempt(left - 1), 240)
        return
      }
      if (audio.error || (e instanceof Error && e.name === 'AbortError')) {
        usePlayer.setState({ pendingPlay: false, playing: !audio.paused })
        return
      }
      const msg = e instanceof Error ? e.message : String(e)
      usePlayer.setState({ pendingPlay: false, playing: false,
        audioError: msg.includes('no supported source') ? '当前格式无法解码' : `播放失败：${msg}` })
    })
  }
  attempt(retries)
}

// Use Apple Music's own session. A late reply from a previous song cannot move the new queue.
export function onAppleTrack(event: AppleTrackEvent): void {
  const session = useApplePanel.getState()
  if (session.request !== event.request || event.request !== audioRequest || !session.active) return
  const state = usePlayer.getState()
  if (state.queue[state.index]?.guid !== currentGuid) return
  const phase = event.state
  if (phase === 'playing' || phase === 'paused') {
    if (phase === 'paused' && applePauseRequest === event.request) applePauseRequest = -1
    if (!session.started || session.playing !== (phase === 'playing'))
      useApplePanel.setState({started:true, loading:false, issue:'', playing:phase === 'playing'})
    usePlayer.setState({playing:phase === 'playing', pendingPlay:false, audioError:null,
      ...(event.duration ? {duration:event.duration, currentTime:event.position ?? 0} : {})})
    return
  }
  usePlayer.setState({playing:false, pendingPlay:false})
  applePauseRequest = -1
  if (phase === 'ended') {
    useApplePanel.setState({playing:false, started:false, loading:false})
    if (state.mode === 'repeat-one' || (state.mode === 'repeat-all' && state.queue.length === 1))
      loadTrack(state.queue[state.index],true)
    else advance(true)
    return
  }
  useApplePanel.setState({playing:false, loading:false, started:false, issue:phase})
}

function playInApple(id:string, request:number): void {
  const state = usePlayer.getState()
  useApplePanel.setState({ request, active:true, visible:false, loading:true, playing:false,
    started:false, issue:'', error:'', sheet:false })
  usePlayer.setState({pendingPlay:true})
  const fail = () => onAppleTrack({request, state:'failed'})
  void window.fn.platforms.playApple(appleRegion(), id, request, state.muted ? 0 : state.volume)
    .then(reply=>{if (!reply?.ok) fail()},fail)
}

useApplePanel.subscribe((next, prev) => {
  if (prev.request && !next.request && prev.request === audioRequest)
    usePlayer.setState({playing:false, pendingPlay:false})
})

export function pauseForApple(): void {
  const state = usePlayer.getState()
  if (state.playing || state.pendingPlay || !audio.paused) pausePlayback(80)
  if (state.source === 'spotify') void window.fn.platforms.spotify?.('close').catch(() => {})
}

function pausePlayback(ms: number): void {
  playIntent = -1
  const revision = ++transportRevision
  cancelCrossfade()
  usePlayer.setState({ pendingPlay: false })
  if (assignedRequest !== audioRequest || audio.paused) {
    pausing = false
    return
  }
  pausing = true
  const stop = (): void => {
    if (!pausing || revision !== transportRevision) return
    pausing = false
    if (!audio.paused) audio.pause()
  }
  fadeVolumeTo(0, ms, stop)
  window.setTimeout(stop, ms + 90)
}

/** Re-selecting an active song means play/resume; restarting is reserved for ended or failed sessions. */
function resumeCurrentTrack(track: Track): boolean {
  const state = usePlayer.getState()
  if (currentGuid !== track.guid || state.audioError) return false
  if (delegatesApple(track)) {
    const panel = useApplePanel.getState()
    if (!appleInternal() || panel.request !== audioRequest || !panel.active || panel.issue || panel.error) return false
    if (state.pendingPlay) return true
    if (!panel.started) return false
    if (!panel.playing || applePauseRequest === audioRequest) {
      applePauseRequest = -1
      window.fn.platforms.appleCommand('resume')
    }
    return true
  }
  if (resolvingRequest === audioRequest) {
    if (!state.pendingPlay) usePlayer.setState({ pendingPlay: true })
    return true
  }
  if (assignedRequest !== audioRequest || !audio.src || audio.error || audio.ended) return false
  if (pausing || (audio.paused && !state.pendingPlay)) state.toggle()
  return true
}

function loadTrack(track: Track | undefined, autoplay: boolean, startAt = 0, userAction = true): void {
  if (!track) return
  applePauseRequest = -1
  const internal = delegatesApple(track) && appleInternal()
  if ((autoplay && !delegatesApple(track)) || (useApplePanel.getState().request && (!internal || !autoplay))) stopApplePanel()
  cancelPlaybackSave()
  const handoff = xHandoffGuard
  xHandoffGuard = false
  if (!handoff) cancelCrossfade()
  cancelFade()
  pausing = false
  ++transportRevision
  const { proxyPort } = usePlayer.getState()
  const pl = parseGuid(track.guid)
  currentGuid = track.guid
  const requestId = ++audioRequest
  resolvingRequest = requestId
  const current = (): boolean => audioRequest === requestId && currentGuid === track.guid
  lyricRequest++
  forceDecodeGuid = ''
  pendingReportGuid = pl || track.localPath ? null : track.guid
  pendingSeek = Number.isFinite(startAt) && startAt > .05 ? startAt : null
  originalLyrics = undefined
  if (delegatesApple(track)) {
    // 恢复队列不出声。内置播放沿用 Anc 队列，浏览器模式仅在用户操作时打开。
    assignedRequest = resolvingRequest = -1
    pendingSeek = null
    resetMedia()
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none'
      navigator.mediaSession.metadata = null
    }
    usePlayer.setState({ playing: false, pendingPlay: false, lyrics: [], previewLyrics: [],
      lyricLoading: false, lyricOffset: 0, audioError: null, duration: 0, currentTime: 0 })
    const appleId = track.platformId || pl?.id
    if (autoplay && internal && appleId && /^[1-9]\d*$/.test(appleId) && typeof window.fn.platforms.playApple === 'function') {
      playInApple(appleId,requestId)
    } else if (autoplay && userAction) void openAppleMusic(track).catch(() => {
      if (current()) usePlayer.setState({ audioError: '无法打开 Apple Music，请在音源设置中切换播放方式' })
    })
    return
  }
  usePlayer.setState({
    pendingPlay: autoplay, playing: false, currentTime: pendingSeek ?? 0, duration: trackDuration(track) / 1000,
    audioError: null, lyrics: [], previewLyrics: [], lyricLoading: true, lyricOffset: offsetOf(track.guid)
  })
  const startSource = (url: string): void => {
    const begin = (): void => {
      if (!current() || resolvingRequest !== requestId) return
      resolvingRequest = -1
      cancelFade()
      audio.src = url
      assignedRequest = requestId
      const state = usePlayer.getState()
      audio.volume = state.volume
      audio.muted = state.muted
      if (state.pendingPlay) playAssigned(1)
    }
    if (!handoff && !audio.paused && audio.readyState >= 2) {
      fadeVolumeTo(0, FADE_OUT_MS, begin)
      window.setTimeout(begin, FADE_OUT_MS + 80)
    } else begin()
  }
  if (pl) {
    // 等待链接时立即停旧曲。即使取流失败，也不能把上一首放在新歌的标题下继续播放。
    resetMedia()
    void platformLibrary.stream(pl.platform as PlatformSource, pl.id, requestId)
      .then(({ url, spec }) => {
        if (!current()) return
        updatePlayingSpec(requestId, spec)
        startSource(playbackUrl(url, proxyPort))
        void loadLyrics(track.guid, { ...track, audioSpec: playingSpec(track, spec) })
      })
      .catch((e: unknown) => {
        if (!current()) return
        resolvingRequest = -1
        pendingReportGuid = null
        usePlayer.setState({ pendingPlay: false, playing: false, audioError: e instanceof Error ? e.message : '未能获取播放链接' })
        void loadLyrics(track.guid, track)
      })
  } else {
    startSource(track.localPath
      ? `http://127.0.0.1:${proxyPort}/local/stream?p=${encodeURIComponent(track.localPath)}`
      : streamUrl(proxyPort, track.guid))
    void loadLyrics(track.guid, track)
  }
  syncMediaSession(track)
  prefetchNextLyric()
}

function warmNextTrack(): void {
  try {
    const st = usePlayer.getState()
    if (!st.proxyPort || st.queue.length < 2) return
    const next = peekNextTrack()
    if (!next || !next.guid) return
    // 平台曲目直链要现取（带登录态），预热等于多打一次接口，跳过
    if (parseGuid(next.guid)) return
    const url = next.localPath
      ? `http://127.0.0.1:${st.proxyPort}/local/stream?p=${encodeURIComponent(next.localPath)}`
      : streamUrl(st.proxyPort, next.guid)
    if (url === warmSrc) return
    warmSrc = url
    warmAudio.src = url
    warmAudio.load()
  } catch {
    /* 预热失败只是少省一点时间，不影响播放 */
  }
}

/** 沿播放序列前进到下一首：末尾时 order+自动播完=停止，随机=重新洗牌从新序列第二首起，其余绕回开头 */
function advance(auto: boolean, startAt = 0): void {
  const state = usePlayer.getState()
  const { queue, index, mode } = state
  if (!queue.length || index < 0) return

  // 队列里只剩当前这一首（首次安装 / 只恢复了单曲的旧会话）时没有「下一首」可切，
  // 先去服务端补一条队列，再切歌，避免点了只原地重播
  if (queue.length <= 1) {
    if (state.source === 'qishui') {
      if (auto) usePlayer.setState({ playing: false, pendingPlay: false, currentTime: 0 })
      if (state.sodaQueue) {
        const request = audioRequest
        const selection = selectionRevision
        void state.ensureShufflePool().then(() => {
          const now = usePlayer.getState()
          if (selection === selectionRevision && now.sodaQueue === state.sodaQueue &&
              audioRequest === request && now.queue.length > 1) advance(auto)
        })
      }
      return
    }
    if (!auto) void extendQueueFromServer()
    else usePlayer.setState({ playing: false, pendingPlay: false, currentTime: 0 })
    return
  }

  // 序列与队列长度不一致（插队 / 补池 / 历史写入）时先重建；
  // 长度一致但里面找不到当前曲（重开软件恢复上次会话时的常见状态）也要重建，
  // 否则 indexOf 返回 -1 会静默不切歌
  let playOrder = state.playOrder
  if (playOrder.length !== queue.length || (index >= 0 && playOrder.indexOf(index) < 0)) {
    playOrder = buildOrder(mode, queue.length, index)
    usePlayer.setState({ playOrder })
  }

  let pos = playOrder.indexOf(index)
  // 兜底：重建后仍找不到，就按队列下标当作当前位置，保证点一次就切歌
  if (pos < 0) pos = index
  if (pos < 0) return

  let targetPos = pos + 1
  if (targetPos >= playOrder.length) {
    if (mode === 'order' && auto) {
      audio.pause()
      usePlayer.setState({ playing: false, pendingPlay: false, currentTime: 0 })
      return
    }
    if (mode === 'shuffle' && queue.length > 1) {
      // 随机模式播完一轮：重新洗牌（当前歌仍置顶），从新序列的第二首继续，不会原地重复
      const reshuffled = shuffledOrder(queue.length, index)
      usePlayer.setState({ playOrder: reshuffled })
      targetPos = 1
      playOrder = reshuffled
    } else {
      targetPos = 0
    }
  }
  let target = playOrder[targetPos]
  if (target == null) return
  // 队列里同一首歌可能出现两次（历史恢复 + 补池），落到重复项上会「原地重播」，
  // 这里再往前挪一格，保证点一次下一首一定换歌
  const curGuid = queue[index]?.guid
  if (!auto && queue.length > 1 && curGuid && queue[target]?.guid === curGuid) {
    let p2 = targetPos + 1
    if (p2 >= playOrder.length) p2 = 0
    target = playOrder[p2]
    if (target == null) return
  }
  usePlayer.setState({ index: target })
  loadTrack(queue[target], true, startAt, !auto)
}

/** 队列只有一首时，用「最近播放 / 曲库」补一条队列，然后立刻切到下一首 */
async function extendQueueFromServer(): Promise<void> {
  const st = usePlayer.getState()
  const cur = st.queue[st.index]
  if (!cur || st.queue.length !== 1 || cur.localPath || (cur.sourcePlatform ?? 'fnos') !== st.source) return
  const revision = queueRevision
  const request = audioRequest
  const selection = selectionRevision
  const valid = (): boolean => {
    const now = usePlayer.getState()
    return selection === selectionRevision && revision === queueRevision && request === audioRequest &&
      now.source === st.source && now.queue.length === 1
  }
  let list: Track[] = []
  try {
    const hist = await api.history()
    list = hist.list
  } catch {
    /* 历史拿不到就退到曲库 */
  }
  if (!valid()) return
  if (list.length < 2) {
    try {
      const all = await api.tracks(1, 300)
      list = all.list
    } catch {
      return
    }
  }
  if (!valid()) return
  const tracks = list.filter((t) => t?.guid && t.guid !== cur.guid && (t.sourcePlatform ?? 'fnos') === st.source)
  if (!tracks.length) return
  const queue = [cur, ...tracks]
  const order = buildOrder(usePlayer.getState().mode, queue.length, 0)
  usePlayer.setState({ queue, index: 0, playOrder: order })
  advance(false)
}

function startSodaQueue(station: SodaStation) {
  return createSodaQueue(station, platformLibrary.sodaRadio, async () => {
    const { playlists } = await api.sodaHome()
    return playlists.map(p => playlistStation(p.guid)).filter((s): s is SodaStation => !!s)
  })
}

/** 自然顺序排列 [0..n-1] */
function identityOrder(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i)
}

/** 固定随机序列（Fisher-Yates），可选把某索引放到队首（切到随机模式时当前歌在最前） */
function shuffledOrder(n: number, first?: number): number[] {
  const arr = identityOrder(n)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  if (first != null && n > 1) {
    const pos = arr.indexOf(first)
    if (pos > 0) {
      arr.splice(pos, 1)
      arr.unshift(first)
    }
  }
  return arr
}

/** 按播放模式生成实际播放序列：随机=固定乱序（当前歌置顶），其余=自然顺序 */
function buildOrder(mode: PlayMode, n: number, cur: number): number[] {
  if (n <= 0) return []
  if (mode === 'shuffle') return shuffledOrder(n, cur >= 0 ? cur : undefined)
  return identityOrder(n)
}

/** 播放序列展示行：真实播放顺序 = playOrder，以当前播放为起点旋转（第一行即正在播放） */
export interface QueueRow {
  track: Track
  /** 该行在真实队列 queue 里的索引（jumpTo 用） */
  qIndex: number
  /** 是否正在播放 */
  current: boolean
}

export function orderedQueueRows(queue: Track[], playOrder: number[], index: number): QueueRow[] {
  if (!queue.length) return []
  let order = playOrder.filter((i) => i >= 0 && i < queue.length)
  // 序列缺项（历史遗留 / 只写了一部分）时补齐剩余索引，绝不整体退化成自然顺序
  const seen = new Set(order)
  for (let i = 0; i < queue.length; i++) if (!seen.has(i)) order.push(i)
  order = [...new Set(order)]
  const pos = order.indexOf(index)
  const seq = pos >= 0 ? [...order.slice(pos), ...order.slice(0, pos)] : order
  return seq.map((qIndex) => ({ track: queue[qIndex], qIndex, current: qIndex === index }))
}

interface PlayerState {
  ready: boolean
  authed: boolean
  authError: string
  baseUrl: string
  proxyPort: number
  user: User | null
  config: AppConfig

  route: Route
  history: Route[]

  /** 曲库来源：'fnos' = 飞牛 NAS 本地库，其余 = 该平台的在线曲库（设置里切换） */
  source: PlatformSource
  setSource: (s: PlatformSource, seed?: LibrarySeed) => void

  queue: Track[]
  sodaQueue?: ReturnType<typeof createSodaQueue>
  index: number
  /** 实际播放序列（queue 索引的排列）：随机模式为固定乱序，唱片墙左右/队列清单/next/prev 全部以它为准 */
  playOrder: number[]
  playing: boolean
  pendingPlay: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  mode: PlayMode
  lyrics: LrcLine[]
  previewLyrics: LrcLine[]
  /** 当前曲目的歌词时间偏移（秒，正=歌词延后） */
  lyricOffset: number
  /** 自动优先歌曲自带歌词，按需在线匹配。 */
  lyricSourceMode: LyricSourceMode
  lyricLoading: boolean
  showLyrics: boolean
  showQueue: boolean
  /** 沉浸层自己的队列浮层（点顶栏「队列」就地展开，不退回主界面） */
  immQueueOpen: boolean
  /** 播放页内的特效可原窗显示，也可以手动进入系统全屏。 */
  immersive: ImmersiveMode
  /** 全屏特效风格：18 格歌词样式（Folia 的 17 + 无尽磁贴） */
  immersiveStyle: ImmStyleKey
  /** 全屏场景（与样式正交）：flat 关 / cinema 影厅 */
  immersiveSpace: ImmSpaceKey
  /** 每档样式各自的微调（强度 / 字号 / 排版），切样式各自保留 */
  immersiveTuning: Record<ImmStyleKey, ImmTuning>
  /** Folia「字体」「字幕」两页的全局设置（17 档共用） */
  immersiveText: ImmText
  /** 背景类型（v2.10.79，Folia 图四 6 格） */
  immersiveBgMode: ImmBgMode
  /** 背景参数（隐现那一档的图层/取色/三个开关/三个滑杆） */
  immersiveBgTuning: ImmBgTuning
  /** 歌词样式的公共参数（图三底部那一行） */
  immersiveLyric: ImmLyricOpts
  /** 每档自己的子菜单参数（v2.10.83），键为 `样式.参数` */
  immersiveParams: Record<string, number | boolean | string>
  audioError: string | null
  ctx: CtxMenu | null
  /** 歌曲信息弹窗：独立于右键菜单挂载，菜单关掉后弹窗仍然显示 */
  infoTrack: Track | null
  /** NAS 曲库版本号：删歌成功后 +1，列表页据此重拉，避免还显示已删的曲目 */
  nasRev: number
  bumpNas: () => void

  init: () => Promise<void>
  login: (p: {
    baseUrl: string
    username: string
    password: string
    accessCode?: string
    keepLogin?: boolean
    rememberUser?: boolean
  }) => Promise<boolean>
  logout: () => Promise<void>
  /** 清空本机全部登录信息，回到「全新安装」的空白登录页 */
  forgetLogin: () => Promise<void>
  navigate: (route: Route) => void
  browseFromPlayer: (route: Route) => void
  back: () => void

  playQueue: (tracks: Track[], start?: number, station?: SodaStation) => void
  playCollection: (load: () => Promise<{ list: Track[] }>, action?: 'play' | 'random' | 'roam', station?: SodaStation) => Promise<void>
  /** 随机播放整批（歌曲页「随机播放」走这里）：切到随机模式，队列就是这一整批 */
  playShuffle: (tracks: Track[], start?: number, station?: SodaStation) => void
  /** 漫游播放：以这批歌打头，立即从曲库补足队列后再走，队列不会只剩一首 */
  playRoam: (tracks: Track[], start?: number, target?: number) => Promise<void>
  playNext: (tracks: Track[]) => void
  enqueue: (tracks: Track[]) => void
  ensureShufflePool: (target?: number) => Promise<void>
  toggle: () => void
  next: (auto?: boolean) => void
  prev: () => void
  jumpTo: (i: number) => void
  discardTracks: (matches: (track: Track, index: number) => boolean) => void
  /** 断点续播：恢复上次曲目与进度 */
  restoreLastSession: (allowNas?: boolean) => void
  /** 按队列索引拖动排序：只改播放序列，不动正在播放的歌 */
  moveInQueue: (fromQ: number, toQ: number) => void
  seek: (t: number) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  cycleMode: () => void
  setMode: (m: PlayMode) => void
  /** v2.11.0 均衡器：开关（落盘 + 立即挂到音频图上） */
  eqOn: boolean
  eqBands: number[]
  setEqOn: (on: boolean) => void
  /** 拖某一档（dB，-12..+12）；拖动中不落盘，松手再落 */
  setEqBand: (i: number, db: number) => void
  /** 整套预设（预设按钮 / 复位用） */
  setEqBands: (bands: number[]) => void
  /** v2.11.0 睡眠定时器：结束时刻（epoch ms），null = 未开启 */
  sleepEndsAt: number | null
  /** min 为分钟数，null/0 = 取消 */
  setSleepTimer: (min: number | null) => void
  /** v2.11.1 跨曲目交叉淡入淡出秒数（0=关） */
  crossfadeSec: number
  setCrossfadeSec: (sec: number) => void

  setLyricsVisible: (v: boolean) => void
  /** 当前曲目歌词时间偏移（秒）；正数=歌词整体延后 */
  setLyricOffset: (v: number) => void
  /** 丢掉当前曲目的歌词缓存重新取一次（在线多源）——「这首歌词不对/没有歌词」时用 */
  refetchLyric: () => Promise<void>
  /** 切换歌词来源策略（auto / local / online），立即对当前曲目生效并落盘 */
  setLyricSourceMode: (m: LyricSourceMode) => void
  setQueueVisible: (v: boolean) => void
  /** 开关沉浸层的队列浮层（Esc 要先收它，别一步退出沉浸） */
  setImmQueueOpen: (v: boolean) => void
  setImmersive: (mode: ImmersiveMode) => void
  cycleImmersiveStyle: () => void
  selectLyricsStyle: (style:
    | { lyricsView: 'effect'; immersiveStyle: ImmStyleKey }
    | { lyricsView: 'regular'; nowPlayingStyle: NowPlayingStyle }
  ) => void
  /** 切空间场景（关 / 影厅），落盘后重开软件仍在 */
  setImmersiveSpace: (k: ImmSpaceKey) => void
  /** 切背景类型（6 格） */
  setImmersiveBgMode: (k: ImmBgMode) => void
  /** 改背景参数（隐现那一档） */
  setImmersiveBgTuning: (patch: Partial<ImmBgTuning>) => void
  /** 嵌入档：加一条背景网页并自动选中 */
  addImmBgUrl: (url: string, note?: string) => void
  /** 嵌入档：改某一条的地址或备注 */
  updateImmBgUrl: (id: string, patch: { url?: string; note?: string }) => void
  /** 嵌入档：删一条（删的是选中项就落到第一项） */
  deleteImmBgUrl: (id: string) => void
  /** 嵌入档：选中某一条 */
  selectImmBgUrl: (id: string | null) => void
  /** 改歌词样式的公共参数 */
  setImmersiveLyric: (patch: Partial<ImmLyricOpts>) => void
  /** 改当前这一档的子菜单参数（键会带上样式前缀，换档不互相覆盖） */
  setImmersiveParam: (key: string, value: number | boolean | string) => void
  /** 把当前这一档的参数拨回默认 */
  resetImmersiveParams: () => void
  /** 只改当前这一档的参数；换到别的样式不会带走 */
  setImmersiveTuning: (patch: Partial<ImmTuning>) => void
  resetImmersiveTuning: () => void
  setImmersiveText: (patch: Partial<ImmText>) => void
  resetImmersiveText: () => void
  openCtx: (c: CtxMenu) => void
  closeCtx: () => void
  openInfo: (track: Track) => void
  closeInfo: () => void
  patchConfig: (patch: Partial<AppConfig>) => Promise<void>
}

// 页面和对应样式一次写入。主进程按顺序保存，不把旧请求的配置快照写回界面。
async function saveLyricsChoice(patch: Pick<AppConfig, 'lyricsView' | 'nowPlayingStyle' | 'immersiveStyle'>): Promise<void> {
  try {
    if ((await window.fn.patchConfig(patch)).ok) return
  } catch { /* 与主进程通信失败 */ }
  usePlayer.setState({ audioError: '歌词样式未能保存，请检查磁盘空间或文件权限' })
}

const fallbackConfig: AppConfig = {
  baseUrl: '',
  username: '',
  keepLogin: false,
  rememberUser: false,
  deviceId: '',
  theme: 'system',
  volume: 0.8,
  minimizeToTray: true,
  playMode: 'order'
}

export const usePlayer = create<PlayerState>((set, get) => ({
  ready: false,
  authed: false,
  authError: '',
  baseUrl: '',
  proxyPort: 0,
  user: null,
  config: fallbackConfig,

  route: { name: 'home' },
  history: [],

  /** 曲库来源：'fnos' = 飞牛 NAS 本地库，其余 = 对应平台的在线曲库 */
  source: loadSource(),

  queue: [],
  index: -1,
  playOrder: [],
  playing: false,
  pendingPlay: false,
  currentTime: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  mode: 'order',
  lyrics: [],
  previewLyrics: [],
  lyricOffset: 0,
  lyricSourceMode: 'auto',
  lyricLoading: false,
  /* v2.11.0：均衡器默认关，10 段全平；睡眠定时器默认未开 */
  eqOn: false,
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  crossfadeSec: 3,
  sleepEndsAt: null,
  showLyrics: false,
  showQueue: false,
  immQueueOpen: false,
  immersive: false,
  immersiveStyle: 'cadenza',
  immersiveSpace: 'flat',
  immersiveTuning: normalizeTuning(undefined),
  immersiveText: normalizeText(undefined),
  immersiveBgMode: 'latent',
  immersiveBgTuning: { ...IMM_BG_TUNING_DEFAULT },
  immersiveLyric: { ...IMM_LYRIC_DEFAULT },
  immersiveParams: {},
  audioError: null,
  ctx: null,
  infoTrack: null,
  nasRev: 0,
  bumpNas: () => {
    resetLibraryCache()
    set((s) => ({ nasRev: s.nasRev + 1 }))
  },

  async init() {
    const info = await window.fn.info()
    const resp = await window.fn.authAuto()
    const cfg = (resp.ok ? resp.data.config : fallbackConfig) as AppConfig
    const result = resp.ok ? resp.data.result : null

    const volume = typeof cfg.volume === 'number' && Number.isFinite(cfg.volume)
      ? Math.max(0, Math.min(1, cfg.volume)) : 0.8
    audio.volume = volume
    const bootEqOn = cfg.eqOn === true
    const bootEqBands = normalizeEqBands(cfg.eqBands)
    set({
      ready: true,
      proxyPort: info.proxyPort ?? 0,
      config: cfg,
      baseUrl: cfg.baseUrl ?? '',
      volume,
      eqOn: bootEqOn,
      eqBands: bootEqBands,
      crossfadeSec:
        typeof cfg.crossfadeSec === 'number' && cfg.crossfadeSec >= 0
          ? Math.min(10, cfg.crossfadeSec)
          : 3,
      mode: cfg.playMode === 'repeat-all' || cfg.playMode === 'repeat-one' || cfg.playMode === 'shuffle'
        ? cfg.playMode : 'order',
      immersiveStyle: normalizeStyle(cfg.immersiveStyle),
      immersiveSpace: normalizeSpace(cfg.immersiveSpace),
      immersiveTuning: normalizeTuning(cfg.immersiveTuning),
      immersiveText: normalizeText(cfg.immersiveText),
      immersiveBgMode: normalizeBg(cfg.immersiveBgMode),
      immersiveBgTuning: normalizeBgTuning(cfg.immersiveBgTuning),
      immersiveLyric: normalizeLyric(cfg.immersiveLyric),
      immersiveParams: normalizeParams(cfg.immersiveParams),
      lyricSourceMode: normalizeLyricSource(cfg.lyricSource)
    })
    /* v2.11.0：均衡器设置推到音频图（图还没建就先存在总线里，建好自动补放） */
    pushEq(bootEqOn, bootEqBands)
    /* 均衡器开着就必须保证音频图存在：频谱/沉浸层不一定会被打开，
       光靠 pushEq 只是「记住值」，没人建 Graph 时 EQ 等于没开 */
    if (bootEqOn) void mountEqGraph()

    if (result) {
      let user: User | null = result.user ?? null
      if (!user) {
        try {
          user = await api.me()
        } catch {
          user = null
        }
      }
      set({ authed: true, user, baseUrl: result.baseUrl })
    }

    bindMediaSession()
  },

  async login({ baseUrl, username, password, accessCode, keepLogin, rememberUser }) {
    set({ authError: '' })
    const resp = await window.fn.login({
      baseUrl,
      username,
      password,
      accessCode,
      keepLogin: keepLogin !== false,
      rememberUser: rememberUser !== false
    })
    if (!resp.ok) {
      set({ authError: resp.msg })
      return false
    }
    let user = (resp.data.user as User | undefined) ?? null
    if (!user) {
      try {
        user = await api.me()
      } catch {
        user = null
      }
    }
    const info = await window.fn.info()
    set({
      authed: true,
      user,
      baseUrl: resp.data.baseUrl,
      config: resp.data.config as AppConfig,
      proxyPort: info.proxyPort ?? get().proxyPort,
      nasRev: get().nasRev + 1,
      ...(get().route.name === 'settings' || get().source !== 'fnos'
        ? {} : { route: { name: 'home' as const }, history: [] })
    })
    return true
  },

  async logout() {
    const resp = await window.fn.logout()
    if (!resp.ok) throw new Error('退出失败')
    disconnectNas(resp.data?.config ?? get().config)
  },

  async forgetLogin() {
    const resp = await window.fn.forget()
    if (!resp.ok) throw new Error('无法清除登录信息')
    disconnectNas(resp.data.config)
  },

  navigate(route) {
    set((s) => ({ route, history: [...s.history, s.route].slice(-40) }))
  },

  // 退出播放浮层与页面跳转在同一帧提交，不短暂回到歌词页，也不触发切歌。
  browseFromPlayer(route) {
    set(s => ({
      route, history: JSON.stringify(s.route) === JSON.stringify(route) ? s.history : [...s.history, s.route].slice(-40),
      immersive: false, showLyrics: false, immQueueOpen: false, showQueue: false, ctx: null, infoTrack: null
    }))
  },

  back() {
    set((s) => {
      if (!s.history.length) return s
      const prev = s.history[s.history.length - 1]
      return { route: prev, history: s.history.slice(0, -1) }
    })
  },

  async playCollection(load, action = 'play', station) {
    // 连续点专辑、歌单或换源时，只让最后一次仍然有效的操作替换队列。
    const revision = ++queueRevision
    loadingCollection = revision
    const playback = transportRevision
    const valid = (): boolean => revision === queueRevision && playback === transportRevision
    try {
      const { list } = await load()
      if (!valid()) return
      if (!list.length) {
        set({ audioError: '没有可播放的歌曲' })
        return
      }
      if (action === 'roam') await get().playRoam(list)
      else if (station && action === 'random') get().playShuffle(list, undefined, station)
      else get().playQueue(list, action === 'random' ? Math.floor(Math.random() * list.length) : 0, station)
    } catch {
      if (valid()) set({ audioError: '未能加载歌曲，请检查音源连接后重试' })
    } finally {
      if (loadingCollection === revision) loadingCollection = 0
    }
  },

  playQueue(tracks, start = 0, station) {
    if (!tracks.length) return
    const safeStart = Number.isInteger(start) ? Math.min(Math.max(start, 0), tracks.length - 1) : 0
    const state = get()
    const { mode } = state
    const sameQueue = state.index === safeStart && state.queue.length === tracks.length &&
      state.sodaQueue?.station === (state.source === 'qishui' ? station : undefined) &&
      tracks.every((track, i) => {
        const current = state.queue[i]
        return current.guid === track.guid && current.localPath === track.localPath &&
          current.sourcePlatform === track.sourcePlatform && current.platformId === track.platformId
      })
    if (sameQueue && resumeCurrentTrack(tracks[safeStart])) {
      ++selectionRevision
      if (loadingCollection === queueRevision) ++queueRevision
      set({ showQueue: false })
      return
    }
    consecutiveErrors = 0
    ++queueRevision
    const order = buildOrder(mode, tracks.length, safeStart)
    const sodaQueue = station && get().source === 'qishui' ? startSodaQueue(station) : undefined
    set({ queue: tracks, index: safeStart, playOrder: order, showQueue: false, sodaQueue })
    loadTrack(tracks[safeStart], true)
    // 随机模式下队列太短会「随机到没歌可播」，后台补到 100 首（不阻塞当前播放）
    if (sodaQueue || (mode === 'shuffle' && tracks.length < 100)) void get().ensureShufflePool(100)
  },

  /** 随机播放整批：切随机模式，队列直接是这一整批（歌曲页就是整个曲库），起点随机 */
  playShuffle(tracks, start, station) {
    if (!tracks.length) return
    consecutiveErrors = 0
    let at = start ?? Math.floor(Math.random() * tracks.length)
    if (station && start == null && tracks.length > 1 && get().queue[get().index]?.guid === tracks[at].guid) {
      at = (at + 1 + Math.floor(Math.random() * (tracks.length - 1))) % tracks.length
    }
    ++queueRevision
    const safeStart = Number.isInteger(at) ? Math.min(Math.max(at, 0), tracks.length - 1) : 0
    const sodaQueue = station && get().source === 'qishui' ? startSodaQueue(station) : undefined
    void window.fn.patchConfig({ playMode: 'shuffle' })
    set({
      mode: 'shuffle', sodaQueue,
      queue: tracks,
      index: safeStart,
      playOrder: buildOrder('shuffle', tracks.length, safeStart),
      showQueue: false
    })
    loadTrack(tracks[safeStart], true)
    if (sodaQueue) void get().ensureShufflePool()
  },

  /** 漫游播放（拼贴墙点封面走这里）：先播这一批，再立刻补池，避免「队列里只有一首」 */
  async playRoam(tracks, start = 0, target = 100) {
    if (!tracks.length) return
    get().playQueue(tracks, start)
    await get().ensureShufflePool(target)
  },

  /** 下一首播放：插到当前曲目之后，同时插进播放序列（随机模式下也会紧跟当前歌） */
  playNext(tracks) {
    const { queue, index, playOrder, mode } = get()
    if (!tracks.length) return
    if (!queue.length || index < 0) {
      get().playQueue(tracks, 0)
      return
    }
    cancelCrossfade()
    const count = tracks.length
    const q = [...queue]
    q.splice(index + 1, 0, ...tracks)
    // 播放序列重映射（queue 插队导致索引后移），并把新歌插到当前歌之后
    const base = playOrder.length === queue.length ? playOrder : buildOrder(mode, queue.length, index)
    const pos = base.indexOf(index)
    const remapped = base.map((e) => (e > index ? e + count : e))
    const newIdx = Array.from({ length: count }, (_, k) => index + 1 + k)
    if (pos >= 0) remapped.splice(pos + 1, 0, ...newIdx)
    else remapped.push(...newIdx)
    set({ queue: q, playOrder: remapped })
  },

  /** 加入播放列表：追加到队尾；随机模式下插到序列里的随机位置，不会永远排在最后才播 */
  enqueue(tracks) {
    const { queue, index, playOrder } = get()
    if (!tracks.length) return
    if (!queue.length || index < 0) {
      get().playQueue(tracks, 0)
      return
    }
    cancelCrossfade()
    const start = queue.length
    const newIdx = Array.from({ length: tracks.length }, (_, k) => start + k)
    const base =
      playOrder.length === queue.length ? [...playOrder] : identityOrder(queue.length)
    const mode = get().mode
    if (mode === 'shuffle') {
      const pos = base.indexOf(index)
      for (const e of newIdx) {
        const tail = Math.max(1, base.length - Math.max(pos, 0))
        const at = pos >= 0 ? pos + 1 + Math.floor(Math.random() * tail) : base.length
        base.splice(at, 0, e)
      }
    } else {
      base.push(...newIdx)
    }
    set({ queue: [...queue, ...tracks], playOrder: base })
  },

  toggle() {
    const { queue, index, playing, pendingPlay, currentTime } = get()
    if (!queue.length || index < 0) return
    const panel = useApplePanel.getState()
    if (panel.request && panel.request === audioRequest && appleInternal()) {
      if (pendingPlay) { stopApplePanel(); return }
      if (panel.started) {
        const pause = playing && applePauseRequest !== audioRequest
        applePauseRequest = pause ? audioRequest : -1
        window.fn.platforms.appleCommand(pause ? 'pause' : 'resume')
        return
      }
    }
    if (delegatesApple(queue[index]) && !playing && !pendingPlay) {
      loadTrack(queue[index], true)
      return
    }
    if (resolvingRequest === audioRequest) {
      set({ pendingPlay: !pendingPlay })
      return
    }
    if (!audio.src || assignedRequest !== audioRequest || audio.error) {
      loadTrack(queue[index], true, currentTime)
      return
    }
    if (pausing) {
      ++transportRevision
      playIntent = audioRequest
      pausing = false
      fadeVolumeTo(1, 90)
    } else if (playing || pendingPlay || !audio.paused) pausePlayback(110)
    else playAssigned()
  },

  /** 补池：队列不足 target 首时，从全曲库随机补歌（点了单曲专辑、随机模式兜底都走这里） */
  async ensureShufflePool(target = 100): Promise<void> {
    const { queue, index, mode, source } = get()
    const origin = queue[index]
    if (source === 'qishui') {
      // Only recommendations and stations continue. Keep a specific playlist or favorites finite.
      const session = get().sodaQueue
      if (!session || (mode !== 'shuffle' && mode !== 'order')) return
      const revision = queueRevision
      const library = sourceRevision()
      return session.ensure(() => {
        const s = get()
        return s.sodaQueue === session && revision === queueRevision && sourceRevision() === library &&
          s.source === source && s.mode === mode && s.queue[s.index]?.sourcePlatform === 'qishui' ? s : undefined
      }, change => set(change), mode === 'shuffle')
    }
    if (!origin || origin.localPath || (origin.sourcePlatform ?? 'fnos') !== source || queue.length >= target) return
    const revision = queueRevision
    const current = (): boolean => revision === queueRevision && get().source === source && get().mode === mode
    try {
      const probe = await api.tracks(1, 1)
      if (!current()) return
      const total = probe.total ?? 0
      if (total <= queue.length) return
      const pages = Math.max(1, Math.ceil(total / 200))
      const exist = new Set(queue.map((t) => t.guid))
      const added: Track[] = []
      // 最多抓 6 页凑够目标数量（100 首约两页），跨页重复按 guid 去重
      for (let attempt = 0; attempt < 6 && queue.length + added.length < target; attempt++) {
        const page = await api.tracks(Math.floor(Math.random() * pages) + 1, 200).catch(() => ({
          list: [] as Track[],
          total: 0
        }))
        if (!current()) return
        for (const t of page.list) {
          if (!t?.guid || (t.sourcePlatform ?? 'fnos') !== source) continue
          if (exist.has(t.guid)) continue
          exist.add(t.guid)
          added.push(t)
          if (queue.length + added.length >= target) break
        }
      }
      if (!added.length) return
      // 补池发生在异步请求之后，必须基于最新状态合并，避免覆盖期间用户又切过的歌
      const now = get()
      const base = now.queue
      // 并发补池可能撞到同一首：按最新队列再按 guid 去重一次，防止队列出现重复条目
      const existNow = new Set(base.map((t) => t.guid))
      const fresh = added.filter((t) => !existNow.has(t.guid)).slice(0, Math.max(0, target - base.length))
      if (!fresh.length) return
      const merged = [...base, ...fresh]
      const start = base.length
      const newIdx = fresh.map((_, k) => start + k)
      const curOrder =
        now.playOrder.length === base.length
          ? [...now.playOrder]
          : buildOrder(now.mode, base.length, now.index)
      if (now.mode === 'shuffle') {
        // 既有播放顺序原样保留，新歌随机插到「当前歌之后」的位置，不重洗整条队列
        const pos = curOrder.indexOf(now.index)
        for (const e of newIdx) {
          const tail = Math.max(1, curOrder.length - Math.max(pos, 0))
          const at = pos >= 0 ? pos + 1 + Math.floor(Math.random() * tail) : curOrder.length
          curOrder.splice(at, 0, e)
        }
      } else {
        curOrder.push(...newIdx)
      }
      if (curOrder[curOrder.indexOf(now.index) + 1] !== now.playOrder[now.playOrder.indexOf(now.index) + 1]) {
        cancelCrossfade()
      }
      set({ queue: merged, playOrder: curOrder })
    } catch {
      /* 拉取失败就维持原队列 */
    }
  },

  next(auto = false) {
    const { queue, mode } = get()
    if (!queue.length) return

    if (auto && !audio.error && (mode === 'repeat-one' || (mode === 'repeat-all' && queue.length === 1))) {
      get().seek(0)
      playAssigned()
      return
    }

    // 先切歌再补池：补池要走网络，不能挡在切歌前面（否则按下一首要顿一下）
    advance(auto)
    if (mode === 'shuffle') void get().ensureShufflePool(100)
  },

  prev() {
    const state = get()
    const { queue, index, mode } = state
    if (!queue.length || index < 0) return
    if (state.currentTime > 3) {
      get().seek(0)
      return
    }
    // 序列不完整、或重建后仍找不到当前曲（重开软件恢复会话）时，按队列下标兜底
    let playOrder = state.playOrder
    if (playOrder.length !== queue.length || playOrder.indexOf(index) < 0) {
      playOrder = buildOrder(mode, queue.length, index)
      set({ playOrder })
    }
    let pos = playOrder.indexOf(index)
    if (pos < 0) pos = index
    let targetPos = pos - 1
    if (targetPos < 0) targetPos = playOrder.length - 1
    const target = playOrder[targetPos] ?? index
    set({ index: target })
    loadTrack(queue[target], true)
  },

  /** 断点续播：把上次听到的曲目与进度拉回来（不自动出声，按播放才继续） */
  restoreLastSession(allowNas = true) {
    const st = get()
    if (st.config?.rememberPlayback === false) return
    if (st.queue.length || st.playing || (loadingCollection && loadingCollection === queueRevision)) return
    let raw: string | null = null
    try {
      raw = localStorage.getItem('anc:last-session')
    } catch {
      return
    }
    if (!raw) return
    let saved: {
      track?: Track
      time?: number
      queue?: Track[]
      index?: number
      playOrder?: number[]
      sodaStation?: SodaStation
      mode?: PlayMode
    } | null = null
    try {
      saved = JSON.parse(raw) as {
        track?: Track
        time?: number
        queue?: Track[]
        index?: number
        playOrder?: number[]
        mode?: PlayMode
      }
    } catch {
      return
    }
    const track = saved?.track
    if (!track || !track.guid || typeof track.guid !== 'string') return
    const permitted = (t: Track): boolean => {
      if (!t?.guid || typeof t.guid !== 'string') return false
      const ref = parseGuid(t.guid)
      if (ref || t.sourcePlatform || t.guid.startsWith('pl:')) return !!ref && ref.kind === 't' &&
        canSwitchSource(ref.platform) && ref.platform === st.source && st.source !== 'spotify' && st.source !== 'fnos'
      return !!t.localPath || (allowNas && st.source === 'fnos')
    }
    if (!permitted(track)) return
    const pos = typeof saved.time === 'number' && Number.isFinite(saved.time) ? Math.max(0, saved.time) : 0
    const savedQueue = Array.isArray(saved.queue) ? saved.queue.filter(permitted) : []
    const found = savedQueue.findIndex(t => t.guid === track.guid)
    const queue = found >= 0 ? savedQueue : [track]
    const index = found < 0 ? 0 : saved.index != null && Number.isInteger(saved.index) && savedQueue[saved.index]?.guid === track.guid
      ? saved.index : found
    const mode = saved.mode && ['order','repeat-all','repeat-one','shuffle'].includes(saved.mode)
      ? saved.mode : st.mode
    const order = saved.playOrder
    const playOrder = mode === 'shuffle' && Array.isArray(order) && order.length === queue.length &&
      new Set(order).size === queue.length && order.every(i => Number.isInteger(i) && i >= 0 && i < queue.length)
      ? order : buildOrder(mode, queue.length, index)
    ++queueRevision
    const sodaQueue = st.source === 'qishui' && isSodaStation(saved.sodaStation)
      ? startSodaQueue(saved.sodaStation) : undefined
    set({ queue, index, playOrder, mode, sodaQueue })
    // 进度由本次 loadedmetadata 一次性落位。此后用户拖动或切歌都优先于恢复点。
    loadTrack(queue[index], false, pos)
  },
  jumpTo(i) {
    const { queue, index } = get()
    if (!Number.isInteger(i) || i < 0 || i >= queue.length) return
    if (i === index && resumeCurrentTrack(queue[i])) {
      ++selectionRevision
      if (loadingCollection === queueRevision) ++queueRevision
      return
    }
    set({ index: i })
    loadTrack(queue[i], true)
  },

  discardTracks(matches) {
    const st = get()
    const { queue, index, playOrder, retained, hasNext } = filterPlaybackQueue(
      st.queue, st.index, st.playOrder, (t, i) => !matches(t, i)
    )
    if (queue.length === st.queue.length) return
    if (!queue.length) {
      stopPlaybackSession()
      set({ queue, playOrder, index, lyrics: [], showQueue: false, showLyrics: false })
      return
    }
    ++queueRevision
    cancelCrossfade()
    if (prefetchTimer) window.clearTimeout(prefetchTimer)
    warmSrc = ''
    warmAudio.removeAttribute('src')
    warmAudio.load()
    cancelPlaybackSave()
    try { localStorage.removeItem('anc:last-session') } catch { /* 无持久化存储 */ }
    set({ queue, index, playOrder })
    if (retained) savePlayback(true)
    else {
      // 删除当前曲时按原播放序列衔接。暂停不自启，顺序播放至末尾不自动循环。
      consecutiveErrors = 0
      loadTrack(queue[index], (st.playing || st.pendingPlay) && (hasNext || st.mode !== 'order'), 0, false)
    }
  },

  moveInQueue(fromQ, toQ) {
    const { queue, playOrder, mode, index } = get()
    if (!queue.length || fromQ === toQ || fromQ === index) return
    if (fromQ < 0 || fromQ >= queue.length || toQ < 0 || toQ >= queue.length) return
    let order = playOrder.length === queue.length ? [...playOrder] : identityOrder(queue.length)
    const a = order.indexOf(fromQ)
    const b = order.indexOf(toQ)
    const current = order.indexOf(index)
    if (a < 0 || b < 0 || current < 0) return
    // 面板把当前曲固定在第一行。按面板上的行号移动，避免跨越底层序列首尾时错一行。
    const row = (pos: number): number => (pos - current + order.length) % order.length
    const destination = Math.max(1, row(b))
    if (row(a) === destination) return
    cancelCrossfade()
    const [moved] = order.splice(a, 1)
    let insert = order.indexOf(index) + destination
    if (insert > order.length) insert -= order.length
    order.splice(insert, 0, moved)
    // 随机模式下也允许手动调整：只重排播放序列，绝不重洗、绝不动当前曲目
    if (mode !== 'shuffle') {
      // 顺序类模式把真实队列一起排好，补池/重启后顺序不会跳回去
      const reordered = order.map((i) => queue[i])
      set({ queue: reordered, playOrder: identityOrder(reordered.length), index: order.indexOf(index) })
      return
    }
    set({ playOrder: order })
  },

  seek(t) {
    if (!Number.isFinite(t)) return
    if (useApplePanel.getState().request && useApplePanel.getState().request === audioRequest) {
      if (get().duration > 0) window.fn.platforms.appleCommand({seek:Math.max(0,Math.min(t,get().duration))})
      return
    }
    seekGeneration++
    /* v2.11.1：手动拖进度条就放弃这次叠化 —— 不然入声还在放，接力定时器会把歌提前切走 */
    if (xActive || xHandoffGuard || xPending) cancelCrossfade()
    const end = assignedRequest === audioRequest && Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration : get().duration
    const target = Math.max(0, end > 0 ? Math.min(t, end) : t)
    // 还没拿到元数据时直接写 currentTime 会被浏览器忽略（进度条随后跳回 0），先挂起
    if (assignedRequest !== audioRequest || audio.readyState < 1) {
      pendingSeek = target
      set({ currentTime: target })
      return
    }
    // 元数据已可用、loadedmetadata 事件还在排队时，手动定位优先于旧断点。
    pendingSeek = null
    audio.currentTime = target
    set({ currentTime: audio.currentTime })
    schedulePlaybackSave()
  },

  setVolume(v) {
    if (!Number.isFinite(v)) return
    const vol = Math.min(1, Math.max(0, v))
    if (vol === 0 && get().volume > 0) lastAudibleVolume = get().volume
    // 用户手调音量时立刻终止淡变，否则斜坡会覆盖掉这次设定
    if (!xActive && !pausing) cancelFade()
    audio.volume = vol
    audio.muted = false
    if (xAudio) {
      xAudio.muted = false
      xAudio.volume = Math.min(vol, xAudio.volume)
    }
    /* v2.10.192：过渡增益若正好被「暂停淡出」压到 0，手调音量后必须立刻抬回 1，
       否则会出现「音量条拉到 80% 却完全没声音」的假故障 */
    if (!audio.paused && !xActive && !pausing) setFadeGain(1)
    if (useApplePanel.getState().request) window.fn.platforms.appleCommand({volume:vol})
    set({ volume: vol, muted: false })
    if (volumeTimer) window.clearTimeout(volumeTimer)
    volumeTimer = window.setTimeout(() => {
      volumeTimer = 0
      void window.fn.patchConfig({ volume: vol })
    }, 400)
  },

  toggleMute() {
    if (get().volume === 0) {
      get().setVolume(lastAudibleVolume)
      return
    }
    const next = !get().muted
    audio.muted = next
    if (xAudio) xAudio.muted = next
    if (useApplePanel.getState().request) window.fn.platforms.appleCommand({volume:next ? 0 : get().volume})
    set({ muted: next })
  },

  cycleMode() {
    get().setMode(modes[get().mode].next)
  },

  setMode(m) {
    cancelCrossfade()
    const { queue, index } = get()
    // 切换模式即重建播放序列：随机=重新洗牌（当前歌置顶），其余=自然顺序
    const order = buildOrder(m, queue.length, index)
    set({ mode: m, playOrder: order })
    void window.fn.patchConfig({ playMode: m })
    // 切到随机就是「整库随机」：队列不够 100 首时后台补池，别只随机当前这几首
    if (m === 'shuffle' && queue.length > 0 && queue.length < 100) void get().ensureShufflePool(100)
  },

  /* ---------------- v2.11.0 均衡器 ---------------- */
  setEqOn(on) {
    const bands = get().eqBands
    set({ eqOn: on, config: { ...get().config, eqOn: on } })
    pushEq(on, bands)
    if (on) void mountEqGraph()
    void window.fn.patchConfig({ eqOn: on })
  },

  setEqBand(i, db) {
    if (i < 0 || i > 9) return
    const bands = get().eqBands.slice()
    bands[i] = Math.max(-12, Math.min(12, Number.isFinite(db) ? db : 0))
    set({ eqBands: bands })
    /* 拖动中每一帧都改增益：音频图即时跟手，落盘节流 400ms */
    pushEq(get().eqOn, bands)
    if (eqPersistTimer) window.clearTimeout(eqPersistTimer)
    eqPersistTimer = window.setTimeout(() => {
      eqPersistTimer = 0
      void window.fn.patchConfig({ eqBands: get().eqBands })
    }, 400)
  },

  setEqBands(bands) {
    if (eqPersistTimer) window.clearTimeout(eqPersistTimer)
    eqPersistTimer = 0
    const norm = normalizeEqBands(bands)
    set({ eqBands: norm })
    pushEq(get().eqOn, norm)
    void window.fn.patchConfig({ eqBands: norm })
  },

  /* ---------------- v2.11.0 睡眠定时器 ---------------- */
  setSleepTimer(min) {
    if (sleepTicker) {
      window.clearInterval(sleepTicker)
      sleepTicker = 0
    }
    if (min == null || !Number.isFinite(min) || min <= 0) {
      set({ sleepEndsAt: null })
      return
    }
    const endsAt = Date.now() + min * 60_000
    set({ sleepEndsAt: endsAt })
    sleepTicker = window.setInterval(() => {
      const st = usePlayer.getState()
      if (!st.sleepEndsAt) {
        if (sleepTicker) window.clearInterval(sleepTicker)
        sleepTicker = 0
        return
      }
      if (Date.now() < st.sleepEndsAt) return
      if (sleepTicker) window.clearInterval(sleepTicker)
      sleepTicker = 0
      usePlayer.setState({ sleepEndsAt: null })
      pausePlayback(1600)
    }, 1000)
  },

  setCrossfadeSec(sec) {
    const v = Math.max(0, Math.min(10, Math.round((Number.isFinite(sec) ? sec : 0) * 10) / 10))
    set({ crossfadeSec: v, config: { ...get().config, crossfadeSec: v } })
    if (!v) cancelCrossfade()
    void window.fn.patchConfig({ crossfadeSec: v })
  },

  // 只有确认切换才进入这里。先取消旧取流、淡入淡出、补池、歌词和延迟续播。
  setSource(s, seed) {
    if (!canSwitchSource(s) || get().source === s || (seed && seed.source !== s)) return
    // 即使从其他音源的账号设置进入，切源时也要停止内置播放器。
    stopApplePanel()
    if (get().source === 'spotify') void window.fn.platforms.spotify?.('close').catch(() => {})
    stopPlaybackSession()
    applySource(s)
    if (seed) primeLibrary(seed)
    set(state => ({
      source: s, history: [], nasRev: state.nasRev + 1,
      route: seed || state.route.name !== 'settings' ? { name: 'home' as const } : state.route,
      queue: [], index: -1, playOrder: [], lyrics: [], showLyrics: false, showQueue: false,
      infoTrack: null, ctx: null
    }))
  },

  setLyricsVisible(v) {
    if (v && get().config.lyricsView === 'effect') {
      get().setImmersive('window')
      return
    }
    set({ showLyrics: v })
  },

  /**
   * 歌词偏移：按曲目记，范围 ±3s（步进 0.05）。
   * 只平移内存里的行时间，原始数据还在 lyricCache，所以来回拖动不会累积误差。
   */
  setLyricOffset(v) {
    const { queue, index } = get()
    const cur = queue[index]
    const off = Math.round(Math.max(-3, Math.min(3, v || 0)) * 100) / 100
    if (!cur) {
      set({ lyricOffset: off })
      return
    }
    if (off === 0) delete lyricOffsets[cur.guid]
    else lyricOffsets[cur.guid] = off
    try {
      localStorage.setItem(LYRIC_OFFSET_KEY, JSON.stringify(lyricOffsets))
    } catch {
      /* 存不下也不影响本次生效 */
    }
    const raw = originalLyrics?.guid === cur.guid ? originalLyrics : undefined
    set({ lyricOffset: off, lyrics: raw ? visibleLyrics(raw, off) : get().lyrics })
  },

  /**
   * 手动重抓歌词（v2.10.193）
   * 清掉这首的缓存再走一遍 loadLyrics：本地库那份不对、或想换在线源时点一下。
   * 失败落到空歌词（与正常加载失败一致），不会把上一首的词留着。
   */
  async refetchLyric() {
    const cur = get().queue[get().index]
    if (!cur) return
    lyricCache.delete(cur.guid)
    lyricSourceCache.delete(cur.guid)
    /* 强制跳过磁盘缓存重查：用户点这个按钮就是「这份词不对，重新去找」 */
    await loadLyrics(cur.guid, cur, get().lyricSourceMode !== 'local')
  },

  /**
   * 切换歌词来源策略（v2.10.193）
   * 换策略等于换一份词，所以顺手把当前这首的缓存清掉重取一次，
   * 不用等下一首才生效。
   */
  setLyricSourceMode(m) {
    const mode = normalizeLyricSource(m)
    set({ lyricSourceMode: mode, config: { ...get().config, lyricSource: mode } })
    void window.fn.patchConfig({ lyricSource: mode })
    const cur = get().queue[get().index]
    if (!cur) return
    lyricCache.delete(cur.guid)
    lyricSourceCache.delete(cur.guid)
    usePlayer.setState({ lyrics: [], previewLyrics: [] })
    void loadLyrics(cur.guid, cur)
  },

  setQueueVisible(v) {
    set({ showQueue: v })
  },

  setImmQueueOpen(v) {
    set({ immQueueOpen: v })
  },

  setImmersive(mode) {
    const { config, immersive } = get()
    const showLyrics = !mode && (immersive === 'editor' || immersive === 'window' || immersive === 'expanded')
    // 打开面板不改偏好。主动从特效返回普通歌词时才切回普通页，Esc 收起时保留选择。
    const view = showLyrics ? 'regular' : mode && mode !== 'editor' ? 'effect' : config.lyricsView
    const changed = view !== config.lyricsView
    set({
      immersive: mode, immQueueOpen: false, showQueue: false, showLyrics,
      config: changed ? { ...config, lyricsView: view } : config
    })
    if (changed) void saveLyricsChoice({ lyricsView: view })
  },

  /** 循环切换全屏特效风格，并记住上次选择 */
  cycleImmersiveStyle() {
    const order = IMM_STYLE_KEYS
    const cur = get().immersiveStyle
    const next = order[(order.indexOf(cur) + 1) % order.length]
    get().selectLyricsStyle({ lyricsView: 'effect', immersiveStyle: next })
  },

  // 只在选中卡片时切换播放页，浏览标签不影响选择。editor 表示普通歌词上方的面板。
  selectLyricsStyle(style) {
    const { config, immersive, immersiveStyle } = get()
    const effect = style.lyricsView === 'effect'
    const changed = config.lyricsView !== style.lyricsView ||
      (effect ? style.immersiveStyle !== immersiveStyle : style.nowPlayingStyle !== config.nowPlayingStyle)
    // 点已高亮的卡片也能切换歌词类型。弹窗始终挂载，可以继续点其他卡片。
    let mode = immersive
    if (effect && immersive === 'editor') mode = 'window'
    if (!effect && immersive) mode = 'editor'
    set({
      immersive: mode,
      immersiveStyle: effect ? style.immersiveStyle : immersiveStyle,
      config: { ...config, ...style }
    })
    if (changed) void saveLyricsChoice(style)
  },

  /** 场景切换：影院 / 无空间，二维的另一半，落盘后重开软件仍在 */
  setImmersiveSpace(k: ImmSpaceKey) {
    if (get().immersiveSpace === k) return
    set({ immersiveSpace: k })
    void window.fn.patchConfig({ immersiveSpace: k })
  },

  /** 七种歌词背景，切换后保存到本机。 */
  setImmersiveBgMode(k: ImmBgMode) {
    if (get().immersiveBgMode === k) return
    set({ immersiveBgMode: k })
    void window.fn.patchConfig({ immersiveBgMode: k })
  },

  setImmersiveBgTuning(patch: Partial<ImmBgTuning>) {
    const cur = get().immersiveBgTuning
    const next: ImmBgTuning = {
      bgCommonDisableVignette:
        patch.bgCommonDisableVignette ?? cur.bgCommonDisableVignette,
      bgCommonDisableGeo: patch.bgCommonDisableGeo ?? cur.bgCommonDisableGeo,
      bgCommonCoverColor: patch.bgCommonCoverColor ?? cur.bgCommonCoverColor,
      bgCommonCoverOpacity: clampNumBg(
        patch.bgCommonCoverOpacity ?? cur.bgCommonCoverOpacity,
        0,
        1
      ),
      displayMode: patch.displayMode ?? cur.displayMode,
      colorSource: patch.colorSource ?? cur.colorSource,
      overlayEnabled: patch.overlayEnabled ?? cur.overlayEnabled,
      latentDynamicOnly: patch.latentDynamicOnly ?? cur.latentDynamicOnly,
      beatBoost: patch.beatBoost ?? cur.beatBoost,
      latentMeshSpeed: clampNumBg(patch.latentMeshSpeed ?? cur.latentMeshSpeed, 0, 2),
      latentMeshAudioSpeed: clampNumBg(patch.latentMeshAudioSpeed ?? cur.latentMeshAudioSpeed, 0, 2),
      meshDistortion: clampNumBg(patch.meshDistortion ?? cur.meshDistortion, 0, 2),
      meshSwirl: clampNumBg(patch.meshSwirl ?? cur.meshSwirl, 0, 1),
      latentOverlayOpacity: clampNumBg(patch.latentOverlayOpacity ?? cur.latentOverlayOpacity, 0, 1),
      latentDitherSpeed: clampNumBg(patch.latentDitherSpeed ?? cur.latentDitherSpeed, 0, 2),
      latentDitherAudioSpeed: clampNumBg(patch.latentDitherAudioSpeed ?? cur.latentDitherAudioSpeed, 0, 2),
      latentDitherSize: clampNumBg(patch.latentDitherSize ?? cur.latentDitherSize, 0.5, 8),
      latentDitherOpacity: clampNumBg(patch.latentDitherOpacity ?? cur.latentDitherOpacity, 0, 1),
      immBgUrls: Array.isArray(patch.immBgUrls) ? normalizeBgUrls(patch.immBgUrls) : cur.immBgUrls,
      immBgUrlSel: patch.immBgUrlSel === undefined ? cur.immBgUrlSel : patch.immBgUrlSel,
      monetSource: patch.monetSource ?? cur.monetSource,
      monetLayout: patch.monetLayout ?? cur.monetLayout,
      monetBlurPx: clampNumBg(patch.monetBlurPx ?? cur.monetBlurPx, 0, 60),
      monetOverlayOpacity: clampNumBg(patch.monetOverlayOpacity ?? cur.monetOverlayOpacity, 0, 1),
      monetGrayscale: clampNumBg(patch.monetGrayscale ?? cur.monetGrayscale, 0, 1),
      monetSaturation: clampNumBg(patch.monetSaturation ?? cur.monetSaturation, 0, 2),
      monetWash: clampNumBg(patch.monetWash ?? cur.monetWash, 0, 1),
      monetHalfPaneOffsetX: clampNumBg(patch.monetHalfPaneOffsetX ?? cur.monetHalfPaneOffsetX, -40, 40),
      monetWashColorMode: patch.monetWashColorMode ?? cur.monetWashColorMode,
      monetWashCustomColor:
        typeof patch.monetWashCustomColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.monetWashCustomColor.trim())
          ? patch.monetWashCustomColor.trim().toLowerCase()
          : cur.monetWashCustomColor,
      monetDriftEnabled: patch.monetDriftEnabled ?? cur.monetDriftEnabled,
      monetDriftStrength: clampNumBg(patch.monetDriftStrength ?? cur.monetDriftStrength, 0, 1),
      monetStreaks: patch.monetStreaks ?? cur.monetStreaks,
      nomandSource: patch.nomandSource ?? cur.nomandSource,
      nomandFit: patch.nomandFit ?? cur.nomandFit,
      nomandAsciiScale: Math.round(2 * clampNumBg(patch.nomandAsciiScale ?? cur.nomandAsciiScale, 1, 4)) / 2,
      nomandAsciiMotion: clampNumBg(patch.nomandAsciiMotion ?? cur.nomandAsciiMotion, 0, 1.5),
      nomandAsciiOriginalColors: patch.nomandAsciiOriginalColors ?? cur.nomandAsciiOriginalColors,
      nomandAsciiInverted: patch.nomandAsciiInverted ?? cur.nomandAsciiInverted,
      nomandEffect: patch.nomandEffect ?? cur.nomandEffect,
      nomandDitherType: patch.nomandDitherType ?? cur.nomandDitherType,
      nomandSize: clampNumBg(patch.nomandSize ?? cur.nomandSize, 0.5, 20),
      nomandColorSteps: Math.round(clampNumBg(patch.nomandColorSteps ?? cur.nomandColorSteps, 1, 7)),
      nomandOriginalColors: patch.nomandOriginalColors ?? cur.nomandOriginalColors,
      nomandInverted: patch.nomandInverted ?? cur.nomandInverted,
      nomandGlassSize: Math.max(0.1, patch.nomandGlassSize ?? cur.nomandGlassSize),
      nomandGlassDistortion: clampNumBg(patch.nomandGlassDistortion ?? cur.nomandGlassDistortion, 0, 1),
      nomandGlassBlur: clampNumBg(patch.nomandGlassBlur ?? cur.nomandGlassBlur, 0, 1),
      nomandPaperContrast: clampNumBg(patch.nomandPaperContrast ?? cur.nomandPaperContrast, 0, 1),
      nomandPaperRoughness: clampNumBg(patch.nomandPaperRoughness ?? cur.nomandPaperRoughness, 0, 1),
      nomandPaperFiber: clampNumBg(patch.nomandPaperFiber ?? cur.nomandPaperFiber, 0, 1),
      nomandDotSize: Math.max(0.1, patch.nomandDotSize ?? cur.nomandDotSize),
      nomandDotRadius: clampNumBg(patch.nomandDotRadius ?? cur.nomandDotRadius, 0.1, 2),
      nomandDotContrast: clampNumBg(patch.nomandDotContrast ?? cur.nomandDotContrast, 0, 1),
      nomandDotOriginalColors: patch.nomandDotOriginalColors ?? cur.nomandDotOriginalColors,
      nomandDotInverted: patch.nomandDotInverted ?? cur.nomandDotInverted,
      nomandLensSpread: clampNumBg(patch.nomandLensSpread ?? cur.nomandLensSpread, 0, 1),
      nomandLensBulge: clampNumBg(patch.nomandLensBulge ?? cur.nomandLensBulge, -1, 1),
      nomandLensDispersion: clampNumBg(patch.nomandLensDispersion ?? cur.nomandLensDispersion, 0, 1),
      nomandOverlayEnabled: patch.nomandOverlayEnabled ?? cur.nomandOverlayEnabled,
      nomandOverlayOpacity: clampNumBg(patch.nomandOverlayOpacity ?? cur.nomandOverlayOpacity, 0, 1),
      soraBlank: patch.soraBlank ?? cur.soraBlank,
      wpLibrary: patch.wpLibrary ?? cur.wpLibrary,
      wpMode: patch.wpMode ?? cur.wpMode,
      wpSeed: Math.round(clampNumBg(patch.wpSeed ?? cur.wpSeed, 0, 99999999)),
      wpReshuffle: patch.wpReshuffle ?? cur.wpReshuffle,
      wpLiveOnly: patch.wpLiveOnly ?? cur.wpLiveOnly,
      wpSceneFps: Math.round(clampNumBg(patch.wpSceneFps ?? cur.wpSceneFps, 15, 60)),
      wpFit: patch.wpFit ?? cur.wpFit,
      wpMotion: clampNumBg(patch.wpMotion ?? cur.wpMotion, 0, 100),
      wpBlur: clampNumBg(patch.wpBlur ?? cur.wpBlur, 0, 40),
      wpDim: clampNumBg(patch.wpDim ?? cur.wpDim, 0, 0.85),
      wpSaturation: clampNumBg(patch.wpSaturation ?? cur.wpSaturation, 0, 2),
      wpReadability: clampNumBg(patch.wpReadability ?? cur.wpReadability, 0, 100),
      wpVignette: clampNumBg(patch.wpVignette ?? cur.wpVignette, 0, 1),
      wpRate: clampNumBg(patch.wpRate ?? cur.wpRate, 0.25, 2),
      wpSyncPause: patch.wpSyncPause ?? cur.wpSyncPause,
      wpShowInfo: patch.wpShowInfo ?? cur.wpShowInfo,
      wpPickId: patch.wpPickId === undefined ? cur.wpPickId : patch.wpPickId,
      wpCustomId: patch.wpCustomId === undefined ? cur.wpCustomId : patch.wpCustomId
    }
    set({ immersiveBgTuning: next })
    void window.fn.patchConfig({ immersiveBgTuning: next })
  },

  /* ---- 嵌入背景列表：四个动作与 Folia 的 handle*UrlBackgroundItem 一一对应 ---- */
  /** 加一条并立刻选它（Folia 添加完就是 handler + select 连着做） */
  addImmBgUrl(url: string, note?: string) {
    const u = backgroundUrl(url)
    if (!u) return
    const cur = get().immersiveBgTuning
    const item: ImmBgUrlItem = { id: makeBgUrlId(), url: u, note: note?.trim() || u }
    const next: ImmBgTuning = { ...cur, immBgUrls: [...cur.immBgUrls, item], immBgUrlSel: item.id }
    set({ immersiveBgTuning: next })
    void window.fn.patchConfig({ immersiveBgTuning: next })
  },

  updateImmBgUrl(id: string, patch: { url?: string; note?: string }) {
    const cur = get().immersiveBgTuning
    const list = cur.immBgUrls.map((it) => (it.id === id ? normalizeBgUrls([{ ...it, ...patch, id }])[0] ?? it : it))
    const next: ImmBgTuning = { ...cur, immBgUrls: list }
    set({ immersiveBgTuning: next })
    void window.fn.patchConfig({ immersiveBgTuning: next })
  },

  /** 删掉选中的那条时自动落到第一项，没有剩余就置空（Folia 同逻辑） */
  deleteImmBgUrl(id: string) {
    const cur = get().immersiveBgTuning
    const list = cur.immBgUrls.filter((it) => it.id !== id)
    const sel = cur.immBgUrlSel === id ? list[0]?.id ?? null : cur.immBgUrlSel
    const next: ImmBgTuning = { ...cur, immBgUrls: list, immBgUrlSel: sel }
    set({ immersiveBgTuning: next })
    void window.fn.patchConfig({ immersiveBgTuning: next })
  },

  selectImmBgUrl(id: string | null) {
    const cur = get().immersiveBgTuning
    if (id && !cur.immBgUrls.some(item => item.id === id)) return
    const next: ImmBgTuning = { ...cur, immBgUrlSel: id }
    set({ immersiveBgTuning: next })
    void window.fn.patchConfig({ immersiveBgTuning: next })
  },

  /** 歌词样式的公共参数（迷字旋转 / 排版模式 / 呼吸浮动 / 单词间距 / 防重叠） */
  setImmersiveLyric(patch: Partial<ImmLyricOpts>) {
    const cur = get().immersiveLyric
    const next: ImmLyricOpts = {
      enableWordRotation: patch.enableWordRotation ?? cur.enableWordRotation,
      useLegacyLayout: patch.useLegacyLayout ?? cur.useLegacyLayout,
      breathingFloatMultiplier: clampNumBg(
        patch.breathingFloatMultiplier ?? cur.breathingFloatMultiplier,
        0,
        2
      ),
      wordSpacing: clampNumBg(patch.wordSpacing ?? cur.wordSpacing, 0, 2),
      avoidOverlap: patch.avoidOverlap ?? cur.avoidOverlap
    }
    set({ immersiveLyric: next })
    void window.fn.patchConfig({ immersiveLyric: next })
  },

  /** 子菜单参数：键自动带当前样式前缀，换一档换一整套，互不覆盖 */
  setImmersiveParam(key: string, value: number | boolean | string) {
    const full = key.includes('.') ? key : `${get().immersiveStyle}.${key}`
    const next = { ...get().immersiveParams, [full]: value }
    set({ immersiveParams: next })
    void window.fn.patchConfig({ immersiveParams: next })
  },

  /** 把当前这一档的参数全部拨回默认（默认值在 styleParams 里定义） */
  resetImmersiveParams() {
    const style = get().immersiveStyle
    const next = { ...get().immersiveParams }
    for (const k of Object.keys(next)) if (k.startsWith(`${style}.`)) delete next[k]
    set({ immersiveParams: next })
    void window.fn.patchConfig({ immersiveParams: next })
  },

  /** 参数抽屉：只改当前样式那一份，落盘后重开软件仍在 */
  setImmersiveTuning(patch: Partial<ImmTuning>) {
    const style = get().immersiveStyle
    const cur = get().immersiveTuning[style]
    const next: ImmTuning = {
      intensity: clampNum(patch.intensity ?? cur.intensity, 0.4, 2),
      fontScale: clampNum(patch.fontScale ?? cur.fontScale, 0.8, 1.4),
      presentation: patch.presentation ?? cur.presentation ?? 'motion',
      layout: patch.layout ?? cur.layout
    }
    const all = { ...get().immersiveTuning, [style]: next }
    set({ immersiveTuning: all })
    void window.fn.patchConfig({ immersiveTuning: all })
  },

  resetImmersiveTuning() {
    const style = get().immersiveStyle
    const all = { ...get().immersiveTuning, [style]: { ...IMM_TUNING_DEFAULT } }
    set({ immersiveTuning: all })
    void window.fn.patchConfig({ immersiveTuning: all })
  },

  /** 「字体」「字幕」两页：七档共用一份，改一次全场同步（Folia 就是这么走的） */
  setImmersiveText(patch: Partial<ImmText>) {
    const next = normalizeText({ ...get().immersiveText, ...patch })
    set({ immersiveText: next })
    void window.fn.patchConfig({ immersiveText: next })
  },

  resetImmersiveText() {
    const { beatMode, renderScale, antialias, autoQuality } = get().immersiveText
    const next = { ...IMM_TEXT_DEFAULT, beatMode, renderScale, antialias, autoQuality }
    set({ immersiveText: next })
    void window.fn.patchConfig({ immersiveText: next })
  },

  openCtx(c) {
    set({ ctx: { ...c, fromQueue: c.list === get().queue } })
  },

  closeCtx() {
    set({ ctx: null })
  },

  openInfo(track) {
    set({ ctx: null, infoTrack: track })
  },

  closeInfo() {
    set({ infoTrack: null })
  },

  async patchConfig(patch) {
    const next = await window.fn.patchConfig(patch as Record<string, unknown>)
    if (!next.ok) {
      set({ audioError: '设置未能保存，请检查磁盘空间或文件权限' })
      return
    }
    set({ config: next.data as AppConfig })
    if (patch.rememberPlayback === false) {
      cancelPlaybackSave()
      try { localStorage.removeItem('anc:last-session') } catch { /* 浏览器存储不可用 */ }
    } else if (patch.rememberPlayback) savePlayback(true)
  }
}))

function bindMediaSession(): void {
  if (!('mediaSession' in navigator)) return
  const ms = navigator.mediaSession
  const safe = (action: MediaSessionAction, handler: MediaSessionActionHandler): void => {
    try {
      ms.setActionHandler(action, handler)
    } catch {
      /* 部分动作不受支持 */
    }
  }
  safe('play', () => {
    const state = usePlayer.getState()
    if (pausing || (!state.playing && !state.pendingPlay)) state.toggle()
  })
  safe('pause', () => {
    const state = usePlayer.getState()
    if (!pausing && (state.playing || state.pendingPlay)) pausePlayback(110)
  })
  safe('nexttrack', () => usePlayer.getState().next(false))
  safe('previoustrack', () => usePlayer.getState().prev())
  safe('seekto', (d) => {
    if (typeof d.seekTime === 'number') usePlayer.getState().seek(d.seekTime)
  })
  safe('seekbackward', (d) => usePlayer.getState().seek(usePlayer.getState().currentTime - (d.seekOffset ?? 10)))
  safe('seekforward', (d) => usePlayer.getState().seek(usePlayer.getState().currentTime + (d.seekOffset ?? 10)))
}

let lastPersist = 0
let persistedRequest = -1
let persistTimer = 0
function cancelPlaybackSave(): void {
  if (persistTimer) window.clearTimeout(persistTimer)
  persistTimer = 0
}
// 暂停后不再有定期 timeupdate。合并连续拖动和队列修改，最后一次操作单独落盘。
function schedulePlaybackSave(): void {
  if (assignedRequest !== audioRequest || pendingSeek !== null || !currentGuid) return
  cancelPlaybackSave()
  const request = audioRequest
  persistTimer = window.setTimeout(() => {
    persistTimer = 0
    if (request === audioRequest) savePlayback(true)
  }, 160)
}
function savePlayback(force = false): void {
  if (assignedRequest !== audioRequest || pendingSeek !== null || !currentGuid || !Number.isFinite(audio.currentTime)) return
  if (usePlayer.getState().config?.rememberPlayback === false) return
  const now = Date.now()
  if (!force && (persistTimer || now - lastPersist < 6000 || audio.currentTime < 1)) return
  const st = usePlayer.getState()
  const cur = st.queue[st.index]
  if (!cur || cur.guid !== currentGuid || audio.error) return
  cancelPlaybackSave()
  const time = audio.ended ? 0 : audio.currentTime
  // 大曲库只保存当前歌附近的播放顺序，避免原实现超过 200 首就丢掉整个队列。
  const full = st.queue.length <= 200
  const order = st.playOrder.length === st.queue.length ? st.playOrder : identityOrder(st.queue.length)
  const pos = Math.max(0,order.indexOf(st.index))
  const start = Math.max(0, Math.min(st.queue.length - 200, pos - 80))
  const queue = full ? st.queue : order.slice(start, start + 200).map(i => st.queue[i])
  try {
    localStorage.setItem('anc:last-session', JSON.stringify({
      track: cur, time, queue, sodaStation: st.sodaQueue?.station,
      index: full ? st.index : pos - start, playOrder: full ? order : identityOrder(queue.length), mode: st.mode
    }))
  } catch {
    // 曲库元数据过大时仍然保留单曲断点。
    try { localStorage.setItem('anc:last-session', JSON.stringify({track: cur, time, mode: st.mode})) } catch { return }
  }
  lastPersist = now
  persistedRequest = audioRequest
}
usePlayer.subscribe((s, prev) => {
  // Covers queue jumps, crossfades, mode changes and resuming a saved station.
  if (s.sodaQueue && s.playing && (s.index !== prev.index || !prev.playing || s.mode !== prev.mode)) {
    void s.ensureShufflePool()
  }
  // 单纯探测码率也会替换 queue，不必为此重写整个播放列表。
  if (s.mode !== prev.mode || s.playOrder !== prev.playOrder || s.queue.length !== prev.queue.length) {
    schedulePlaybackSave()
  }
})
window.addEventListener('pagehide', () => {
  savePlayback(true)
  const { volume, eqBands } = usePlayer.getState()
  if (volumeTimer || eqPersistTimer) {
    void window.fn.patchConfig({ ...(volumeTimer ? { volume } : {}), ...(eqPersistTimer ? { eqBands } : {}) })
  }
})
audio.addEventListener('seeked', schedulePlaybackSave)
audio.addEventListener('timeupdate', () => {
  if (assignedRequest !== audioRequest || pendingSeek !== null) return
  usePlayer.setState({ currentTime: audio.currentTime })
  maybeStartCrossfade()
  savePlayback()
})
audio.addEventListener('durationchange', () => {
  if (assignedRequest !== audioRequest) return
  if (Number.isFinite(audio.duration)) {
    const raw = originalLyrics
    usePlayer.setState({ duration: audio.duration, ...(raw?.clip && raw.guid === currentGuid
      ? { lyrics: visibleLyrics(raw, offsetOf(currentGuid)) } : {}) })
    enrichStream(currentGuid)
  }
})
audio.addEventListener('play', () => {
  if (assignedRequest !== audioRequest || audio.paused || pausing) return
  const request = audioRequest
  usePlayer.setState({ playing: true, pendingPlay: false, audioError: null })
  /* v2.10.192：换源/恢复播放后，过渡增益从 0 淡回 1。
     用户音量（audio.volume）始终是设定值，这里只补过渡那一段。 */
  fadeVolumeTo(1, FADE_IN_MS)
  warmNextTrack()
  /* 静默 watchdog：play 事件来了但过渡增益始终没抬起来（回调丢失、Web Audio 图重建），
     1.2s 后强制恢复，避免「在播放但听不见」这种最像「坏了」的状态 */
  window.setTimeout(() => {
    if (audio.paused || request !== audioRequest || pausing || xActive) return
    const g = gainRef
    if (g) {
      if (g.gain.value < 0.15 && fadeDeadline === 0) setFadeGain(1)
    } else {
      const uv = usePlayer.getState().volume
      if (uv > 0 && audio.volume < uv * 0.85) audio.volume = uv
    }
  }, 1200)
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'
})
audio.addEventListener('playing', () => {
  if (assignedRequest !== audioRequest || audio.paused || pausing) return
  if (persistedRequest !== audioRequest) schedulePlaybackSave()
  consecutiveErrors = 0
  // 真正开始播放时把播放记录上报到飞牛（每次切歌只报一次，暂停恢复不重复报）
  if (pendingReportGuid) {
    const guid = pendingReportGuid
    pendingReportGuid = null
    void api.reportPlay(guid).catch(() => {
      /* 上报失败静默：不打断播放（网络抖动时下次切歌重试） */
    })
  }
})
audio.addEventListener('pause', () => {
  if (assignedRequest !== audioRequest || !audio.paused) return
  pausing = false
  savePlayback(true)
  usePlayer.setState({ playing: false, pendingPlay: false })
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'
})
audio.addEventListener('loadedmetadata', () => {
  if (assignedRequest !== audioRequest || audio.readyState < 1) return
  if (Number.isFinite(audio.duration)) usePlayer.setState({ duration: audio.duration })
  // 元数据就绪前拖动过进度条：这里补上，否则进度条会跳回 0
  if (pendingSeek != null) {
    const t = Math.min(pendingSeek, Number.isFinite(audio.duration) ? audio.duration : pendingSeek)
    audio.currentTime = t
    usePlayer.setState({ currentTime: t })
    pendingSeek = null
    schedulePlaybackSave()
  }
})
audio.addEventListener('ended', () => {
  if (assignedRequest !== audioRequest || !audio.ended || xActive || playIntent !== audioRequest) return
  usePlayer.getState().next(true)
})
audio.addEventListener('error', () => {
  if (assignedRequest !== audioRequest || !audio.error) return
  const code = audio.error.code
  const requested = playIntent === audioRequest
  const request = audioRequest
  const revision = ++transportRevision
  cancelCrossfade()
  cancelFade()
  pausing = false
  /**
   * v2.10.184：Chromium 是「按容器 + 编码」判定的，扩展名骗不过它。
   * .m4a 里塞 ALAC、.flac 里塞 32bit 极端档、.wav 里塞 ADPCM 这类，
   * 光看扩展名会直接放行进原生解码然后报 code 4。这里让主进程再拿 ffmpeg
   * 无条件转一遍 FLAC。每首只兜一次，转码失败就退回原来的跳过逻辑。
   */
  if (code === 4 && forceDecodeGuid !== currentGuid) {
    const src = audio.src
    if (src.includes('/local/stream?')) {
      forceDecodeGuid = currentGuid
      const resumeAt = pendingSeek ?? audio.currentTime
      const forced = src.includes('force=1') ? src : src + '&force=1'
      audio.src = forced
      audio.load()
      if (Number.isFinite(resumeAt) && resumeAt > 0.5) pendingSeek = resumeAt
      if (requested) playAssigned()
      return
    }
  }
  const { queue, index, mode } = usePlayer.getState()
  const network = queue[index]?.localPath ? '无法读取本地音频文件'
    : parseGuid(currentGuid) ? '音频加载失败，请检查音源连接' : '音频加载失败，请检查 NAS 连接'
  const msg =
    code === 4
      ? '当前格式无法解码（DSD/APE 等需系统支持）'
      : code === 2
        ? network
        : '播放出错'
  usePlayer.setState({ audioError: msg, playing: false, pendingPlay: false })

  // 坏文件不该让整个播放停住：随机/循环模式下自动跳过，连续失败 3 首才停（防止整库都坏时空转）
  const failedGuid = currentGuid
  if (requested && queue.length > 1 && (mode === 'shuffle' || mode === 'repeat-all')) {
    if (++consecutiveErrors < 3) {
      window.setTimeout(() => {
        const st = usePlayer.getState()
        // 用户期间手动暂停/切歌了就不再抢推进度
        if (request === audioRequest && revision === transportRevision && mode === st.mode &&
          !st.playing && !st.pendingPlay && st.queue[st.index]?.guid === failedGuid) st.next(true)
      }, 1600)
      return
    }
    usePlayer.setState({ audioError: '连续多首无法播放，已停止' })
  }
})

export { audio }
/**
 * 开发期调试入口（只在 dev server 下暴露，打包后 location 是 file:// 不会命中）：
 * 用来在 CDP 里直接改状态，做「按来源取曲库」「特效帧率」这类需要构造现场的自测。
 */
/**
 * 调试入口：只有用 `electron . --anc-debug` 启动（主进程给页面挂 ?ancDebug=1）时才暴露，
 * 正常启动和安装后的正式版都没有这个把手。帧率基准脚本依赖它注入假现场。
 */
if (typeof window !== 'undefined' && location.search.includes('ancDebug=1')) {
  ;(window as unknown as Record<string, unknown>).__ancPlayer = usePlayer
  // 只读把手：验证淡变/音量斜坡时能直接量 audio.volume，正式版不暴露
  ;(window as unknown as Record<string, unknown>).__ancAudio = audio
  /* v2.10.192：过渡增益只读把手 —— 压测时要能区分「根本没在播」和
     「在播但过渡增益卡在 0」这两种看起来一模一样的故障 */
  ;(window as unknown as Record<string, unknown>).__ancFade = () => ({
    gain: gainRef ? Math.round(gainRef.gain.value * 1000) / 1000 : null,
    hasGraph: !!gainRef,
    ctx: gainRef ? gainRef.context.state : null,
    deadline: fadeDeadline
  })
}

/**
 * 桌面歌词浮窗的数据源（v2.10.191）。
 * 浮窗是独立渲染进程，读不到这里的 store，所以主窗口按 ~5Hz 把
 * 「曲名 / 当前行 / 下一行 / 播放态」推给主进程转发过去。
 * 只在主窗口跑（浮窗里 location.search 带 ancLyric，直接跳过，避免自我循环）。
 */
if (typeof window !== 'undefined' && !location.search.includes('ancLyric') && window.fn?.deskLyric) {
  let lastPush = 0
  let lastKey = ''
  const pushLyricBar = (): void => {
    const s = usePlayer.getState()
    const track = s.queue[s.index]
    const idx = activeLineIndex(s.lyrics, s.currentTime)
    const line = idx >= 0 ? (s.lyrics[idx]?.text ?? '') : ''
    const next = idx + 1 < s.lyrics.length ? (s.lyrics[idx + 1]?.text ?? '') : ''
    const key = `${track?.guid ?? ''}|${line}|${next}|${s.playing}`
    if (key === lastKey) return
    lastKey = key
    try {
      window.fn.deskLyric.push({
        title: track?.title ?? '',
        artist: track ? artistNames(track) : '',
        line,
        next,
        playing: s.playing
      })
    } catch {
      /* 浮窗还没开：静默 */
    }
  }
  usePlayer.subscribe((state, previous) => {
    const now = performance.now()
    if (state.queue[state.index]?.guid === previous.queue[previous.index]?.guid && now - lastPush < 180) return
    lastPush = now
    pushLyricBar()
  })
  // 浮窗刚打开时没有状态变化可等，主动补一发当前歌词
  window.fn.deskLyric.onOpen((open) => {
    if (!open) return
    lastKey = ''
    lastPush = performance.now()
    pushLyricBar()
  })
}

/* ------------------------------------------------------------------ *
 * 后台补到字级之后的热替换（v2.11.12）
 *
 * 在线取词是「先到先得」：整句 0.3s 上屏，逐字要等 2.5s，所以画面上大概率先看到估值词。
 * 主进程在后台再查一遍「只要字级」，命中就从这里推过来 —— 就地换成真逐字，
 * 不重新走 loadLyrics（那会清空画面、还可能撞上磁盘缓存），也不动播放位置。
 * ------------------------------------------------------------------ */
try {
  window.fn.onNasAudioSpec?.((guid, spec) => enrichStream(guid, spec))
  window.fn.platforms.onAudioSpec((id, spec) => updatePlayingSpec(id, spec, true))
  window.fn.lyrics.onWordLevel((payload) => {
    const raw = payload as OnlineLyricHit & {
      localTitle?: string
      localArtist?: string
      localDurationSec?: number
    }
    if (!raw || !raw.raw) return
    const hit = raw
    const st = usePlayer.getState()
    const cur = st.queue[st.index]
    if (!cur || cur.guid !== currentGuid || cur.audioSpec?.preview || st.lyricSourceMode === 'local') return
    // 优先使用已确认的原曲自带歌词，不能让另一首的后台补词抢走它。
    if (/^(自带|平台|服务器)(?:·|$)/.test(lyricSourceCache.get(cur.guid) ?? '') && st.lyrics.length) return
    /* 只认「正在唱的这首」：主进程已经把本地标题/时长一起带过来，直接精确比；
       老版本没带就退回按平台标题比 */
    const norm = (s: string): string => String(s ?? '').toLowerCase().replace(/\s+/g, '')
    const localTitle = hit.localTitle ?? hit.title
    const localDur = hit.localDurationSec ?? hit.durationSec
    if (norm(localTitle) !== norm(cur.title)) return
    if (hit.localArtist != null && norm(hit.localArtist) !== norm(artistNames(cur))) return
    const durSec = trackDuration(cur) / 1000
    if (localDur && Math.abs(localDur - durSec) > 5) return
    /* 现在这份已经是字级就别动它 —— 可能是歌自带的真逐字，比平台数据更原厂 */
    if (hasWordLevel(st.lyrics)) return
    /* 当前是器乐占位：别拿平台别人的词盖掉「纯音乐，请欣赏」 */
    if (st.lyrics.length === 1 && /纯音乐|純音樂/.test(String(st.lyrics[0]?.text ?? '').trim())) return
    const parsed = parseLyricText(hit.raw)
    if (parsed.lines.length < 3 || !hasWordLevel(parsed.lines)) return
    if (disqualifyLocalLyric(parsed.lines, durSec) !== null) return
    const lines = attachTranslation(parsed.lines, hit.translation)
    lyricCache.set(cur.guid, lines)
    lyricSourceCache.set(cur.guid, `${hit.source}·逐字·后台补`)
    emitLyrics(cur.guid, lines)
  })
} catch {
  /* preload 没挂上（旧构建/非 Electron 环境）：安静降级 */
}


