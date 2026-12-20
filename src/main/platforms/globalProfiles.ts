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

export async function ytmusicProbe(sess: Session): Promise<ProbeResult | null> {
  try {
    const html = await page(sess, 'https://music.youtube.com/')
    if (!/"LOGGED_IN"\s*:\s*true\b/.test(html)) return null
    const account = label(html, /"accountName"\s*:\s*\{\s*(?:"runs"\s*:\s*\[\s*\{\s*"text"|"simpleText")\s*:\s*("(?:[^"\\]|\\.)*")/)
    return { account: account || 'YouTube Music 网页账号', detail: 'YouTube Music · 网页已登录' }
  } catch { return null }
}

export async function spotifyProbe(sess: Session): Promise<ProbeResult | null> {
  try {
    const signal = AbortSignal.timeout(4500)
    const token = await sess.fetch('https://open.spotify.com/get_access_token?reason=transport&productType=web_player', { signal })
    if (!token.ok) return null
    const user = await token.json() as { accessToken?: string; isAnonymous?: boolean }
    if (typeof user?.accessToken !== 'string' || !user.accessToken || user.isAnonymous !== false) return null
    const profile = await sess.fetch('https://api.spotify.com/v1/me', {
      signal, redirect: 'error', headers: { Authorization: 'Bearer ' + user.accessToken }
    })
    if (!profile.ok) return null
    const me = await profile.json() as { display_name?: string; id?: string; product?: string; images?: { url?: string }[] }
    if (!me?.id?.trim()) return null
    const product = me.product === 'premium' ? 'Premium' : me.product === 'free' ? 'Free' : '网页账号'
    return { account: me.display_name?.trim() || me.id, detail: 'Spotify · ' + product, avatar: me.images?.[0]?.url }
  } catch { return null }
}
