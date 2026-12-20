/**
 * 样式参数的 Folium 桥（v2.10.89）
 *
 * 把"每档一份 StyleGroup[]"接进 Folium 的声明式渲染：
 *   styleSchema(key)  → FoliumParam[]（带 group，面板按它渲染两列栅格）
 *   mergeStyleValues  → store 里的 user 值 + schema 默认值，合成一份可渲染的 values
 *   writeStyleParam   → 写回 store（`<style>.<param>`），Immersive 的 paramVars 立刻拿到
 *
 * 为什么值还留在 store：Anc 的参数走主进程 config.json（`immersiveParams`），
 * 换机器/换 userData 也带着走；Folia 用 localStorage。通道不同不影响面板同构，
 * 这一层只负责"声明式渲染 ↔ 现有值通道"的对接。
 */
import type { ImmStyleKey } from '../../../store'
import { type FoliumParam, type FoliumValues } from './param'
import { schemaFromGroups } from './adapt'
import { paramsOf } from '../styleParams'

const schemaCache = new Map<ImmStyleKey, FoliumParam[]>()

export function styleSchema(key: ImmStyleKey): FoliumParam[] {
  const hit = schemaCache.get(key)
  if (hit) return hit
  const built = schemaFromGroups(paramsOf(key))
  schemaCache.set(key, built)
  return built
}

/** store 的扁平参数表（`<style>.<param>` → 值） */
export type RawParamMap = Record<string, number | string | boolean>

export function mergeStyleValues(key: ImmStyleKey, raw: RawParamMap): FoliumValues {
  const schema = styleSchema(key)
  const out: FoliumValues = {}
  for (const p of schema) {
    const v = raw[`${key}.${p.key}`]
    out[p.key] = v === undefined ? (p.defaultValue ?? '') : v
  }
  return out
}

/** 一档里有参数被改动过吗（决定"默认"按钮是否可点） */
export function hasCustomStyleValues(key: ImmStyleKey, raw: RawParamMap): boolean {
  return styleSchema(key).some((p) => raw[`${key}.${p.key}`] !== undefined)
}
