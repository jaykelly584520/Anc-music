/** 播放页和偏好设置使用同一套标识，次序与面板的两行一致。 */
export const RECORD_STYLES = [
  { key:'vinyl', label:'黑胶' },
  { key:'aurora', label:'极光' },
  { key:'prism', label:'棱镜' },
  { key:'sleeve', label:'唱片墙' },
  { key:'mist', label:'封面流光' },
  { key:'spectrum', label:'环形频谱' },
  { key:'fluid', label:'流体彩墨' },
  { key:'echo', label:'回声幻境' }
] as const

export type NowPlayingStyle = typeof RECORD_STYLES[number]['key']

export function recordStyle(value:unknown): NowPlayingStyle {
  if(value==='glass')return 'mist'
  return RECORD_STYLES.find(style=>style.key===value)?.key ?? 'vinyl'
}
