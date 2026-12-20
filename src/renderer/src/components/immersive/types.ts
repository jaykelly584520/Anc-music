import type { ReactNode } from 'react'
import type { LrcLine, Track } from '../../types'
import type { ImmSpaceKey, ImmStyleKey, ImmTuning } from '../../store'
import type { FxGroup } from '../FxMenu'

/** 舞台调色板的真实类型，从 LyricStage 的 props 反推，避免各处手抄一份 */
export type StagePalette = Parameters<typeof import('../LyricStage').default>[0]['palette']

/** 一档特效在渲染时能拿到的全部上下文 */
export interface ImmSceneCtx {
  samplePreview?: boolean
  hideLyrics?: boolean
  /** 扩展样式的柔雾仅用于默认通用背景，不能覆盖用户选择的其他底图。 */
  useCoverFog?: boolean
  useCoverVignette?: boolean
  track?: Track
  /** 当前封面 URL */
  art: string | null
  playing: boolean
  /** 画面强度 0.4–2 */
  fx: number
  /** 字号倍数 0.8–1.4 */
  fontScale: number
  lines: LrcLine[]
  active: number
  currentTime: number
  duration: number
  palette: StagePalette
  onSeek: (t: number) => void
  onToggle: () => void
  onNext: () => void
  onPrev: () => void
  /** 磁贴墙：整库封面池与点选 */
  renderLevel?: number
  renderScale?: number
  covers: { url: string }[]
  currentCover: number
  onPickCover: (i: number) => void
  density: string
  setDensity: (d: string) => void
}

/** 一档特效的弹窗分组上下文（只有需要额外分组的档会用到） */
export interface ImmMenuCtx {
  covers: number
  density: string
  setDensity: (d: string) => void
}

/**
 * 一档的歌词排版参数。
 * 这一层的意义：每档不再只是「换配色」，而是自己一套排字法 ——
 * 字距、行高、字重、对齐、逐字入场曲线、已唱/未唱的区分方式都由它决定。
 * 全部走同一套渲染引擎 + 不同参数，比给每档各写一个排版组件更省，也不掉帧。
 */
export interface ImmLyricStyle {
  /** 行内对齐，覆盖默认左右分布 */
  align?: 'left' | 'center' | 'right'
  /** 字距（em），正数拉开、负数收紧 */
  tracking?: number
  /** 行高倍数 */
  leading?: number
  /** 字号倍数（叠在全局字号之上） */
  scale?: number
  /** 字重 */
  weight?: number
  /** 大小写 */
  textCase?: 'none' | 'upper' | 'lower'
  /** 每个字到点时怎么亮起来 */
  enter?: 'fade' | 'rise' | 'scale' | 'blur' | 'wipe' | 'none'
  /** 入场时长（ms） */
  enterMs?: number
  /** 已唱/未唱怎么区分：亮起来、发光、变色、不加粗变加粗 */
  sung?: 'light' | 'glow' | 'color' | 'span'
  /** 整行入场的动作 */
  lineEnter?: 'fade' | 'slide' | 'blur' | 'none'
  /** 译文对齐 */
  subAlign?: 'left' | 'center' | 'right'
  /** 译文透明度 */
  subOpacity?: number
  /**
   * 词块抖动的幅度倍数：1 = 默认（照 Folia 的 chaotic 散开），
   * 0 = 完全不抖（一行端端正正排下来）。偏书面的档用 0–0.3。
   */
  wobble?: number
}

/**
 * 一档全屏特效的定义。
 * 新增第 10 档 = 在 styles/ 下丢一个同名目录并导出 definition，注册表自动收进去，
 * 壳（Immersive.tsx）不用动一行 —— 这就是 Folia 那条工程纪律的落地。
 */
export interface ImmStyleDef {
  key: ImmStyleKey
  label: string
  /** 排序（弹窗里从左到右、步进时前进的方向） */
  order: number
  /** 缩略色板：程序化 CSS background，不是截图 */
  swatch: string
  /** 光尘配色；不填表示这一档不挂通用光尘层 */
  dust?: string[]
  /** 光尘往下飘（雨丝那类） */
  dustFall?: boolean
  /** 这一档自己的装饰层，画在背景之上、内容之下 */
  Deco?: (ctx: ImmSceneCtx) => ReactNode
  /** 这一档接管整个舞台（歌词舞台、磁贴墙）；填了壳就不再画通用封面/信息列 */
  Scene?: (ctx: ImmSceneCtx) => ReactNode
  /** 额外弹窗分组，例如磁贴墙的封面密度 */
  menu?: (ctx: ImmMenuCtx) => FxGroup[]
  /** 这一档的参数默认值覆盖 */
  tuning?: Partial<ImmTuning>
  /** 这一档需要整库曲目（磁贴墙那种），壳负责取数据 */
  needsLibrary?: boolean
  /** 这一档的根节点附加 class（少数档需要按类名走专属 CSS） */
  rootClass?: string
  /** 这一档自己的排字法 */
  lyric?: ImmLyricStyle
  /**
   * 竖排档（如商籁）。竖排里逐词抖动会把行撑散，所以这些档走「整行」路径：
   * 不做抖动、不做逐词拆开，只保留逐字点亮。
   */
  vertical?: boolean
  /* ---- v2.10.85：两处原本写在壳里的「按档特判」，改成档自己声明 ----
     壳不该认识任何一档的名字：加第 10 档时只丢一个文件进来，壳一行都不用动。 */
  /** 不要四角十字取景框（磁贴墙那种无边框的档） */
  plainFrame?: boolean
  /** 舞台取色取封面（默认取当前档色板） */
  paletteArt?: boolean
  /** 隐藏底部页脚（档自己的场景已经铺满整屏时） */
  hideFoot?: boolean
}

/**
 * 一个「空间场景」：决定画面在什么房间里放映（屏幕在哪、多大、有什么物理元素），
 * 它不关心字怎么动 —— 字怎么动是 ImmStyleDef 的事。两个维度正交，可自由组合。
 *
 * 新增一个场景 = 在 scenes/ 下丢一个文件导出 definition，注册表自动收进去。
 */
export interface ImmSpaceDef {
  key: ImmSpaceKey
  label: string
  order: number
  /** 切换胶囊里的缩略色板：程序化 CSS background，不是截图 */
  swatch: string
  /**
   * 空间自己的层。壳会把这段直接塞进 `.imm` 里，位置由它自己用 z-index 决定：
   * 影院就靠 2（内容之下）与 12（内容之上）两层把原来的画面夹成一块银幕。
   * 所以任何一档样式都不需要知道自己被放进了什么房间。
   */
  Shell?: (ctx: ImmSceneCtx) => ReactNode
  /** 该空间下的附加 class */
  rootClass?: string
}
