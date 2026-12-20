/**
 * Folium 参数作用域存储（v2.10.89）
 *
 * 逐条搬自 Folia 的 `paramStore-B3iHHp7R.js`：
 *   · 落盘键 `folia_folium_params_v1`，结构是 { byScope: { [scope]: values } }
 *   · 每档一个 scope（cadenza / monet / latent / nomand…），改一档不污染别的档
 *   · 写盘 250ms 防抖，pagehide / visibilitychange 时强制冲刷
 *   · secret 键：一旦某档声明了 secret 参数，该键从存储里剔除，不进 localStorage
 *   · `createParamScope(scope, schema)` → { schema, get(), set(patch), reset(), onChange(cb) }
 *     get() 用 schema 归一化并缓存 frozen 对象，set() 先求差再写
 *
 * 为什么不用全局 config.json：Folia 把"档位参数"和"应用设置"分开放。
 * 档位参数天然高频（拖滑杆），塞进 settings 会带着整个 config 反复落盘；
 * 放 localStorage 又天然按 scope 隔离，换档互不干扰。
 */
import { useCallback, useSyncExternalStore } from 'react'
import {
  type FoliumParam,
  type FoliumValues,
  diffValues,
  normalizeValues
} from './param'

const STORAGE_KEY = 'folia_folium_params_v1'
const DEBOUNCE_MS = 250

type ByScope = Record<string, FoliumValues>

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/** 读盘：只保留"看起来是一份 values"的 scope */
function readStorage(): ByScope {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown
    if (!isPlainObject(raw)) return {}
    return Object.fromEntries(
      Object.entries(raw).filter(([, v]) => isPlainObject(v)) as [string, FoliumValues][]
    )
  } catch {
    return {}
  }
}

let byScope: ByScope = readStorage()
let timer: ReturnType<typeof setTimeout> | null = null
let pending: ByScope | null = null
let persistEnabled = true

const listeners = new Map<string, Set<() => void>>()
/** scope → 被排除的 secret 键 */
const secretKeys = new Map<string, Set<string>>()

function flush(): void {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  const next = pending
  pending = null
  if (!next || !persistEnabled) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* 配额满 / 隐私模式：这一版不落盘，内存里仍然生效 */
  }
}

function schedule(next: ByScope): void {
  if (!persistEnabled) return
  pending = next
  if (timer === null) timer = setTimeout(flush, DEBOUNCE_MS)
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
}

function stripSecret(scope: string, values: FoliumValues): FoliumValues {
  const excluded = secretKeys.get(scope)
  if (!excluded || excluded.size === 0) return values
  const changed = Object.keys(values).some((k) => excluded.has(k))
  if (!changed) return values
  return Object.fromEntries(Object.entries(values).filter(([k]) => !excluded.has(k))) as FoliumValues
}

function emit(scope: string): void {
  const set = listeners.get(scope)
  if (!set) return
  for (const cb of set) {
    try {
      cb()
    } catch {
      /* 单个订阅者出错不影响别人 */
    }
  }
}

/* ------------------------------------------------------------------ *
 * 对外读写
 * ------------------------------------------------------------------ */

export function getScopeValues(scope: string): FoliumValues | undefined {
  return byScope[scope]
}

export function setScopeValues(scope: string, patch: FoliumValues): void {
  if (Object.keys(patch).length === 0) return
  const current = byScope[scope] ?? {}
  const merged = stripSecret(scope, { ...current, ...patch })
  const next: ByScope = { ...byScope, [scope]: merged }
  byScope = next
  schedule(next)
  emit(scope)
}

export function resetScope(scope: string): void {
  if (!(scope in byScope)) return
  const next: ByScope = { ...byScope }
  delete next[scope]
  byScope = next
  schedule(next)
  emit(scope)
}

export function subscribeScope(scope: string, cb: () => void): () => void {
  let set = listeners.get(scope)
  if (!set) {
    set = new Set()
    listeners.set(scope, set)
  }
  set.add(cb)
  return () => {
    set.delete(cb)
  }
}

/** 把整份存储换掉（用于备份恢复；Folia 的 `replaceAll`） */
export function replaceAllStorage(raw: unknown): void {
  const base = isPlainObject(raw) ? raw : {}
  const cleaned = Object.fromEntries(
    Object.entries(base).filter(([, v]) => isPlainObject(v)) as [string, FoliumValues][]
  )
  byScope = cleaned
  schedule(cleaned)
  for (const scope of listeners.keys()) emit(scope)
}

/** secret 键登记：声明了这一档哪些键不能进存储（Folia 的 `excludeSecretKeys`） */
export function excludeSecretKeys(scope: string, keys: string[]): void {
  if (keys.length === 0) return
  const set = secretKeys.get(scope) ?? new Set<string>()
  for (const k of keys) set.add(k)
  secretKeys.set(scope, set)
  const current = byScope[scope]
  if (!current) return
  const next = stripSecret(scope, current)
  if (next === current) return
  byScope = { ...byScope, [scope]: next }
  schedule(byScope)
  emit(scope)
}

/** 临时关掉落盘（面板预览那种"改了不想留"的场景用） */
export function setPersistEnabled(on: boolean): void {
  persistEnabled = on
  if (!on && timer !== null) {
    clearTimeout(timer)
    timer = null
  }
}

export function flushParams(): void {
  flush()
}

/* ------------------------------------------------------------------ *
 * scope 句柄：一档一份
 * ------------------------------------------------------------------ */

export interface FoliumParamScope {
  scope: string
  schema: FoliumParam[]
  /** 当前值（已归一化，frozen 缓存） */
  get: () => FoliumValues
  /** 写回（只写变了的键） */
  set: (patch: FoliumValues) => void
  /** 整档恢复默认 */
  reset: () => void
  /** 订阅变化 */
  onChange: (cb: () => void) => () => void
}

const scopeCache = new Map<string, FoliumParamScope>()

/**
 * 历史默认值迁移（v2.10.185）
 *
 * schema 的默认值改过之后，用户盘里残留的旧默认会一直压住新默认 ——
 * 表现就是「代码改了、画面没变」。这类事已经真实发生过两次：
 *   · machi 的 aperture 旧默认是数字 2，runtime 按 `8/f` 算景深系数，
 *     f/2 得 4 倍弥散圆，便利店 / 车站 / 九龙 三个舞台一起糊成一片；
 *   · claddagh 的 ellipseTiltDeg/radiusScale/focusScaleRatio 被开发期探测
 *     脚本写成 0 / 1.5 / 1.4，于是回环永远是一条贴中线的水平线。
 *
 * 规则是 [key, 旧值, 新值] 单向迁移：只有盘里的值**正好等于旧默认**、
 * 且 schema 现在确实以新值为默认时才改写，用户自己调过的值不动。
 */
const DEFAULT_MIGRATIONS: Record<string, Array<[string, unknown, unknown]>> = {
  'visualizer:machi': [
    ['aperture', 2, '8'],
    ['aperture', '2', '8'],
    ['scene', 'store', 'auto']
  ],
  'visualizer:claddagh': [
    ['ellipseTiltDeg', 0, 45],
    ['radiusScale', 1.5, 1],
    ['focusScaleRatio', 1.4, 0.65]
  ]
}

function migrateLegacyDefaults(scope: string, schema: FoliumParam[]): void {
  const rules = DEFAULT_MIGRATIONS[scope]
  const current = byScope[scope]
  if (!rules || !current) return
  const patch: FoliumValues = {}
  for (const [key, from, to] of rules) {
    if (!(key in current)) continue
    if (String(current[key]) !== String(from)) continue
    const field = schema.find((p) => p.key === key)
    /* 只有 schema 当前真的以 to 为默认，才动用户盘里的值，防止表写错误伤 */
    if (!field || String(field.defaultValue ?? '') !== String(to)) continue
    patch[key] = to as number | string | boolean
  }
  if (Object.keys(patch).length === 0) return
  setScopeValues(scope, patch)
}

export function createParamScope(scope: string, schema: FoliumParam[]): FoliumParamScope {
  const hit = scopeCache.get(scope)
  if (hit) return hit

  excludeSecretKeys(scope, schema.filter((p) => p.secret).map((p) => p.key))
  migrateLegacyDefaults(scope, schema)

  let cachedRaw: FoliumValues | undefined
  let cachedOut: FoliumValues = Object.freeze(normalizeValues(schema, byScope[scope])) as FoliumValues

  const handle: FoliumParamScope = {
    scope,
    schema,
    get: () => {
      const raw = byScope[scope]
      if (raw !== cachedRaw) {
        cachedRaw = raw
        cachedOut = Object.freeze(normalizeValues(schema, raw)) as FoliumValues
      }
      return cachedOut
    },
    set: (patch) => {
      const diff = diffValues(schema, patch)
      if (Object.keys(diff).length === 0) return
      setScopeValues(scope, diff)
    },
    reset: () => {
      resetScope(scope)
      emit(scope)
    },
    onChange: (cb) => subscribeScope(scope, cb)
  }

  subscribeScope(scope, () => {
    cachedRaw = undefined
  })
  scopeCache.set(scope, handle)
  return handle
}

/**
 * React 侧读取：组件拿到的永远是归一化后的一份值，
 * 拖滑杆时同一帧内多次 set 也只触发一次重渲染（走 localStorage 之外的订阅）。
 */
export function useFoliumValues(scope: FoliumParamScope): FoliumValues {
  const subscribe = useCallback((cb: () => void) => scope.onChange(cb), [scope])
  const snapshot = useCallback(() => scope.get(), [scope])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}
