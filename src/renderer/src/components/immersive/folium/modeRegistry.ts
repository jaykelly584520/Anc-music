/**
 * Folium 模式注册器（v2.10.89）
 *
 * 对应 Folia `registry-CKgdvLfB.js` 里那一串 `Et({ mode, defaults, settingsKey, settingsSetterKey,
 * settingsResetterKey, storage:{ key, olderKeys, read, merge, reset, resetNotice }, apply })`。
 *
 * 一个 pattern 就是一段可序列化的声明：
 *   mode      —— 档名（cadenza / monet / latent / nomand / sora…）
 *   defaults  —— 这一档参数的默认值（真值，照 Folia）
 *   storage   —— 落在 localStorage 的哪个键、怎么读、怎么合并、怎么重置
 *   read      —— 归一化：脏数据/老版本字段在这里被洗成合法值（Folia 的 `co` / `go` / `yo`）
 *   apply     —— 把这一档的 tuning 塞回全局设置（Anc 没有全局 settings，保留给需要时用）
 *
 * 好处：加一档只写一份 spec；每一档的脏数据兜底、老键迁移、重置提示都在这份 spec 里，
 * 不需要再在面板里写 if (mode === 'monet')。
 */
import { useCallback, useSyncExternalStore } from 'react'

export interface ModeStorageSpec<T> {
  /** localStorage 键（照 Folia 的 key 命名：<mode>_tuning / <mode>_background_tuning） */
  key: string
  /** 老版本的键，读到就迁过来并删掉 */
  olderKeys?: string[]
  /** 读 + 归一化（缺字段补默认、越界夹回、非法枚举退回默认） */
  read: (raw: unknown, defaults: T) => T
  /** 合并：面板改一个键时怎么叠到当前值上 */
  merge: (current: T, patch: Partial<T>, defaults: T) => T
  /** 重置时保留哪些字段（Folia 的 `reset:(value, defaults)=>({...value, render:defaults.render})`） */
  reset?: (current: T, defaults: T) => T
  /** 重置后的提示文案键（Anc 直接显示这句中文） */
  resetNotice?: string
}

export interface ModeSpec<T> {
  mode: string
  defaults: T
  storage: ModeStorageSpec<T>
  /** 面板/设置里的键名（Folia 的 settingsKey） */
  settingsKey?: string
  /** 把 tuning 塞回全局设置（Anc 暂未使用，保留接口） */
  apply?: (settings: unknown, tuning: T) => unknown
  /** 面板标题（可选，Folia 用 i18n，Anc 直接写中文） */
  label?: string
}

const registryByKind = new Map<string, Map<string, ModeSpec<unknown>>>()

/** 登记一档。重复登记同 kind 同 mode 时后写的覆盖先写的（Folia 也是 last wins） */
export function registerMode<T>(kind: string, spec: ModeSpec<T>): ModeSpec<T> {
  let bucket = registryByKind.get(kind)
  if (!bucket) {
    bucket = new Map()
    registryByKind.set(kind, bucket)
  }
  bucket.set(spec.mode, spec as ModeSpec<unknown>)
  return spec
}

export function modesOf<T>(kind: string): ModeSpec<T>[] {
  const bucket = registryByKind.get(kind)
  if (!bucket) return []
  return Array.from(bucket.values()) as ModeSpec<T>[]
}

export function modeSpec<T>(kind: string, mode: string): ModeSpec<T> | undefined {
  return registryByKind.get(kind)?.get(mode) as ModeSpec<T> | undefined
}

/* ------------------------------------------------------------------ *
 * 存储（每个 mode 一份）
 * ------------------------------------------------------------------ */

const listeners = new Map<string, Set<() => void>>()

function emit(key: string): void {
  const set = listeners.get(key)
  if (!set) return
  for (const cb of set) {
    try {
      cb()
    } catch {
      /* 订阅者出错不影响别人 */
    }
  }
}

function subscribe(key: string, cb: () => void): () => void {
  let set = listeners.get(key)
  if (!set) {
    set = new Set()
    listeners.set(key, set)
  }
  set.add(cb)
  return () => {
    set.delete(cb)
  }
}

function safeParse(raw: string | null): unknown {
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
}

/** 读一档的当前 tuning（已归一化） */
export function readModeTuning<T>(kind: string, mode: string): T | undefined {
  const spec = modeSpec<T>(kind, mode)
  if (!spec) return undefined
  const { storage, defaults } = spec
  const raw = safeParse(localStorage.getItem(storage.key))
  if (raw !== undefined) return storage.read(raw, defaults)
  for (const older of storage.olderKeys ?? []) {
    const legacy = safeParse(localStorage.getItem(older))
    if (legacy === undefined) continue
    const migrated = storage.read(legacy, defaults)
    try {
      localStorage.setItem(storage.key, JSON.stringify(migrated))
      localStorage.removeItem(older)
    } catch {
      /* 迁移失败也不影响本次读取 */
    }
    return migrated
  }
  return storage.read(undefined, defaults)
}

/** 写一档的 tuning（merge 之后落盘，并通知订阅者） */
export function writeModeTuning<T>(kind: string, mode: string, patch: Partial<T>): void {
  const spec = modeSpec<T>(kind, mode)
  if (!spec) return
  const current = readModeTuning<T>(kind, mode) ?? spec.defaults
  const next = spec.storage.merge(current, patch, spec.defaults)
  try {
    localStorage.setItem(spec.storage.key, JSON.stringify(next))
  } catch {
    /* 配额满就不落盘，内存层由订阅者自己刷 */
  }
  emit(spec.storage.key)
}

/** 恢复默认 */
export function resetModeTuning<T>(kind: string, mode: string): void {
  const spec = modeSpec<T>(kind, mode)
  if (!spec) return
  const current = readModeTuning<T>(kind, mode) ?? spec.defaults
  const next = spec.storage.reset ? spec.storage.reset(current, spec.defaults) : spec.defaults
  try {
    localStorage.setItem(spec.storage.key, JSON.stringify(next))
  } catch {
    /* 同上 */
  }
  emit(spec.storage.key)
}

/** React：读一档的 tuning，改别的键也会同步 */
export function useModeTuning<T>(kind: string, mode: string): T {
  const spec = modeSpec<T>(kind, mode)
  const key = spec?.storage.key ?? `__none__:${kind}:${mode}`
  const subscribeFn = useCallback((cb: () => void) => subscribe(key, cb), [key])
  const snapshot = useCallback(() => readModeTuning<T>(kind, mode) ?? (spec?.defaults as T), [kind, mode, spec])
  return useSyncExternalStore(subscribeFn, snapshot, snapshot)
}
