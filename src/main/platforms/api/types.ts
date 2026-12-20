/** 平台接口层的公共形状（v2.10.134） */

export interface QrStart {
  key: string
  /** 二维码内容（扫码后跳转的地址） */
  url: string
  /** data:image/png;base64,...，直接给渲染层当 img src */
  img: string
  expireIn: number
}

export type QrPhase = 'waiting' | 'scanned' | 'expired' | 'ok' | 'fail'

export interface QrState {
  state: QrPhase
  code: number
  message: string
  cookie?: string
  account?: string
  avatar?: string
  detail?: string
}

export interface LyricDoc {
  format: 'lrc' | 'krc'
  lrc: string
  translation?: string
  roman?: string
}

export interface LyricLine {
  time: number
  text: string
  translation?: string
  words?: { text: string; time: number; duration: number }[]
}

export interface LyricResult {
  platform: string
  query: string
  title: string
  artist: string
  format: 'lrc' | 'krc'
  lineCount: number
  wordLevel: boolean
  hasTranslation: boolean
  lines: LyricLine[]
}
