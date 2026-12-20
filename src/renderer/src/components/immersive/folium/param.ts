/**
 * Folium 参数模型（v2.10.89）
 *
 * 与 Folia 的 `FoliumParamFields-B3_pvHxr.js` 一一对应：一个参数就是一条声明，
 * 面板不认识"某档第 3 个滑杆是什么"，只认 type / min / max / group / options。
 * 加一个参数 = schema 里加一行；加一档 = 交一份 schema。
 *
 * 类型只有 5 种（和 Folia 完全一样）：number / text / boolean / select / color。
 */
export type FoliumParamType = 'number' | 'text' | 'boolean' | 'select' | 'color'

export interface FoliumParamOption {
  value: string
  label: string
}

export interface FoliumParam {
  key: string
  label: string
  description?: string
  type: FoliumParamType
  min?: number
  max?: number
  step?: number
  defaultValue?: number | string | boolean
  options?: FoliumParamOption[]
  /** 分组标题；同一档里相同的 group 归到一块，空 = 无标题组 */
  group?: string
  /** 需要单独处理的敏感项（Folia 用 renderSecretField 替换默认渲染） */
  secret?: boolean
  /** 文本占位 */
  placeholder?: string

  /* ---- Anc 侧扩展（Folia 没有，但正是这层让参数真的落到画面上） ---- */
  /** 接到哪个 CSS 变量（不含 --）。DOM 渲染层靠这个把参数变成真效果 */
  cssVar?: string
  /** 填了 = 本机这一层还没有对应的渲染能力，面板照列但置灰并显示原因 */
  inert?: string
  /**
   * 条件显示：只有当 `values[key]` 等于 equals（或 equals 省略时取真值）才渲染。
   * 对应 Folia 面板里的 `n.effect===`dithering`&&<Ao/>` —— 切效果只显示该效果的细分项。
   */
  when?: { key: string; equals?: string | boolean }
  /**
   * select 的图案预览（Folia 的 `picture:Bo`）：给了就把下拉渲染成 3 列图案卡。
   * 键是 option 的 value，值是 CSS 声明（直接铺在卡片上）。
   */
  pictures?: Record<string, Record<string, string>>
  /** 图案卡列数（Folia 的 `columns:3`），默认 3 */
  pictureColumns?: number
}

export type FoliumValues = Record<string, number | string | boolean>

/** 一个参数在没被改过时的值：Folia 的 `a(param, value)` 同义 */
export function fallbackValue(p: FoliumParam): number | string | boolean {
  if (p.defaultValue !== undefined) return p.defaultValue
  if (p.type === 'number') return p.min ?? 0
  if (p.type === 'boolean') return false
  if (p.type === 'select') return p.options?.[0]?.value ?? ''
  if (p.type === 'color') return '#ffffff'
  return ''
}

function clampNumber(p: FoliumParam, v: number): number {
  const min = p.min ?? -Infinity
  const max = p.max ?? Infinity
  return Math.min(max, Math.max(min, v))
}

/** 单个值按声明归一化：类型不对、越界、select 不在选项里，一律退回默认值 */
export function coerceValue(p: FoliumParam, raw: unknown): number | string | boolean {
  switch (p.type) {
    case 'number': {
      const n = typeof raw === 'number' ? raw : Number(raw)
      return Number.isFinite(n) ? clampNumber(p, n) : (fallbackValue(p) as number)
    }
    case 'boolean':
      return typeof raw === 'boolean' ? raw : raw === 'true'
    case 'select': {
      const s = String(raw ?? '')
      return (p.options ?? []).some((o) => o.value === s) ? s : (fallbackValue(p) as string)
    }
    case 'color': {
      const s = String(raw ?? '').trim()
      const body = s.startsWith('#') ? s.slice(1) : s
      return /^[0-9a-fA-F]{6}$/.test(body) ? `#${body.toLowerCase()}` : (fallbackValue(p) as string)
    }
    default:
      return typeof raw === 'string' ? raw : String(raw ?? '')
  }
}

/**
 * 整表归一化（Folia 的 `t(schema, values)`）：返回一份只有 schema 里声明过的键的对象，
 * 缺的补默认值。面板与渲染层都读这一份，避免"某个键 undefined 就崩"。
 */
export function normalizeValues(
  schema: FoliumParam[],
  values: FoliumValues | null | undefined,
  allowSecret = true
): FoliumValues {
  const out: FoliumValues = {}
  for (const p of schema) {
    const skip = !allowSecret && p.secret
    if (skip) continue
    out[p.key] = values && p.key in values ? coerceValue(p, values[p.key]) : fallbackValue(p)
  }
  return out
}

/**
 * 求差（Folia 的 `r(schema, patch)`）：只把真正变了的键挑出来写回，
 * 不动其它档、不触发无意义的落盘。
 */
export function diffValues(schema: FoliumParam[], patch: FoliumValues | null | undefined): FoliumValues {
  if (!patch) return {}
  const out: FoliumValues = {}
  for (const p of schema) {
    if (!(p.key in patch)) continue
    out[p.key] = coerceValue(p, patch[p.key])
  }
  return out
}

/** 按 group 切成渲染用的块（Folia 的 `g(params, language)`） */
export interface FoliumParamGroup {
  title: string | null
  params: FoliumParam[]
}

export function groupParams(schema: FoliumParam[]): FoliumParamGroup[] {
  const out: FoliumParamGroup[] = []
  const index = new Map<string | null, FoliumParamGroup>()
  for (const p of schema) {
    const title = p.group ?? null
    let g = index.get(title)
    if (!g) {
      g = { title, params: [] }
      index.set(title, g)
      out.push(g)
    }
    g.params.push(p)
  }
  return out
}

/** 数值显示：整数 0 位、滑块按步长决定小数位（Folia 的 `s(v)` 同义） */
export function formatValue(p: FoliumParam, v: number | string | boolean): string {
  if (typeof v === 'number') {
    const step = p.step ?? 0.01
    const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2
    return Number.isFinite(v) ? v.toFixed(digits) : '—'
  }
  if (typeof v === 'boolean') return v ? '开' : '关'
  return String(v)
}
