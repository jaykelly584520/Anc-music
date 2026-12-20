import type { Session } from 'electron'
import type { ProbeResult } from './types'

// Only label a profile when the corresponding service supplies an identity.
// Neither a generic page title nor a subscription prompt is evidence of a login.
async function page(session: Session, url: string): Promise<string> {
  const response = await session.fetch(url, { signal: AbortSignal.timeout(4500) })
  if (!response.ok || (response.url && new URL(response.url).origin !== new URL(url).origin)) return ''
  return response.text()
}

function label(html: string, re: RegExp): string {
  const value = re.exec(html)?.[1]
  if (!value) return ''
  const parsed: unknown = JSON.parse(value)
  return typeof parsed === 'string' ? parsed.trim().slice(0, 120) : ''
}

export async function appleProbe(sess: Session): Promise<ProbeResult | null> {
  try {
    const html = await page(sess, 'https://music.apple.com/cn/account')
    const account = label(html, /"appleId"\s*:\s*("(?:[^"\\]|\\.)*")/)
    return account ? { account, detail: 'Apple Music · 网页账号' } : null
  } catch { return null }
}

// Spotify 只由官方播放器显示用户资料和订阅状态，Anc 不读取网页令牌。
export async function spotifyProbe(_session: Session): Promise<null> { return null }
