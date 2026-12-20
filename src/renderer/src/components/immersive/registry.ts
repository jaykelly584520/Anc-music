import type { ImmSpaceDef, ImmStyleDef } from './types'
import type { ImmSpaceKey, ImmStyleKey } from '../../store'
import { STYLE_SWATCH as SWATCH } from '../immSwatch'

/**
 * 注册表（v2.10.89）：对齐 Folia 的 `Visualizer<Name>-*.js` —— 主包只留 meta，
 * 每档的组件（Deco / Scene / rootClass / lyric / tuning）单独一个 chunk，用到才 import。
 *
 * Folia 的 registry 里每档也是这样：def 上是 `render: Q.lazy(() => import('./VisualizerSonnet-*.js'))`。
 * Anc 把它拆成两层：
 *   STYLE_ORDER / STYLE_LABEL / STYLE_SWATCH / STYLE_META  ← 同步，样式墙 18 格首帧就要画
 *   loadStyle(key)                                        ← 异步，每档一个 chunk
 *
 * 加第 19 档：MANIFEST 加一行 + 丢一个 styles/<key>.tsx，壳不用动。
 *
 * 中文名与 order（v2.10.89 纠偏）：上一版把中文名整体串了一档 ——
 * cadenza 被叫成"流光"、diorama 被叫成"心象"、cappella 被叫成"云阶"、
 * partita 被叫成"倾诉"、tilt 被叫成"镜台"、claddagh 被叫成"群唱"。
 * 这一版逐条核对 Folia 的 i18n（`visualizer-*` 键），恢复权威对应：
 *   classic=流光 / cadenza=心象 / partita=云阶 / fume=浮名 / claddagh=回环 /
 *   cappella=群唱 / tilt=倾诉 / monet=莫奈 / pendolo=时计 / sonnet=商籁 /
 *   diorama=镜台 / tempera=凝彩 / lumiere=绘光 / nebbia=雾笺 / hanabi=花火 /
 *   machi=町景 / still=静止
 * order 也照 Folia 的注册顺序（10/20/25/26/27/29/40/50/60/70/80/90/100/110/120/130）。
 * lattice / bravais 是 Anc 自己的两档（Folia 的 18 档里没有），排在末尾，名字不占 Folia 的字。
 */
interface StyleManifestRow {
  key: ImmStyleKey
  label: string
  order: number
}

const MANIFEST: StyleManifestRow[] = [
  { key: 'tune', label: '调谐', order: 5 },
  { key: 'sonnet', label: '商籁', order: 10 },
  { key: 'tempera', label: '凝彩', order: 20 },
  { key: 'lumiere', label: '绘光', order: 25 },
  { key: 'hanabi', label: '花火', order: 26 },
  { key: 'machi', label: '町景', order: 27 },
  { key: 'nebbia', label: '雾笺', order: 29 },
  { key: 'metaphor', label: '隐喻', order: 29.5 },
  { key: 'cadenza', label: '心象', order: 40 },
  { key: 'partita', label: '云阶', order: 50 },
  { key: 'fume', label: '浮名', order: 60 },
  { key: 'tilt', label: '倾诉', order: 70 },
  { key: 'claddagh', label: '回环', order: 80 },
  { key: 'monet', label: '莫奈', order: 90 },
  { key: 'pendolo', label: '时计', order: 100 },
  { key: 'cappella', label: '群唱', order: 110 },
  { key: 'diorama', label: '镜台', order: 120 },
  { key: 'still', label: '静止', order: 130 },
  { key: 'classic', label: '流光', order: 135 },
  { key: 'bravais', label: '无尽磁贴', order: 140 },
  /* 第 19 档：Folia 官方 mod `visualizer52hz@1.0.1` 原样接入（自己一套 PixiJS，
     不是 Folia runtime 桥接）。label 照 mod 自己的名字，没有中文译名。 */
  { key: 'rings', label: '年轮', order: 150 },
  /* 第 20 档：Folia 官方示例 mod `sample-aurora-visualizer@1.0.1`，
     纯 DOM 逐字虹光扫过（不带 PixiJS），label 取清单里的中文名「虹光」 */
  { key: 'aurora', label: '虹光', order: 160 }
]

/** 非 eager：每档一个独立 chunk（对应 Folia 的 Visualizer<Name>-*.js） */
const styleLoaders = import.meta.glob<{ default: ImmStyleDef }>('./styles/*.tsx')

export const STYLE_ORDER: ImmStyleKey[] = MANIFEST.map((r) => r.key)

export const STYLE_LABEL: Record<ImmStyleKey, string> = Object.fromEntries(
  MANIFEST.map((r) => [r.key, r.label])
) as Record<ImmStyleKey, string>

export const STYLE_SWATCH: Record<ImmStyleKey, string> = Object.fromEntries(
  MANIFEST.map((r) => [r.key, SWATCH[r.key] ?? 'linear-gradient(160deg,#12121a,#1d1d28)'])
) as Record<ImmStyleKey, string>

export const STYLE_META: Record<ImmStyleKey, { label: string; order: number }> = Object.fromEntries(
  MANIFEST.map((r) => [r.key, { label: r.label, order: r.order }])
) as Record<ImmStyleKey, { label: string; order: number }>

/** 一档还没加载时的骨架：只有 meta 能同步拿到，Deco / Scene / lyric 由 chunk 补上 */
function stub(key: ImmStyleKey): ImmStyleDef {
  const row = STYLE_META[key] ?? STYLE_META.sonnet
  return {
    key,
    label: row.label,
    order: row.order,
    swatch: STYLE_SWATCH[key]
  } as ImmStyleDef
}

export function styleDef(key: ImmStyleKey): ImmStyleDef {
  return stub(key)
}

/**
 * 把一档的 chunk 取回来。同一档重复调用走模块缓存，不会重复下载。
 * 文件缺失（比如 key 写错）就退回骨架，不抛错 —— 全屏层不能因为一档崩掉。
 */
export async function loadStyle(key: ImmStyleKey): Promise<ImmStyleDef> {
  const fn = styleLoaders[`./styles/${key}.tsx`]
  if (!fn) return stub(key)
  try {
    const mod = await fn()
    const def = mod.default
    return def && def.key ? def : stub(key)
  } catch {
    return stub(key)
  }
}

/* ------------------------------------------------------------------ *
 * 第二个维度：空间场景（v2.10.77）
 *
 * 全屏 = 空间 × 样式。scenes/ 下每个文件是一个空间（影院 / 无空间 / 以后的看板…），
 * 样式仍放在 styles/ 里。两个注册表互不相干，壳把它们拼在一起：
 *   space.Shell( def.Scene 或通用舞台 )
 * 场景只有 2 个文件，保持 eager（拆它们省不到体积，还会让首帧缺放映厅）。
 * ------------------------------------------------------------------ */
const spaceModules = import.meta.glob<{ default: ImmSpaceDef }>('./scenes/*.tsx', { eager: true })

export const SPACES: ImmSpaceDef[] = Object.values(spaceModules)
  .map((m) => m.default)
  .filter((d): d is ImmSpaceDef => Boolean(d && d.key))
  .sort((a, b) => a.order - b.order)

export const SPACE_MAP: Record<string, ImmSpaceDef> = Object.fromEntries(SPACES.map((d) => [d.key, d]))

export const SPACE_ORDER: ImmSpaceKey[] = SPACES.map((d) => d.key)

export const SPACE_LABEL: Record<ImmSpaceKey, string> = Object.fromEntries(
  SPACES.map((d) => [d.key, d.label])
) as Record<ImmSpaceKey, string>

export const SPACE_SWATCH: Record<ImmSpaceKey, string> = Object.fromEntries(
  SPACES.map((d) => [d.key, d.swatch ?? 'linear-gradient(160deg,#1a1013,#0b0709)'])
) as Record<ImmSpaceKey, string>

export function spaceDef(key: ImmSpaceKey): ImmSpaceDef {
  return SPACE_MAP[key] ?? SPACES[0]
}
