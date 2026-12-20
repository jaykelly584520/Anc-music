/** 部分键盘只上报空格字符，没有物理键码。保留输入法、表单和键盘导航的原生行为。 */
export function watchPlaybackSpace(host: Window, toggle: () => void): () => void {
  // 鼠标操作播放条或点歌词跳转后，空格控制播放。用 Tab 定位时仍激活对应按钮。
  let pointerButton: Element | null = null
  const remember = (event: PointerEvent): void => {
    const el = event.target as Element | null
    pointerButton = el?.closest?.('.player button, .np-controls button, button.lrc-line') ?? null
  }
  const forget = (event: FocusEvent): void => {
    if (event.target === pointerButton) pointerButton = null
  }
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Tab') pointerButton = null
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    if (event.code !== 'Space' && event.key !== ' ' && event.key !== 'Spacebar') return
    const el = event.target as HTMLElement | null
    if (el?.isContentEditable || el?.closest?.('input, summary, textarea, select, [role="slider"], [role="textbox"], [role="switch"]')) return
    const button = el?.closest?.('button, [role="button"]')
    if (button && button !== pointerButton) return
    event.preventDefault()
    if (!event.repeat) toggle()
  }
  host.addEventListener('pointerdown', remember, true)
  host.addEventListener('focusout', forget, true)
  host.addEventListener('keydown', onKey)
  return () => {
    host.removeEventListener('pointerdown', remember, true)
    host.removeEventListener('focusout', forget, true)
    host.removeEventListener('keydown', onKey)
  }
}
