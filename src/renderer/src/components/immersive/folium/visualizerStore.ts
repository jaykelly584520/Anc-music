/**
 * 档位参数的作用域入口（v2.10.90）
 *
 * 把「某一档的参数表」和「paramStore 里的那一份值」绑在一起：
 *   面板读到的是它，渲染层读到的也是它，落盘键是 Folia 的 `folia_folium_params_v1`。
 *
 * 为什么不经 store.config.json：档位参数天然高频（拖滑杆），塞进 config 会带着整份
 * 设置反复落盘；paramStore 按 scope 隔离并 250ms 防抖，换档互不干扰。
 */
import { useCallback, useMemo } from 'react'
import { useSyncExternalStore } from 'react'
import { fallbackValue, type FoliumValues } from './param'
import { createParamScope, resetScope, useFoliumValues, type FoliumParamScope } from './paramStore'
import { FOLIA_VISUALIZER_SCHEMAS, visualizerSchema } from './visualizerSchemas'

const scopes = new Map<string, FoliumParamScope>()

/**
 * 参数默认值改过的档位 → 换 scope 版本（v2.10.186）
 *
 * 为什么不是「逐键迁移」：逐键迁移只能在用户盘里的值恰好等于旧默认时命中，
 * 而真正的坑是**旧默认本身被当成用户设置**活了下来，且渲染层一旦落过一次盘，
 * 内存里的旧 byScope 会把刚迁移的值再覆盖回去 —— 实测点了两次都迁不动。
 * 直接换 scope 键（`visualizer:machi` → `visualizer:machi.v2`）最干脆：
 * 旧盘整份作废、这一档回到出厂默认，用户不需要做任何事。
 *
 *   · machi：aperture 旧默认是数字 2，runtime 按 `8/f` 算弥散，f/2 是 4 倍模糊，
 *     便利店 / 车站 / 九龙 三个舞台一起糊成一片。
 *   · claddagh：ellipseTiltDeg / radiusScale / focusScaleRatio 被开发期探测
 *     脚本写成 0 / 1.5 / 1.4，回环永远贴着中线不动。
 */
const SCOPE_REV: Record<string, number> = { machi: 2, claddagh: 2 }

export function visualizerScope(mode: string): FoliumParamScope {
  const rev = SCOPE_REV[mode]
  const key = `visualizer:${mode}` + (rev ? `.v${rev}` : '')
  const hit = scopes.get(key)
  if (hit) return hit
  const made = createParamScope(key, visualizerSchema(mode))
  scopes.set(key, made)
  return made
}

/**
 * 启动即把全部档位建起来（v2.10.186）：顺手清掉升版本那一档的旧键，
 * 这样即使用户从没打开过车站，装完启动画面也不再是糊的。
 */
for (const mode of Object.keys(FOLIA_VISUALIZER_SCHEMAS)) {
  try {
    if (SCOPE_REV[mode]) resetScope(`visualizer:${mode}`)
    visualizerScope(mode)
  } catch {
    /* 单档 schema 异常不该拖垮整个启动 */
  }
}

/**
 * React 读：当前档的一份完整值（schema 默认值 + 用户改过的）。
 *
 * 补默认值是必须的：paramStore 里只存「用户动过的键」，没动过就是空的；
 * 渲染层要把每个键写成 CSS 变量（--fp-*），靠的就是这里给出的完整表。
 */
export function useVisualizerValues(mode: string): FoliumValues {
  const scope = useMemo(() => visualizerScope(mode), [mode])
  const raw = useFoliumValues(scope)
  return useMemo(() => {
    const schema = visualizerSchema(mode)
    const out: FoliumValues = {}
    for (const p of schema) {
      const v = raw[p.key]
      out[p.key] = v === undefined ? fallbackValue(p) : v
    }
    return out
  }, [raw, mode])
}

/** 写一个键（面板用） */
export function patchVisualizer(mode: string, key: string, value: number | string | boolean): void {
  visualizerScope(mode).set({ [key]: value })
}

/**
 * 只订一个键（v2.10.120）：Immersive 那种大组件不该为了「雾笺有没有选幕布」这种单一判断
 * 去订整份参数表 —— 订整份时任何一个滑杆动一下它都会重渲染。这里快照返回的是原始值，
 * 别的键变了 React 拿到同一个字符串/数字会直接跳过渲染。
 */
export function useVisualizerValue(
  mode: string,
  key: string
): number | string | boolean {
  const scope = useMemo(() => visualizerScope(mode), [mode])
  const fallback = useMemo(() => {
    const hit = visualizerSchema(mode).find((p) => p.key === key)
    return hit ? fallbackValue(hit) : ''
  }, [mode, key])
  const subscribe = useCallback((cb: () => void) => scope.onChange(cb), [scope])
  const snapshot = useCallback(() => {
    const v = scope.get()[key]
    return v === undefined ? fallback : v
  }, [scope, key, fallback])
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

/** 整档恢复默认（面板「默认」按钮用） */
export function resetVisualizer(mode: string): void {
  visualizerScope(mode).reset()
}

/** 取一个数值键，带兜底（渲染层用，避免每处都写 ??） */
export function numOf(values: FoliumValues, key: string, fallback: number): number {
  const v = values[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

/** 取一个布尔键 */
export function boolOf(values: FoliumValues, key: string, fallback: boolean): boolean {
  const v = values[key]
  return typeof v === 'boolean' ? v : fallback
}
