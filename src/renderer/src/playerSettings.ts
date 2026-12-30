import { backgroundUrl } from './backgroundUrl.ts'
import type { AppConfig, LyricSourceMode } from './types'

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
export function normalizeBg(v?: string): ImmBgMode {
  return v && (IMM_BG_KEYS as string[]).includes(v) ? (v as ImmBgMode) : 'latent'
}

/**
 * 老配置里的旧 key（stage / nebula / aurora / prism）已经不存在了，
 * 升级后必须落回流光，否则 styleDef 找不到会整层崩。
 */
export function normalizeStyle(v?: string): ImmStyleKey {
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
export const clampNumBg = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** 嵌入背景的 id，格式与 Folia 的 pd() 一致 */
export function makeBgUrlId(): string {
  return `url-bg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 嵌入列表归一（对应 Folia 的 qt() / Kt()）：丢掉没 url 的项，补齐 id 与 note。
 * 老版本只存了单个 embedUrl，升级时自动搬成列表第一项，不让用户重填一遍。
 */
export function normalizeBgUrls(raw: unknown, legacyUrl?: unknown): ImmBgUrlItem[] {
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

export function normalizeBgTuning(map?: AppConfig['immersiveBgTuning']): ImmBgTuning {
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
export function normalizeLyric(map?: AppConfig['immersiveLyric']): ImmLyricOpts {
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
export function normalizeParams(v?: AppConfig['immersiveParams']): Record<string, number | boolean | string> {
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

export const IMM_STYLE_KEYS: ImmStyleKey[] = [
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
export function normalizeSpace(v?: string): ImmSpaceKey {
  return v && (IMM_SPACE_KEYS as string[]).includes(v) ? (v as ImmSpaceKey) : 'flat'
}

export const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** 把磁盘上的微调读成完整四档；缺字段/越界一律回落到安全值，不会因为脏配置把画面弄坏 */
export function normalizeTuning(map?: AppConfig['immersiveTuning']): Record<ImmStyleKey, ImmTuning> {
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
export function normalizeText(t?: AppConfig['immersiveText']): ImmText {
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
