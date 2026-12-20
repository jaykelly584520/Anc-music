import type { ReactNode } from 'react'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LrcLine } from '../../../types'
import { SungText } from '../../SungText'
import {
  IMM_BG_KEYS,
  IMM_BG_LABEL,
  type ImmBgTuning,
  type ImmLyricOpts,
  type ImmStyleKey,
  type ImmText,
  usePlayer
} from '../../../store'
import { paramsOf, type StyleParam } from '../styleParams'
import { FoliumParamFields } from '../folium/ParamFields'
import { resetVisualizer, patchVisualizer, useVisualizerValues } from '../folium/visualizerStore'
import { visualizerSchema } from '../folium/visualizerSchemas'
import { bgSchemaOf } from '../folium/backgrounds'
import { WallpaperGrid, useWallpaperLibrary } from '../WallpaperBg'
import { desktopWallpaper } from '../wallpaperSelection'
import { BackgroundPicture, EmbeddedBackgrounds } from './BackgroundEditors'
import StagePreview, { type ExtensionPreview } from '../StagePreview'
import { StageBoundary } from '../StageBoundary'
import type { OriginalStageProps } from '../../../../stage/OriginalStage'
import { LEVEL_LABELS } from '../renderBudget'
import { SPACE_LABEL } from '../registry'
import { STYLE_PREVIEW } from '../../immSwatch'
const OriginalPanel = lazy(() => import('../../../../stage/OriginalPanel.jsx'))

/* ------------------------------------------------------------------ *
 * 全屏层的三张面板 —— 结构照 Folia 的 playerOverlayLayout：
 *
 *   场景     图二：2 个方卡（关 / 影厅）
 *   歌词样式 图三：16:9 预览 + 内置/实时 + 样式 N 网格 + 底部参数行
 *   背景类型 图四：6 个方卡 + 选中「隐现」展开子参数
 *
 * 每张面板都是“从外面点进来的一页”，所以统一带一条返回条（‹ + 标题）。
 * 数值型参数一律用可拖的滑杆，跟着呼吸浮动 / 单词间距的真实值走。
 * ------------------------------------------------------------------ */

/** 面板外壳：一条返回条 + 内容区 */
export function PanelShell({
  title,
  onBack,
  children,
  wide,
  extra
}: {
  title: string
  onBack: () => void
  children: ReactNode
  wide?: boolean
  /** 返回条右侧的快捷控件（场景这类全局开关就挂这儿，不再占顶部一排胶囊） */
  extra?: ReactNode
}): React.JSX.Element {
  // 在顶层接住整次点击。底下的窗口拖动区、播放条和特效画布都不会收到它。
  const layer = useRef<HTMLDialogElement>(null)
  const startedInside = useRef(false)
  useLayoutEffect(() => {
    const node = layer.current!
    node.showModal()
    return () => node.close()
  }, [])
  return (
    <dialog ref={layer} className="imm-panel-scrim" aria-label={title}
      onCancel={e => { e.preventDefault(); onBack() }}
      onPointerDownCapture={e => { startedInside.current = e.target !== e.currentTarget }}
      onClick={e => {
        if (e.target === e.currentTarget && !startedInside.current) onBack()
        startedInside.current = false
      }}>
      <div className={`imm-panel${wide ? ' imm-panel-wide' : ''}`}>
        <div className="imm-pn-head">
          <button className="imm-pn-back" onClick={onBack} title="返回" aria-label="返回">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M14.6 5.4 8 12l6.6 6.6" strokeWidth="1.8" fill="none" strokeLinecap="round" />
            </svg>
          </button>
          <span className="imm-pn-title">{title}</span>
          {extra ? <div className="imm-pn-extra">{extra}</div> : null}
        </div>
        {children}
      </div>
    </dialog>
  )
}

/** 分段控件：两三个互斥选项，和 Folia 的 pill 一样 */
export function Seg<T extends string>({
  value,
  label,
  options,
  onPick
}: {
  value: T
  label?: string
  options: { key: T; label: string; hint?: string }[]
  onPick: (k: T) => void
}): React.JSX.Element {
  return (
    <div className="imm-pn-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          className={value === o.key ? 'on' : ''}
          title={o.hint}
          onClick={() => onPick(o.key)}
          aria-pressed={value === o.key}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** 开关：一条细胶囊，右侧小圆点 */
function Toggle({
  on,
  label,
  compact,
  onChange
}: {
  on: boolean
  label?: string
  compact?: boolean
  onChange: (v: boolean) => void
}): React.JSX.Element {
  return (
    <button
      className="imm-pn-toggle"
      data-on={on}
      data-compact={compact ? 1 : 0}
      onClick={() => onChange(!on)}
      aria-pressed={on}
      aria-label={label}
    >
      {label && <span className="imm-pn-toggle-label">{label}</span>}
      <i className="imm-pn-switch" aria-hidden="true" />
    </button>
  )
}

/** 参数滑杆行：标签 + 滑杆 + 当前值；单位默认 x，像素/百分比行按 Folia 面板写实 */
function SliderRow({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (v: number) => void
}): React.JSX.Element {
  return (
    <label className="imm-pn-param">
      <span className="imm-pn-param-label">
        {label}
        <i className="imm-pn-param-val">
          {value.toFixed(2)}
          {unit}
        </i>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
      />
    </label>
  )
}

/* ============================== 歌词样式 ============================== */

/**
 * Folia 的「歌词动画」页签：这一页不是一列通用滑杆，而是按当前档位换一整套
 * 分组（绘光：光 / 氛围 / 歌词 / 主题 / 性能；凝彩：色彩 / 字形 / 后处理 / 画布图片……）。
 * 参数表在 immersive/styleParams.ts，这一层只负责画。
 */
const TABS = [
  { key: 'lyrics', label: '歌词动画' },
  { key: 'bg', label: '背景' },
  { key: 'font', label: '字体' },
  { key: 'sub', label: '字幕' },
  { key: 'global', label: '全局' },
  { key: 'def', label: '默认' }
] as const
type TabKey = (typeof TABS)[number]['key']

/** 预览板用的字族：与播放页 FACE_CSS 同一套栈（面板里不 import 渲染模块，抄一份） */
const FACE_PREVIEW: Record<string, string> = {
  sans: '"Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  serif: '"Source Han Serif SC", "Songti SC", "SimSun", Georgia, serif',
  mono: '"JetBrains Mono", "Sarasa Mono SC", "Consolas", monospace',
  custom: '"Inter", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
}

/** 这些变量在 styles.css 里真有消费者；不在表里的一律置灰，不做「调了没反应」 */
const WIRED = new Set(['ly-glow', 'ly-unlit', 'ly-decay', 'imm-vignette', 'imm-dark', 'imm-grain'])

/**
 * v2.10.84：WebGL 后处理管线真吃的参数（按参数 key 判，不按 CSS 变量）。
 * 这一层的意义就是把 Folia 那些「本来置灰」的后处理项接上真像素。
 */
const GL_KEYS = new Set([
  'blur',
  'backdropBlur',
  'dof',
  'depthStrength',
  'tiltShift',
  'sat',
  'grayscale',
  'contrast',
  'viewZoom',
  'drift',
  'audio',
  'overlay'
])

function ParamRow({
  styleKey,
  p
}: {
  styleKey: ImmStyleKey
  p: StyleParam
}): React.JSX.Element {
  const params = usePlayer((s) => s.immersiveParams)
  const setParam = usePlayer((s) => s.setImmersiveParam)
  const raw = params[`${styleKey}.${p.key}`] ?? p.def
  const cssWired = Boolean(p.v && WIRED.has(p.v))
  const dead = !cssWired && !GL_KEYS.has(p.key)

  if (p.kind === 'toggle') {
    const on = Boolean(raw)
    return (
      <div className="imm-pn-row" data-dead={dead ? 1 : 0} title={dead ? p.inert ?? NO_WIRED : p.hint}>
        <span className="imm-pn-row-label">{p.label}</span>
        <Toggle on={on} compact onChange={(v) => !dead && setParam(`${styleKey}.${p.key}`, v)} />
      </div>
    )
  }

  if (p.kind === 'choice') {
    const cur = String(raw)
    const opts = p.choices ?? []
    return (
      <div className="imm-pn-row" data-dead={dead ? 1 : 0} data-stack={opts.length > 3 ? 1 : 0} title={dead ? p.inert ?? NO_WIRED : p.hint}>
        <span className="imm-pn-row-label">{p.label}</span>
        <select
          className="imm-pn-select"
          value={cur}
          disabled={dead}
          onChange={(e) => setParam(`${styleKey}.${p.key}`, e.target.value)}
          aria-label={p.label}
        >
          {opts.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    )
  }

  const num = typeof raw === 'number' ? raw : Number(raw)
  const digits = p.digits ?? 2
  return (
    <div className="imm-pn-row" data-dead={dead ? 1 : 0} data-stack={1} title={dead ? p.inert ?? NO_WIRED : p.hint}>
      <span className="imm-pn-row-label">
        {p.label}
        <i className="imm-pn-row-val">{num.toFixed(digits)}</i>
      </span>
      <input
        type="range"
        min={p.min ?? 0}
        max={p.max ?? 1}
        step={p.step ?? 0.01}
        value={num}
        disabled={dead}
        onChange={(e) => !dead && setParam(`${styleKey}.${p.key}`, Number(e.target.value))}
        aria-label={p.label}
      />
    </div>
  )
}

const NO_WIRED = '这一项在 Folia 走的是 WebGL 渲染管线（纹理解析 / 后处理 / 景深），Anc 是 CSS/DOM 渲染，没有对应的层'

/** 背景页签的滑杆：只在当前档真带这个参数时才画 */
function BgParamRow({
  styleKey,
  keyName,
  label,
  fallback
}: {
  styleKey: ImmStyleKey
  keyName: string
  label: string
  fallback: number
}): React.JSX.Element {
  const params = usePlayer((s) => s.immersiveParams)
  const setParam = usePlayer((s) => s.setImmersiveParam)
  const raw = params[`${styleKey}.${keyName}`]
  const val = typeof raw === 'number' ? raw : fallback
  return (
    <div className="imm-pn-row" data-stack={1}>
      <span className="imm-pn-row-label">
        {label}
        <i className="imm-pn-row-val">{val.toFixed(2)}</i>
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={val}
        onChange={(e) => setParam(`${styleKey}.${keyName}`, Number(e.target.value))}
        aria-label={label}
      />
    </div>
  )
}

/** 图三：左预览 + 样式网格，右参数页签（Folia 的双栏） */
export function StylePanel({
  current,
  hasBackgroundImage,
  quality,
  order,
  label,
  swatch,
  onPick,
  onBack,
  playing,
  onTogglePlay,
  preview,
  original,
  backdrop,
  independent,
  extension,
  extras
}: {
  current: ImmStyleKey
  hasBackgroundImage: boolean
  quality: OriginalStageProps['quality']
  order: ImmStyleKey[]
  label: Record<ImmStyleKey, string>
  swatch: Record<ImmStyleKey, string>
  onPick: (k: ImmStyleKey) => void
  onBack: () => void
  playing: boolean
  onTogglePlay: () => void
  preview: { line?: LrcLine; next?: LrcLine; title?: string; empty: string }

  original?: OriginalStageProps
  backdrop: HTMLDivElement
  independent: boolean
  extension?: ExtensionPreview
  /** 这一档自己的额外控件（磁贴墙的封面密度那种） */
  extras?: ReactNode
}): React.JSX.Element {
  const [live, setLive] = useState(() => !original || original.lyrics.length > 0)
  const [samplePlaying, setSamplePlaying] = useState(true)
  const previewPlaying = live ? playing : samplePlaying
  const resetTuning = usePlayer(s => s.resetImmersiveTuning)
  const [tab, setTab] = useState<TabKey>('lyrics')
  const tuning = usePlayer((s) => s.immersiveTuning[current])
  const setTuning = usePlayer((s) => s.setImmersiveTuning)
  const resetParams = usePlayer((s) => s.resetImmersiveParams)
  /** 通用文字偏好与各样式的独立排版参数分开保存。 */
  const text = usePlayer((s) => s.immersiveText)
  const setText = usePlayer((s) => s.setImmersiveText)
  const inlineTranslation = tuning.presentation !== 'motion' || ['monet','pendolo','still'].includes(current)
  const resetText = usePlayer((s) => s.resetImmersiveText)
  /** 「预览文本」只换左边预览板的示例句，不影响播放页 */
  const [pvDemo, setPvDemo] = useState<'poem' | 'sesame'>('poem')
  const demo = pvDemo === 'poem' ? '月光落在无人的屋顶' : '把我的名字念给风听'
  const main = live ? (preview.line?.text || preview.title || preview.empty) : demo
  const sub = live ? preview.line?.translation : undefined
  const after = live ? preview.next?.text || (!preview.line?.text ? preview.empty : '') : '光沿着窗台慢慢走远'
  const groups = paramsOf(current)
  /**
   * 这一档的参数值（v2.10.90）：
   * 真值来自 paramStore 的 `visualizer:<mode>` 作用域，落盘键跟 Folia 一致。
   * 旧 store 里的 `immersiveParams` 不再参与 —— 那份是 Anc 自编的键，留着只会打架。
   */
  const styleValues = useVisualizerValues(current)
  const styleParamSchema = useMemo(() => visualizerSchema(current), [current])
  const resetStyleValues = useCallback(() => {
    resetVisualizer(current)
    resetParams()
    resetTuning()
    if (current === 'bravais') extension?.ctx.setDensity('mid')
  }, [current, resetParams, resetTuning, extension])
  const options = original && (
    <StageBoundary key={current} mode={current} fallback="此样式的设置暂时无法打开">
      <Suspense fallback={null}>
        <OriginalPanel mode={current} label={label[current]} settings={styleValues} layout={original.layout}
          backgroundMode={original.backgroundMode} beatMode={text.beatMode} openGlobal={() => setTab('global')}
          resetOnly={tab === 'def'} />
      </Suspense>
    </StageBoundary>
  )

  /* 背景：与顶部「背景」面板共用同一份 config，这里只是把它的参数铺进歌词样式面板
     （对应 Folia 的 background-settings 挂到 settings 容器这一步） */
  /* 场景：原来挂在顶部那排胶囊上，v2.10.153 起收进本面板的返回条右侧 */
  const spaceKey = usePlayer((s) => s.immersiveSpace)
  const setSpace = usePlayer((s) => s.setImmersiveSpace)

  const bgMode = usePlayer((s) => s.immersiveBgMode)
  const setBgMode = usePlayer((s) => s.setImmersiveBgMode)
  const bgTuning = usePlayer((s) => s.immersiveBgTuning)
  const setBgTuning = usePlayer((s) => s.setImmersiveBgTuning)
  const bgSchema = useMemo(() => bgSchemaOf(bgMode).filter(p => {
    if (bgMode !== 'wallpaper') return true
    if (bgTuning.wpLibrary === 'custom' && ['wpMode', 'wpSeed', 'wpReshuffle', 'wpLiveOnly', 'wpSceneFps'].includes(p.key)) return false
    if (bgTuning.wpMode !== 'random' && ['wpSeed', 'wpReshuffle', 'wpLiveOnly'].includes(p.key)) return false
    if (p.key === 'wpMotion' && bgTuning.wpFit === 'contain') return false
    return true
  }), [bgMode, bgTuning.wpLibrary, bgTuning.wpMode, bgTuning.wpFit])
  /* 壁纸引擎库：面板只读一次，换档不重扫；「重新扫描」是显式动作 */
  const wp = useWallpaperLibrary(tab === 'bg' && bgMode === 'wallpaper' && bgTuning.wpLibrary === 'we')
  const desktop = bgTuning.wpMode === 'desktop' ? desktopWallpaper(wp.lib) : undefined
  /** 「我的图片与视频」选片失败时的原地提示（不支持格式 / 文件不见了） */
  const [wpErr, setWpErr] = useState<string | null>(null)
  const bgValues = useMemo(() => {
    const raw = bgTuning as unknown as Record<string, number | string | boolean | undefined>
    const out: Record<string, number | string | boolean> = {}
    for (const p of bgSchema) {
      const v = raw[p.key]
      out[p.key] = v === undefined ? (p.defaultValue ?? '') : v
    }
    return out
  }, [bgSchema, bgTuning])

  return (
    <PanelShell
      title="歌词样式"
      onBack={onBack}
      wide
      extra={
        <button
          className="imm-pn-quick"
          onClick={() => setSpace(spaceKey === 'flat' ? 'cinema' : 'flat')}
          title="全屏场景（关 / 影厅）"
          aria-label="切换全屏场景"
        >
          场景 · {SPACE_LABEL[spaceKey]}
        </button>
      }
    >
      <div className="imm-pn-style">
        {/* ---- 左：16:9 预览 + 样式墙 ---- */}
        <div className="imm-pn-style-left">
          <div
            className="imm-pn-pv"
            data-live={live} data-native={original || extension ? '1' : '0'}
            style={{ background: swatch[current] }}

          >
            <div className="imm-pn-pv-tools">
              <Seg
                value={live ? 'live' : 'built'}
                options={[
                  { key: 'built', label: '内置' },
                  { key: 'live', label: '实时' }
                ]}
                onPick={(k) => setLive(k === 'live')}
              />
              <button className="imm-pn-pv-play" onClick={live ? onTogglePlay : () => setSamplePlaying(v => !v)}
                title={previewPlaying ? '暂停预览' : '播放预览'}>
                {previewPlaying ? (
                  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                    <path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                    <path d="M8 5.4v13.2L19 12z" fill="currentColor" />
                  </svg>
                )}
              </button>
            </div>
            {original || extension
              ? <StagePreview backdrop={backdrop} original={original} extension={extension} live={live} playing={samplePlaying} sample={pvDemo} />
              : <div className="imm-pn-pv-body" style={{ fontFamily: FACE_PREVIEW[text.fontFace] }}>
              <p dir="auto" title={main}
                className="imm-pn-pv-main"
                style={{
                  fontSize: `clamp(15px, min(${main.length > 36 ? 3.4 : 4.6}cqw, 12cqh, 32px) * ${text.fontSize}, 17cqh)`,
                  opacity: text.textOpacity,
                  fontWeight: text.autoWeight ? 550 : 400
                }}>
                {live && preview.line?.text
                  ? <SungText {...preview.line} until={preview.next?.time} />
                  : main}
              </p>
              {!text.subHidden && sub && sub !== main && (
                <p className="imm-pn-pv-sub" dir="auto" title={sub} style={{ opacity: text.subOpacity }}>{sub}</p>
              )}
              {after && after !== main && after !== sub && <p className="imm-pn-pv-next" dir="auto" title={after}>{after}</p>}
            </div>}

          </div>

          <div className="imm-pn-count">
            样式 {order.length}
            <i>{label[current]}</i>
          </div>

          <div className="imm-pn-grid">
            {order.map((k) => (
              <button
                key={k}
                className="imm-pn-tile"
                data-key={k}
                data-on={current === k}
                onClick={() => onPick(k)}
                title={label[k]}
                aria-pressed={current === k}
              >
                <i
                  className="imm-pn-tile-art"
                  data-shot={STYLE_PREVIEW[k] ? 1 : 0}
                  style={
                    STYLE_PREVIEW[k]
                      ? { backgroundImage: `url(${STYLE_PREVIEW[k]})` }
                      : { background: swatch[k] }
                  }
                  aria-hidden="true"
                />
                <span className="imm-pn-tile-label">{label[k]}</span>
              </button>
            ))}
            {/* 随机：每次点都换一档不等于当前 */}
            <button
              className="imm-pn-tile imm-pn-tile-rand"
              onClick={() => {
                const pool = order.filter((k) => k !== current)
                if (!pool.length) return
                onPick(pool[Math.floor(Math.random() * pool.length)])
              }}
              title="随机挑一档"
            >
              <i className="imm-pn-tile-art imm-pn-rand-art" aria-hidden="true">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 8.5h3.4l3.2 7h5.9M4 15.5h3.4l2-4.4" strokeWidth="1.3" fill="none" />
                  <path d="M15.4 6.2 18 8.5l-2.6 2.3M15.4 13.2l2.6 2.3-2.6 2.3" strokeWidth="1.3" fill="none" />
                </svg>
              </i>
              <span className="imm-pn-tile-label">随机</span>
            </button>
          </div>
        </div>

        {/* ---- 右：Folia 的五个页签 + 每档自己的分组 ---- */}
        <div className="imm-pn-style-right">
          <div className="imm-pn-tabs" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.key}
                className="imm-pn-tab"
                data-on={tab === t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="imm-pn-tabbody" key={current + ':' + tab}>
            {tab === 'lyrics' && (
              <div className="imm-presentation">
                <span>歌词显示</span>
                <Seg label="歌词显示" value={tuning.presentation} options={[
                  { key: 'motion', label: '原版动效', hint: '保留这款样式的编排与运镜' },
                  { key: 'sweep', label: '清晰逐字', hint: '保留背景，突出显示当前句，随演唱逐字点亮' },
                  { key: 'line', label: '整句阅读', hint: '突出完整的当前句，轻显前后两句。每款样式单独记忆' }
                ]} onPick={presentation => setTuning({ presentation })} />
              </div>
            )}
            {tab === 'lyrics' && (options || (
              <>
                <div className="anc-options-head">
                  <span>{label[current]}</span>
                  <button type="button" className="imm-pn-mini" onClick={resetStyleValues}>默认</button>
                </div>
                {styleParamSchema.length > 0 && (
                  <FoliumParamFields schema={styleParamSchema} values={styleValues}
                    onChange={(k, v) => patchVisualizer(current, k, v)} />
                )}
                {extras && <div className="imm-pn-group">{extras}</div>}
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">歌词排版</div>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">当前样式字号
                      <i className="imm-pn-row-val">{Math.round(tuning.fontScale * 100)}%</i>
                    </span>
                    <input type="range" aria-label="当前样式字号" min={.8} max={1.4} step={.01} value={tuning.fontScale}
                      onChange={e => setTuning({ fontScale: Number(e.target.value) })} />
                  </div>
                </div>
              </>
            ))}

            {tab === 'bg' && (
              <>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">背景类型</div>
                  <div className="imm-pn-bgm">
                    {IMM_BG_KEYS.map((k) => (
                      <button
                        key={k}
                        className="imm-pn-bgm-card"
                        data-on={bgMode === k}
                        onClick={() => setBgMode(k)}
                        title={IMM_BG_LABEL[k]}
                        aria-pressed={bgMode === k}
                      >
                        {IMM_BG_LABEL[k]}
                      </button>
                    ))}
                  </div>
                </div>
                {(independent || current === 'nebbia') && (
                  <p className="imm-pn-note">
                    {current === 'nebbia'
                      ? '网页和壁纸会直接显示在窗外。使用其他背景时，请在歌词动画中将「窗外」设为「幕布」。'
                      : label[current] + '使用独立画面。所选背景将在滚动歌词和支持换背景的样式中显示。'}
                  </p>
                )}
                {bgMode === 'nomand' && bgTuning.nomandSource === 'cover-derived' && (
                  <p className="imm-pn-note">
                    {bgTuning.nomandFit === 'contain' ? '保留完整封面，边缘颜色延展至整个窗口。' : '按窗口比例铺满，封面边缘可能被裁切。'}
                  </p>
                )}
                {bgMode === 'wallpaper' && (
                  <div className="imm-pn-group">
                    <div className="imm-pn-group-title">
                      {bgTuning.wpLibrary === 'custom' ? '我的图片与视频' : <>
                      壁纸引擎库
                      <i className="imm-pn-group-note">
                        {wp.loading
                          ? '扫描中…'
                          : `共 ${wp.lib?.items.length ?? 0} 张 · ${
                              wp.lib?.engineDir ? '已连接' : '未连接'
                            }`}
                      </i>
                      </>}
                    </div>
                    {bgTuning.wpLibrary === 'we' && <div className="imm-pn-row">
                      <button
                        type="button"
                        className="imm-pn-mini"
                        disabled={wp.loading}
                        onClick={() => wp.reload(true)}
                      >
                        重新扫描
                      </button>
                      {bgTuning.wpMode === 'desktop' && (
                        <span className="imm-pn-hint" title={desktop?.title}>
                          {wp.loading ? '正在读取桌面壁纸…' : desktop ? '跟随桌面 · ' + desktop.title :
                            wp.lib?.items.length ? '未匹配到桌面壁纸，暂时随机播放' : '未读取到桌面壁纸'}
                        </span>
                      )}
                    </div>}
                    {bgMode === 'wallpaper' && bgTuning.wpLibrary === 'we' && bgTuning.wpMode === 'fixed' && (
                      <WallpaperGrid
                        lib={wp.lib}
                        value={bgTuning.wpPickId}
                        onPick={(id) => setBgTuning({ wpPickId: id })}
                      />
                    )}
                    {bgTuning.wpLibrary === 'custom' && (
                      <>
                        <div className="imm-pn-row">
                          <button
                            type="button"
                            className="imm-pn-mini"
                            onClick={() => {
                              setWpErr(null)
                              void window.fn.wallpaper
                                .pickCustom({ startIn: bgTuning.wpCustomId ?? undefined })
                                .then((result: { ok: boolean; path?: string; error?: string }) => {
                                  if (result?.ok && result.path) setBgTuning({ wpCustomId: result.path })
                                  else if (result?.error) setWpErr(result.error)
                                })
                                .catch((error: unknown) => setWpErr(String(error)))
                            }}
                          >
                            选择图片或视频
                          </button>
                          {bgTuning.wpCustomId && (
                            <button
                              type="button"
                              className="imm-pn-mini"
                              onClick={() => {
                                setWpErr(null)
                                void window.fn.wallpaper.customClear().catch(() => setWpErr('无法清除选择，请重试。'))
                                setBgTuning({ wpCustomId: null })
                              }}
                            >
                              清除
                            </button>
                          )}
                          <span className="imm-pn-hint" title={bgTuning.wpCustomId?.split(/[\\/]/).pop()}>
                            {bgTuning.wpCustomId
                              ? (bgTuning.wpCustomId.split(/[\\/]/).pop() ?? '')
                              : '支持常见图片和视频文件'}
                          </span>
                        </div>
                        {wpErr && <p className="imm-pn-note">{wpErr}</p>}
                      </>
                    )}
                  </div>
                )}
                {bgMode === 'url' ? <EmbeddedBackgrounds /> : bgSchema.length > 0 ? (
                  <FoliumParamFields
                    schema={bgSchema}
                    values={bgValues}
                    onChange={(k, v) => setBgTuning({ [k]: v } as Partial<ImmBgTuning>)}
                    renderSecretField={p => (p.key === 'monetUpload' || p.key === 'nomandUpload') &&
                      (bgMode === 'monet' || bgMode === 'nomand') ?
                      <BackgroundPicture key={bgMode} mode={bgMode} hasImage={hasBackgroundImage} /> : null}
                  />
                ) : (
                  <div className="fol-card">
                    <div className="fol-row fol-row-line">
                      <span className="fol-row-label">这一档没有可调参数</span>
                    </div>
                  </div>
                )}
                {groups.some((g) => g.params.some((p) => p.key === 'dark' || p.key === 'vignette')) && (
                  <div className="imm-pn-group">
                    <div className="imm-pn-group-title">这一档的画面</div>
                    {groups.some((g) => g.params.some((p) => p.key === 'dark')) && (
                      <BgParamRow styleKey={current} keyName="dark" label="暗场强度" fallback={0.75} />
                    )}
                    {groups.some((g) => g.params.some((p) => p.key === 'vignette')) && (
                      <BgParamRow styleKey={current} keyName="vignette" label="晕影" fallback={0.35} />
                    )}
                  </div>
                )}
              </>
            )}

            {tab === 'font' && (
              <>
                <p className="imm-pn-note">
                  字体偏好在各款样式间共用。单独调节当前样式，请切换到「歌词动画」。
                </p>
                {current === 'sonnet' && (
                  <p className="imm-pn-note">
                    商籁会根据画面和歌词长度自动计算字号。
                  </p>
                )}
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">预览文本</div>
                  <Seg
                    value={pvDemo}
                    options={[
                      { key: 'poem', label: '月光' },
                      { key: 'sesame', label: '海风' }
                    ]}
                    onPick={(k) => { setPvDemo(k); setLive(false) }}

                  />
                </div>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">字体</div>
                  <Seg
                    value={text.fontFace}
                    options={[
                      { key: 'sans', label: '无衬线' },
                      { key: 'serif', label: '衬线' },
                      { key: 'mono', label: '等宽' },
                      { key: 'custom', label: '自定义字体' }
                    ]}
                    onPick={(k) => setText({ fontFace: k as ImmText['fontFace'] })}
                  />
                  {text.fontFace === 'custom' && (
                    <div className="imm-pn-row" data-stack={1}>
                      <label htmlFor="imm-local-font" className="imm-pn-row-label">已安装的字体名称</label>
                      <input id="imm-local-font" className="imm-pn-font-input" key={text.fontFace}
                        placeholder="例如：微软雅黑" maxLength={80} defaultValue={text.fontFamily} autoComplete="off"
                        onBlur={event => {
                          const fontFamily = event.currentTarget.value.trim() || '微软雅黑'
                          setText({ fontFamily })
                          event.currentTarget.value = usePlayer.getState().immersiveText.fontFamily
                        }}
                        onKeyDown={event => {
                          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur()
                        }} />
                      <p className="imm-pn-note">输入本机字体名称后按回车确认。找不到时使用系统字体。</p>
                    </div>
                  )}
                  {current === 'tune' && <p className="imm-pn-note">调谐的主歌词使用独立像素字体。</p>}
                </div>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">字号</div>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">
                      字号
                      <i className="imm-pn-row-val">{Math.round(text.fontSize * 100)}%</i>
                    </span>
                    <input
                      type="range"
                      min={0.85}
                      max={1.4}
                      step={0.05}
                      value={text.fontSize}
                      onChange={(e) => setText({ fontSize: Number(e.target.value) })}
                      aria-label="字号"
                    />
                  </div>
                  <Seg
                    value={String(text.fontSize)}
                    options={[
                      { key: '0.9', label: '90%' },
                      { key: '1', label: '100%' },
                      { key: '1.1', label: '110%' },
                      { key: '1.25', label: '125%' }
                    ]}
                    onPick={(k) => setText({ fontSize: Number(k) })}
                  />
                  <p className="imm-pn-note">与当前样式的字号设置叠加生效。</p>
                </div>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">字形</div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">自动字重</span>
                    <Toggle on={text.autoWeight} compact onChange={(v) => setText({ autoWeight: v })} />
                  </div>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">
                      整体透明度
                      <i className="imm-pn-row-val">{Math.round(text.textOpacity * 100)}%</i>
                    </span>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={text.textOpacity}
                      onChange={(e) => setText({ textOpacity: Number(e.target.value) })}
                      aria-label="整体透明度"
                    />
                  </div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">这一档的字号和强度</span>
                    <button className="imm-pn-reset" onClick={resetTuning}>
                      恢复默认
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === 'sub' && (
              <>
                <p className="imm-pn-note">
                  {inlineTranslation ? '此样式直接在歌词旁显示翻译。' : '默认保留主画面歌词。如需额外显示译文或下一句，可开启底部字幕。'}
                </p>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">{inlineTranslation ? '翻译' : '底部字幕'}</div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">{inlineTranslation ? '显示译文' : '显示底部字幕'}</span>
                    <Toggle on={inlineTranslation ? !text.subHidden : text.bottomSubtitle} compact
                      onChange={(v) => setText(inlineTranslation ? { subHidden: !v } : { bottomSubtitle: v })} />
                  </div>
                  {!inlineTranslation && text.bottomSubtitle && <>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">底部字幕行数</span>
                    <Seg
                      value={String(text.subRows)}
                      options={[
                        { key: '1', label: '单行' },
                        { key: '2', label: '双行' },
                        { key: '3', label: '三行' }
                      ]}
                      onPick={(k) => setText({ subRows: Number(k) as ImmText['subRows'] })}
                    />
                  </div>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">第一行</span>
                    <Seg
                      value={text.subFirstLine}
                      options={[
                        { key: 'translation', label: '翻译' },
                        { key: 'original', label: '原文' }
                      ]}
                      onPick={(k) => setText({ subFirstLine: k as ImmText['subFirstLine'] })}
                    />
                  </div>
                  {text.subFirstLine === 'translation' && <div className="imm-pn-row">
                    <span className="imm-pn-row-label">没有译文时预览后续歌词</span>
                    <Toggle on={text.subPreviewNext} compact onChange={(v) => setText({ subPreviewNext: v })} />
                  </div>}
                  {text.subRows > 1 && text.subFirstLine === 'original' && <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">第二行</span>
                    <Seg
                      value={text.subSubLine}
                      options={[
                        { key: 'translation', label: '翻译' },
                        { key: 'original', label: '下一句' }
                      ]}
                      onPick={(k) => setText({ subSubLine: k as ImmText['subSubLine'] })}
                    />
                  </div>}
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">
                      字幕透明度
                      <i className="imm-pn-row-val">{Math.round(text.subOpacity * 100)}%</i>
                    </span>
                    <input
                      type="range"
                      min={0.2}
                      max={1}
                      step={0.05}
                      value={text.subOpacity}
                      onChange={(e) => setText({ subOpacity: Number(e.target.value) })}
                      aria-label="字幕透明度"
                    />
                  </div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">字幕背景</span>
                    <Toggle on={text.subBg} compact onChange={(v) => setText({ subBg: v })} />
                  </div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">下一句歌词添加模糊效果</span>
                    <Toggle on={text.subBlur} compact onChange={(v) => setText({ subBlur: v })} />
                  </div>
                  <p className="imm-pn-note">缺少译文时留空，避免重复显示原文。</p>
                  </>}
                </div>

                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">和声字幕</div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">显示和声字幕</span>
                    <Toggle on={text.harmonyShow} compact onChange={(v) => setText({ harmonyShow: v })} />
                  </div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">和声字幕背景</span>
                    <Toggle on={text.harmonyBg} compact onChange={(v) => setText({ harmonyBg: v })} />
                  </div>
                </div>

                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">字幕字体</div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">字幕继承歌词字体</span>
                    <Toggle on={text.subInheritFont} compact onChange={(v) => setText({ subInheritFont: v })} />
                  </div>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">
                      字幕缩放
                      <i className="imm-pn-row-val">{Math.round(text.subScale * 100)}%</i>
                    </span>
                    <input
                      type="range"
                      min={0.85}
                      max={1.4}
                      step={0.05}
                      value={text.subScale}
                      onChange={(e) => setText({ subScale: Number(e.target.value) })}
                      aria-label="字幕缩放"
                    />
                  </div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">字体 / 字幕全部</span>
                    <button className="imm-pn-reset" onClick={resetText}>
                      恢复默认
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === 'global' && (
              <>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">智能动感模式</div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">模式</span>
                    <Seg
                      value={text.beatMode}
                      options={[
                        { key: 'off', label: '关闭' },
                        { key: 'analyzed', label: '只用已分析' },
                        { key: 'on', label: '开启' }
                      ]}
                      onPick={(k) => setText({ beatMode: k as ImmText['beatMode'] })}
                    />
                  </div>
                  <p className="imm-pn-note">
                    选择「开启」后，在本机分析当前歌曲的节拍和频段变化。只用已分析时仅读取缓存。关闭后保留样式原有的频谱动画。
                  </p>
                </div>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">渲染质量</div>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">分辨率</span>
                    <Seg value={String(text.renderScale)}
                      options={[{key: 'hd', label: '高清'}, ...[.5, .75, 1, 1.5, 2].map((scale) => ({ key: String(scale), label: scale * 100 + '%' }))]}
                      onPick={k => setText({ renderScale: k === 'hd' ? 'hd' : Number(k) as ImmText['renderScale'] })} />
                  </div>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">卡顿时自动降低特效</span>
                    <Toggle on={text.autoQuality} compact onChange={v => setText({ autoQuality: v })} />
                  </div>
                  <p className="imm-pn-note">
                    {text.autoQuality ? LEVEL_LABELS[quality.level] : '固定画质'} · 全局倍率 {quality.scale * 100}%
                    {quality.fps > 0 ? ` · 最近 ${quality.fps} 帧／秒` : ''}
                  </p>
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">抗锯齿</span>
                    <Seg value={text.antialias}
                      options={[{ key: 'auto', label: '自动' }, { key: 'on', label: '开启' }, { key: 'off', label: '关闭' }]}
                      onPick={k => setText({ antialias: k as ImmText['antialias'] })} />
                  </div>
                  <p className="imm-pn-note">高清模式根据窗口和屏幕像素选择倍率。持续卡顿时先精简装饰，再按需降低画布分辨率。流畅后逐步恢复，保留每款样式的设置。</p>
                </div>
                <div className="imm-pn-group">
                  <div className="imm-pn-group-title">画面 · 当前档</div>
                  <div className="imm-pn-row" data-stack={1}>
                    <span className="imm-pn-row-label">
                      强度（当前档）
                      <i className="imm-pn-row-val">{tuning.intensity.toFixed(2)} 倍</i>
                    </span>
                    <input
                      type="range"
                      min={0.4}
                      max={2}
                      step={0.01}
                      value={tuning.intensity}
                      onChange={(e) => setTuning({ intensity: Number(e.target.value) })}
                      aria-label="强度"
                    />
                  </div>
                  <p className="imm-pn-note">
                    每款样式单独保存，切换后会保留你调好的强度。
                  </p>
                </div>
              </>
            )}

            {tab === 'def' && (
              <>
                {options}
                <div className="imm-pn-group">
                  <div className="imm-pn-row">
                    <span className="imm-pn-row-label">{label[current]} · {original ? '显示与排版' : '动画与排版'}</span>
                    <button className="imm-pn-reset" onClick={original ? resetTuning : resetStyleValues}>恢复默认</button>
                  </div>
                  <p className="imm-pn-note">只重置当前样式，保留其他样式和全局设置。</p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </PanelShell>
  )
}

/** 图三底部那一行：迷字旋转 / 排版模式 / 呼吸浮动 / 单词间距 / 防文字重叠 */
export function LyricParams({
  opts,
  onChange
}: {
  opts: ImmLyricOpts
  onChange: (patch: Partial<ImmLyricOpts>) => void
}): React.JSX.Element {
  return (
    <div className="imm-pn-lyric">
      <div className="imm-pn-lyric-item">
        <span>迷字旋转</span>
        <Toggle
          compact
          on={opts.enableWordRotation}
          onChange={(v) => onChange({ enableWordRotation: v })}
        />
      </div>
      <div className="imm-pn-lyric-item">
        <span>旧排版模式</span>
        <Toggle
          compact
          on={opts.useLegacyLayout}
          onChange={(v) => onChange({ useLegacyLayout: v })}
        />
      </div>
      <label className="imm-pn-lyric-item">
        <span>
          呼吸浮动 <em>{opts.breathingFloatMultiplier.toFixed(2)}×</em>
        </span>
        <input
          type="range"
          min={0}
          max={2}
          step={0.05}
          value={opts.breathingFloatMultiplier}
          onChange={(e) => onChange({ breathingFloatMultiplier: Number(e.target.value) })}
        />
      </label>
      <label className="imm-pn-lyric-item">
        <span>
          单词间距 <em>{opts.wordSpacing.toFixed(2)}×</em>
        </span>
        <input
          type="range"
          min={0}
          max={2}
          step={0.05}
          value={opts.wordSpacing}
          onChange={(e) => onChange({ wordSpacing: Number(e.target.value) })}
        />
      </label>
      <div className="imm-pn-lyric-item">
        <span>防文字重叠</span>
        <Toggle compact on={opts.avoidOverlap} onChange={(v) => onChange({ avoidOverlap: v })} />
      </div>
    </div>
  )
}
