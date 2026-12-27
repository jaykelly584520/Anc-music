/** 样式与窗口分开。expanded 记录从普通特效页手动进入全屏，方便原路返回。 */
export type ImmersiveMode = false | 'editor' | 'window' | 'fullscreen' | 'expanded'

export function toggleEffectsFullscreen(mode: ImmersiveMode): ImmersiveMode {
  if (mode === 'editor') return mode
  if (mode === 'window') return 'expanded'
  if (mode === 'expanded') return 'window'
  return mode === 'fullscreen' ? false : 'fullscreen'
}

export function leaveEffects(mode: ImmersiveMode): ImmersiveMode {
  return mode === 'expanded' ? 'window' : false
}
