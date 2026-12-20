import { useEffect, useRef, type RefObject } from 'react'

/**
 * 全局浮层白名单（v2.11.7）
 *
 * 点这些地方不关当前浮层：它们是「另一个浮层」，属于切换而不是关闭。
 * 例如队列面板开着时右键某首歌 → 菜单弹出 → 点菜单里的「加入歌单」，
 * 这一下不能被判成「点了面板外面」，否则队列被顺手关掉。
 */
export const OVERLAY_GUARD = [
  '[data-keep-open]', // 通用逃生口：任何浮层根节点加这个属性就不会被这套判定关掉
  '.ctx-menu', // 右键菜单 z900
  '.ctx-toast', // 右键菜单的提示条 z950
  '.ctx-modal-mask', // 命名歌单弹窗 z960
  '.sinfo-mask', // 歌曲信息弹窗 z970
  '.pl-modal-mask', // 新建歌单弹窗 z960
  '.sort-dd-menu', // 排序下拉 z800
  '.sleep-pop', // 睡眠定时气泡 z40
  '.imm-panel', // 沉浸层样式/背景面板 z41
  '.imm-panel-scrim' // 沉浸层面板压暗层 z40
].join(',')

/**
 * 点浮层以外任意区域就关掉它（v2.11.3 起长期件，v2.11.7 重写判定）
 *
 * 为什么不用遮罩层兜底：遮罩是 position:fixed + z-index，只要面板上方还有更高层级的
 * 东西（标题栏 z30、正在播放层 z50、沉浸层 z960…），点在那些地方就落不到遮罩上，
 * 表现为「点其他任何地方都不关闭」。这里改成全局监听，按落点判，与层级、事件冒泡
 * 无关；壁纸场景 iframe 也不影响（.imm-wp 整层 pointer-events:none，事件照样上浮）。
 *
 * 判定规则（v2.11.7）：
 * - 面板内部（含滚动、拖动排序、点歌曲）→ 不关
 * - 命中 OVERLAY_GUARD 或 ignore（自己那套触发按钮）→ 不关，交给它自己 toggle
 * - 用 pointerdown 而不是 mousedown+click：按下即关，响应快半拍，也不怕外部元素
 *   preventDefault 吃掉 click；只按下、不拖动 → 不存在「按下和抬起不在同一处」的歧义
 * - 键盘 Enter / 程序化 .click() 不会触发 pointerdown，因此不会误关
 */
export function useClickOutside(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  onOutside: () => void,
  ignore?: string
): void {
  // onOutside 每次 render 都是新箭头函数，用 ref 存住，避免反复拆挂 window 监听
  const cb = useRef(onOutside)
  cb.current = onOutside
  const guard = ignore ? `${ignore},${OVERLAY_GUARD}` : OVERLAY_GUARD

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent): void => {
      // 多指触摸只认第一根手指，避免双指缩放时误关
      if (!e.isPrimary) return
      const el = e.target instanceof Element ? e.target : null
      if (!el) return
      // 面板还没挂上 ref 的那一帧不判，宁可这次不关也不要误关
      if (!ref.current) return
      if (ref.current.contains(el)) return
      if (el.closest(guard)) return
      cb.current()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [ref, open, guard])
}
