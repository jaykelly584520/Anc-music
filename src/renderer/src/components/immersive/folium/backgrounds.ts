/**
 * Folium 背景档 schema（v2.10.89）
 *
 * 对应 Folia 的 `backgrounds` 扩展点：`mounts:{ background:'background', 'background-settings':'settings' }`。
 * 通用、莫奈、漫游、隐现、嵌入、空、壁纸引擎。
 *
 * 字段名直接沿用 Anc 的 store（`monetBlurPx` / `latentMeshSpeed`…），
 * 这样面板改一项 → 落到既有的 `immersiveBgTuning`（config.json 落盘）→ 全屏层立刻生效。
 * 取值范围全部是 Folia 的归一化区间（见 `registry-CKgdvLfB.js` 里的 `ro/io/ao/oo` 四个 clamp）。
 */
import type { FoliumParam } from './param'

export type BgModeKey = 'common' | 'monet' | 'nomand' | 'latent' | 'url' | 'sora' | 'wallpaper'

export const BG_LABEL: Record<BgModeKey, string> = {
  common: '通用',
  monet: '莫奈',
  nomand: '漫游',
  latent: '隐现',
  url: '嵌入',
  sora: '空',
  wallpaper: '壁纸引擎'
}

/** Folia 的 11 个 background-* i18n 键（写在这里便于对照源码） */
export const BG_I18N_KEYS: Record<string, string> = {
  picker: 'background-picker',
  common: 'background-common',
  monetFull: 'background-monet-full-overlay',
  monetHalf: 'background-monet-half-gradient',
  nomand: 'background-nomand',
  latent: 'background-latent',
  latentDithering: 'background-latent-dithering',
  latentMesh: 'background-latent-mesh',
  latentBoth: 'background-latent-both',
  url: 'background-url',
  sora: 'background-sora'
}

const num = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  group?: string,
  description?: string
): FoliumParam => ({
  key,
  label,
  type: 'number',
  min,
  max,
  step,
  ...(group ? { group } : {}),
  ...(description ? { description } : {})
})

const bool = (key: string, label: string, group?: string, description?: string): FoliumParam => ({
  key,
  label,
  type: 'boolean',
  ...(group ? { group } : {}),
  ...(description ? { description } : {})
})

const sel = (
  key: string,
  label: string,
  options: { value: string; label: string }[],
  group?: string,
  description?: string
): FoliumParam => ({
  key,
  label,
  type: 'select',
  options,
  ...(group ? { group } : {}),
  ...(description ? { description } : {})
})

/**
 * 莫奈：v2.10.124 起分组与 Folia 完全同构（playerOverlayLayout-DIzTzj5Q.js）。
 * Folia 面板是 4 组：`bg-monet-source` 背景来源 / `bg-monet-layout` 布局与位置 /
 * `bg-monet-filters` 滤镜与后处理 / `bg-monet-tint` 色调与洗色。
 * 铺法是 4 列图案卡（`picture:Sa`，整屏叠 = 纯色渐层，半屏 = 90° 渐层收在 62%）。
 */
const MONET_LAYOUT_PICTURES: Record<string, Record<string, string>> = {
  'full-overlay': { backgroundImage: 'linear-gradient(rgba(255,255,255,.45), rgba(255,255,255,.45))' },
  'half-pane-gradient': {
    backgroundImage: 'linear-gradient(90deg, rgba(255,255,255,.45) 30%, transparent 62%)'
  }
}

const MONET: FoliumParam[] = [
  sel(
    'monetSource',
    '背景来源',
    [
      { value: 'cover-derived', label: '封面' },
      { value: 'uploaded-global', label: '自定义图片' }
    ],
    '莫奈 · 背景来源',
    '可使用歌曲封面或自定义图片。'
  ),
  {
    key: 'monetUpload',
    label: '自定义图片',
    type: 'text',
    group: '莫奈 · 背景来源',
    secret: true,
    when: { key: 'monetSource', equals: 'uploaded-global' }
  },
  {
    ...sel(
      'monetLayout',
      '布局',
      [
        { value: 'half-pane-gradient', label: '半屏渐变' },
        { value: 'full-overlay', label: '整屏叠色' }
      ],
      '莫奈 · 布局与位置',
      '选择半屏渐变或整屏叠色。'
    ),
    pictures: MONET_LAYOUT_PICTURES,
    pictureColumns: 2
  },
  {
    ...num('monetHalfPaneOffsetX', '半屏偏移', -40, 40, 2, '莫奈 · 布局与位置', '%；仅半屏渐变铺法下生效'),
    when: { key: 'monetLayout', equals: 'half-pane-gradient' }
  },
  bool('monetDriftEnabled', '背景漂移', '莫奈 · 布局与位置', '让背景缓慢移动。'),
  {
    ...num('monetDriftStrength', '漂移强度', 0, 1, 0.05, '莫奈 · 布局与位置'),
    when: { key: 'monetDriftEnabled', equals: true }
  },
  num('monetBlurPx', '背景模糊', 0, 60, 2, '莫奈 · 滤镜与后处理', '柔化图片细节。'),
  num('monetSaturation', '饱和度', 0, 2, 0.05, '莫奈 · 滤镜与后处理', '调节颜色鲜艳程度。'),
  num('monetGrayscale', '灰度', 0, 1, 0.02, '莫奈 · 滤镜与后处理'),
  num('monetOverlayOpacity', '叠层不透明度', 0, 1, 0.02, '莫奈 · 色调与洗色', '调节主题色对画面的覆盖程度。'),
  num('monetWash', '洗色', 0, 1, 0.02, '莫奈 · 色调与洗色', '让画面更接近所选的颜色。'),
  bool('monetStreaks', '竖条纹', '莫奈 · 色调与洗色', '显示细竖纹理。'),
  sel(
    'monetWashColorMode',
    '洗色取色',
    [
      { value: 'theme', label: '主题' },
      { value: 'custom', label: '自定义' }
    ],
    '莫奈 · 色调与洗色',
    '跟随主题色或使用自定义颜色。'
  ),
  {
    key: 'monetWashCustomColor',
    label: '洗色自定义色',
    type: 'color',
    group: '莫奈 · 色调与洗色',
    when: { key: 'monetWashColorMode', equals: 'custom' }
  }
]

/**
 * 隐现：v2.10.124 起分组与 Folia 同构。
 * `bg-latent` 设置 / `bg-latent-dithering` 点阵 / `bg-latent-mesh` 流体，三组常驻。
 */
const LATENT: FoliumParam[] = [
  sel(
    'displayMode',
    '显示模式',
    [
      { value: 'dithering', label: '点阵' },
      { value: 'mesh', label: '流体' },
      { value: 'both', label: '混合' }
    ],
    '隐现 · 设置',
    '选择点阵、流体或混合画面。'
  ),
  sel(
    'colorSource',
    '颜色来源',
    [
      { value: 'cover-theme', label: '封面与主题' },
      { value: 'cover-only', label: '仅封面' }
    ],
    '隐现 · 设置'
  ),
  bool('latentDynamicOnly', '仅在播放页启用动态效果', '隐现 · 设置'),
  bool('beatBoost', '增强节拍响应', '隐现 · 设置'),
  bool('overlayEnabled', '可读性叠色', '隐现 · 设置'),
  {
    ...num('latentOverlayOpacity', '叠色不透明度', 0, 1, 0.05, '隐现 · 设置'),
    when: { key: 'overlayEnabled', equals: true }
  },
  num('latentDitherSpeed', '基础速度', 0, 2, 0.1, '隐现 · 点阵', '默认 0.1'),
  num('latentDitherAudioSpeed', '音频加速', 0, 2, 0.1, '隐现 · 点阵', '默认 1.2'),
  num('latentDitherSize', '点阵尺寸', 0.5, 8, 0.25, '隐现 · 点阵', '默认 2.5'),
  num('latentDitherOpacity', '点阵不透明度', 0, 1, 0.05, '隐现 · 点阵', '默认 0.55'),
  num('latentMeshSpeed', '基础速度', 0, 2, 0.1, '隐现 · 流体', '默认 0.3'),
  num('latentMeshAudioSpeed', '音频加速', 0, 2, 0.1, '隐现 · 流体', '默认 2'),
  num('meshDistortion', '流体扭曲', 0, 2, 0.05, '隐现 · 流体', '默认 0.8'),
  num('meshSwirl', '流体旋转', 0, 1, 0.05, '隐现 · 流体', '默认 0.1')
]

/**
 * 嵌入：Folia 这一档没有参数表 —— 它是一个背景网页列表
 * （url_background_list + url_background_selected_id），增删选都在面板的列表区里做，
 * 渲染是 iframe + 底部渐变压暗。所以这里留空，列表 UI 在 BgPanel 里单独给。
 */
const URL: FoliumParam[] = []

/**
 * 漫游：v2.10.123 起分组与 Folia 完全同构。
 * Folia 面板里只有两组（playerOverlayLayout-DIzTzj5Q.js）：
 *   `bg-nomand`（Io/`options.nomandBackgroundSettings`「设置」）—— 图片来源 + 可读性叠色；
 *   `bg-nomand-effect`（`options.nomandBackgroundEffect`「效果」）—— 3 列图案卡选一个效果，
 *   选中后用 `n.effect===`xxx`&&<子组件/>` 只显示该效果的滑杆（单一值，不是并列开关）。
 * 图案预览逐字取自 Folia 的 `zo`（conic / repeating-linear / radial 那五条）。
 */
const NOMAND_PICTURES: Record<string, Record<string, string>> = {
  dithering: {
    backgroundImage:
      'conic-gradient(rgba(255,255,255,.72) 25%, transparent 0 50%, rgba(255,255,255,.72) 0 75%, transparent 0)',
    backgroundSize: '8px 8px'
  },
  'fluted-glass': {
    backgroundImage:
      'repeating-linear-gradient(90deg, transparent 0 2px, rgba(255,255,255,.72) 5px, transparent 8px)'
  },
  'paper-texture': {
    backgroundImage:
      'repeating-linear-gradient(37deg, transparent 0 3px, rgba(255,255,255,.45) 3px 4px), repeating-linear-gradient(-58deg, transparent 0 5px, rgba(255,255,255,.45) 5px 6px)'
  },
  'halftone-dots': {
    backgroundImage: 'radial-gradient(rgba(255,255,255,.72) 32%, transparent 36%)',
    backgroundSize: '8px 8px'
  },
  'lens-distortion': {
    backgroundImage:
      'radial-gradient(circle at 50% 50%, transparent 0 22%, rgba(255,255,255,.72) 24% 28%, transparent 30% 46%, rgba(255,255,255,.45) 48% 52%, transparent 54%)'
  },
  ascii: {
    backgroundImage:
      'linear-gradient(90deg, transparent 40%, #11141d 40% 60%, transparent 60%), repeating-linear-gradient(0deg, #eef1fc 0 1px, transparent 1px 3px)',
    backgroundSize: '7px 8px, 7px 8px'
  }
}

const DITHER_WHEN = { key: 'nomandEffect', equals: 'dithering' } as const
const GLASS_WHEN = { key: 'nomandEffect', equals: 'fluted-glass' } as const
const PAPER_WHEN = { key: 'nomandEffect', equals: 'paper-texture' } as const
const DOT_WHEN = { key: 'nomandEffect', equals: 'halftone-dots' } as const
const LENS_WHEN = { key: 'nomandEffect', equals: 'lens-distortion' } as const
const ASCII_WHEN = { key: 'nomandEffect', equals: 'ascii' } as const

const NOMAND: FoliumParam[] = [
  sel(
    'nomandSource',
    '图片来源',
    [
      { value: 'cover-derived', label: '封面' },
      { value: 'uploaded-global', label: '自定义图片' }
    ],
    '漫游 · 设置',
    '可使用当前歌曲封面或已设置的自定义图片。'
  ),
  {
    key: 'nomandUpload',
    label: '自定义图片',
    type: 'text',
    group: '漫游 · 设置',
    secret: true,
    when: { key: 'nomandSource', equals: 'uploaded-global' }
  },
  {
    ...sel(
      'nomandFit',
      '封面显示',
      [
        { value: 'contain', label: '完整封面' },
        { value: 'cover', label: '原版铺满' }
      ],
      '漫游 · 设置',
      '完整封面保留四边，原版铺满按窗口比例裁切。'
    ),
    when: { key: 'nomandSource', equals: 'cover-derived' }
  },
  bool(
    'nomandOverlayEnabled',
    '可读性叠色',
    '漫游 · 设置',
    '为背景叠加主题色，让歌词更清楚。'
  ),
  {
    ...num('nomandOverlayOpacity', '叠色透明度', 0, 1, 0.05, '漫游 · 设置'),
    when: { key: 'nomandOverlayEnabled', equals: true }
  },

  /* ---- 效果：一张卡里先选图案，再显示该效果自己的参数 ---- */
  {
    ...sel(
      'nomandEffect',
      '效果',
      [
        { value: 'dithering', label: '像素画' },
        { value: 'fluted-glass', label: '纹理玻璃' },
        { value: 'paper-texture', label: '纸张纹理' },
        { value: 'halftone-dots', label: '半调网点' },
        { value: 'lens-distortion', label: '镜头畸变' },
        { value: 'ascii', label: '字符画' }
      ],
      '漫游 · 效果',
      '选择一种图案，调整下方参数即可预览。'
    ),
    pictures: NOMAND_PICTURES,
    pictureColumns: 3
  },
  {
    ...sel(
      'nomandDitherType',
      '像素画图案',
      [
        { value: '2x2', label: '2x2' },
        { value: '4x4', label: '4x4' },
        { value: '8x8', label: '8x8' }
      ],
      '漫游 · 效果',
      '设置像素排列的细密程度。'
    ),
    when: DITHER_WHEN
  },
  { ...num('nomandSize', '网点尺寸', 0.5, 20, 0.5, '漫游 · 效果', '调节像素颗粒的大小。'), when: DITHER_WHEN },
  {
    ...num('nomandColorSteps', '色阶数量', 1, 7, 1, '漫游 · 效果', '数值越高，明暗层次越丰富。'),
    when: DITHER_WHEN
  },
  { ...bool('nomandOriginalColors', '保留图片原色', '漫游 · 效果'), when: DITHER_WHEN },
  { ...bool('nomandInverted', '反转图片明度', '漫游 · 效果'), when: DITHER_WHEN },
  { ...num('nomandGlassSize', '纹理尺寸', 0.1, 1, 0.05, '漫游 · 效果'), when: GLASS_WHEN },
  { ...num('nomandGlassDistortion', '扭曲', 0, 1, 0.05, '漫游 · 效果'), when: GLASS_WHEN },
  { ...num('nomandGlassBlur', '模糊', 0, 1, 0.01, '漫游 · 效果'), when: GLASS_WHEN },
  { ...num('nomandPaperContrast', '对比度', 0, 1, 0.01, '漫游 · 效果'), when: PAPER_WHEN },
  { ...num('nomandPaperRoughness', '粗糙度', 0, 1, 0.01, '漫游 · 效果'), when: PAPER_WHEN },
  { ...num('nomandPaperFiber', '纤维', 0, 1, 0.05, '漫游 · 效果'), when: PAPER_WHEN },
  { ...num('nomandDotSize', '网点尺寸', 0.1, 1, 0.05, '漫游 · 效果'), when: DOT_WHEN },
  { ...num('nomandDotRadius', '网点半径', 0.1, 2, 0.05, '漫游 · 效果'), when: DOT_WHEN },
  { ...num('nomandDotContrast', '对比度', 0, 1, 0.05, '漫游 · 效果'), when: DOT_WHEN },
  { ...bool('nomandDotOriginalColors', '保留图片原色', '漫游 · 效果'), when: DOT_WHEN },
  { ...bool('nomandDotInverted', '反转图片明度', '漫游 · 效果'), when: DOT_WHEN },
  { ...num('nomandLensSpread', '色彩分离', 0, 1, 0.05, '漫游 · 效果'), when: LENS_WHEN },
  { ...num('nomandLensBulge', '镜头膨胀', -1, 1, 0.05, '漫游 · 效果'), when: LENS_WHEN },
  { ...num('nomandLensDispersion', '色彩色散', 0, 1, 0.05, '漫游 · 效果'), when: LENS_WHEN },
  { ...num('nomandAsciiScale', '字符大小', 1, 4, 0.5, '漫游 · 效果'), when: ASCII_WHEN },
  { ...num('nomandAsciiMotion', '摇曳幅度', 0, 1.5, 0.05, '漫游 · 效果'), when: ASCII_WHEN },
  { ...bool('nomandAsciiOriginalColors', '保留图片原色', '漫游 · 效果'), when: ASCII_WHEN },
  { ...bool('nomandAsciiInverted', '反转图片明度', '漫游 · 效果'), when: ASCII_WHEN }
]

/** 空：Folia 的 sora 只有一组 `bg-sora` 与一个「纯空」开关（出厂 false = 画粒子星空） */
const SORA: FoliumParam[] = [
  bool('soraBlank', '纯空', '空背景设置', '开启后隐藏星光，只保留底色。')
]

/**
 * 通用：Folia 的 `bg-common`（两开关）+ `bg-common-cover`（封面底色 + 条件不透明度）。
 * `bg-common` 在 Folia 里是 `bare:true`（不出卡片标题），这里仍给标题，保持我们面板的视觉一致。
 */
const COMMON: FoliumParam[] = [
  bool(
    'bgCommonDisableVignette',
    '关闭晕影',
    '通用',
    '关闭后，画面四周会轻微变暗。'
  ),
  bool(
    'bgCommonDisableGeo',
    '关闭几何背景',
    '通用',
    '减少画面中的图形与粒子。'
  ),
  bool(
    'bgCommonCoverColor',
    '使用封面色彩',
    '封面底色',
    '从歌曲封面中提取背景颜色。'
  ),
  {
    ...num(
      'bgCommonCoverOpacity',
      '封面背景不透明度',
      0,
      1,
      0.05,
      '封面底色',
      '调整封面色彩在背景中的占比。'
    ),
    when: { key: 'bgCommonCoverColor', equals: true }
  }
]

/**
 * 壁纸引擎：Folia 插件「壁纸引擎背景 1.2.3」（作者 飛.，MIT）的整套参数，一项不落。
 * 原插件注册进 Folia 的 `registries.backgrounds` 时 order 是 120，所以排在「空」后面。
 * 键名统一加 `wp` 前缀，避免和已有六档的 tuning 字段撞名。
 */
const WALLPAPER: FoliumParam[] = [
  sel('wpLibrary', '取图来源', [
    { value: 'we', label: '壁纸引擎库' },
    { value: 'custom', label: '我的图片与视频' }
  ], '壁纸引擎 · 来源', '可在壁纸库中选择，也可以打开自己的图片或视频。'),
  sel('wpMode', '壁纸来源', [
    { value: 'random', label: '随机壁纸' },
    { value: 'fixed', label: '指定壁纸' },
    { value: 'desktop', label: '跟随桌面' }
  ], '壁纸引擎 · 来源', '可指定一张壁纸、跟随桌面，或按选定的时机随机切换。'),
  num('wpSeed', '随机种子', 0, 99999999, 1, '壁纸引擎 · 来源', '默认 20261105'),
  sel('wpReshuffle', '重新抽取时机', [
    { value: 'song', label: '每次切歌' },
    { value: 'hour', label: '每小时' },
    { value: 'session', label: '每次启动' }
  ], '壁纸引擎 · 来源'),
  bool('wpLiveOnly', '只抽动态壁纸', '壁纸引擎 · 来源', '随机选择时优先使用动态壁纸。'),
  num('wpSceneFps', '场景帧率', 15, 60, 5, '壁纸引擎 · 来源', '限制场景壁纸的最高帧率。'),
  sel('wpFit', '填充方式', [
    { value: 'cover', label: '铺满裁切' },
    { value: 'contain', label: '完整留边' },
    { value: 'fill', label: '拉伸铺满' }
  ], '壁纸引擎 · 画面'),
  num('wpMotion', '跟随鼓点推拉', 0, 100, 1, '壁纸引擎 · 画面', '数值越高，壁纸随节拍放大的幅度越大。'),
  num('wpBlur', '背景模糊', 0, 40, 1, '壁纸引擎 · 画面'),
  num('wpDim', '整体压暗', 0, 0.85, 0.01, '壁纸引擎 · 画面', '默认 0.06'),
  num('wpSaturation', '饱和度', 0, 2, 0.05, '壁纸引擎 · 画面', '默认 1.05'),
  num('wpReadability', '歌词衬底', 0, 100, 1, '壁纸引擎 · 画面', '轻微压暗歌词后方的画面，便于阅读。'),
  num('wpVignette', '暗角', 0, 1, 0.05, '壁纸引擎 · 画面', '默认 0.3'),
  num('wpRate', '视频速度', 0.25, 2, 0.05, '壁纸引擎 · 视频', '只对视频壁纸与我的视频文件生效'),
  bool('wpSyncPause', '与播放同步', '壁纸引擎 · 视频', '暂停播放音乐时，视频壁纸也会暂停。'),
  bool('wpShowInfo', '显示壁纸名', '壁纸引擎 · 画面', '左下角标出当前壁纸标题')
]

export const BG_SCHEMA: Record<BgModeKey, FoliumParam[]> = {
  common: COMMON,
  monet: MONET,
  nomand: NOMAND,
  latent: LATENT,
  url: URL,
  sora: SORA,
  wallpaper: WALLPAPER
}

export function bgSchemaOf(mode: BgModeKey): FoliumParam[] {
  return BG_SCHEMA[mode] ?? []
}
