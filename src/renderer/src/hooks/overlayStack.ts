/**
 * 浮层栈：全应用只留一个 Esc 出口，只关「最上面那一层」。
 *
 * 为什么要这个文件：
 * 之前 Esc 被四处各管一段——App 管队列和退沉浸、TrackContextMenu 管菜单、
 * TrackInfoDialog 管信息弹窗、FxMenu 自己再挂一份。结果是谁先注册谁先跑，
 * 「右键菜单开着时按 Esc」可能把下面的队列一起收掉，也可能一次关两层。
 *
 * 现在的规则很简单：
 *   · 谁打开就把自己 push 进来，关掉就 pop；
 *   · Esc 命中栈顶那一层，调它的 close，然后 stopPropagation —— 下层收不到；
 *   · 栈空的时候 Esc 才落到 App 的默认语义（退出沉浸）。
 *
 * 用捕获阶段监听：比 React 根节点的合成事件更早，能保证「只关一层」不被别的
 * 监听器抢先。栈是模块级单例，注册顺序 = 视觉叠放顺序，调用方按需 push/pop 即可。
 */
import { useEffect, useRef } from 'react'

type Layer = { id: string; close: () => void }

const stack: Layer[] = []
let installed = false

const onKeyDown = (e: KeyboardEvent): void => {
  if (e.key !== 'Escape' && e.key !== 'Esc') return
  const top = stack[stack.length - 1]
  if (!top) return
  e.preventDefault()
  e.stopPropagation()
  top.close()
}

const install = (): void => {
  if (installed) return
  installed = true
  window.addEventListener('keydown', onKeyDown, true)
}

/** 同一 id 重复 push 时先摘掉旧的，保持「后开的在上面」 */
export const pushOverlay = (id: string, close: () => void): void => {
  install()
  const i = stack.findIndex((l) => l.id === id)
  if (i >= 0) stack.splice(i, 1)
  stack.push({ id, close })
}

export const popOverlay = (id: string): void => {
  const i = stack.findIndex((l) => l.id === id)
  if (i >= 0) stack.splice(i, 1)
}

/** 栈里现在有几层；App 用它决定 Esc 是「关浮层」还是「退沉浸」 */
export const overlayDepth = (): number => stack.length

/** 当前栈顶 id（调试与回归探针用） */
export const overlayTop = (): string | null => stack[stack.length - 1]?.id ?? null

/**
 * React 侧入口：open 为真时把自己压栈，关闭或卸载自动出栈。
 * close 存进 ref，避免调用方每次 render 生成新函数导致重复注册。
 */
export const useOverlayLayer = (id: string, open: boolean, close: () => void): void => {
  const cb = useRef(close)
  cb.current = close
  useEffect(() => {
    if (!open) return undefined
    pushOverlay(id, () => cb.current())
    return () => popOverlay(id)
  }, [id, open])
}
