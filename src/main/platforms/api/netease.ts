import QRCode from 'qrcode'
import { mergeCookie, pickCookie, req, UA } from './http'
import type { LyricDoc, QrStart, QrState } from './types'

/**
 * 网易云（v2.10.134）
 *
 * 接口全部照 Folia 的 @neteasecloudmusicapienhanced/api 明文 /api 分支：
 *  - 扫码 key：POST /api/login/qrcode/unikey  { type: 3 }
 *  - 扫码轮询：POST /api/login/qrcode/client/login { key, type: 3 }
 *      code 800 过期 / 801 等待扫码 / 802 已扫码 / 803 成功（下发 MUSIC_U）
 *  - 二维码内容：https://music.163.com/login?codekey=<key>，图由 qrcode 包渲染
 *  - 账号：GET /api/nuser/account/get
 *  - 歌词：GET /api/song/lyric?id=&lv=-1&kv=-1&tv=-1
 */

const BASE = 'https://music.163.com'
const HEAD: Record<string, string> = {
  Referer: `${BASE}/`,
  Origin: BASE,
  'Content-Type': 'application/x-www-form-urlencoded',
  'User-Agent': UA
}

const form = (data: Record<string, string | number>): string =>
  Object.entries(data)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&')

let activeQr: { key: string; jar: string } | undefined

export async function qrStart(): Promise<QrStart> {
  const attempt = { key: '', jar: '' }
  activeQr = attempt
  const r = await req(`${BASE}/api/login/qrcode/unikey`, {
    method: 'POST',
    headers: HEAD,
    body: form({ type: 3 })
  })
  const body = r.json as { unikey?: string; data?: { unikey?: string }; code?: number } | null
  const key = body?.unikey || body?.data?.unikey || ''
  if (!key) throw new Error(`网易云没给扫码 key（HTTP ${r.status}）`)
  const url = `${BASE}/login?codekey=${encodeURIComponent(key)}`
  const img = await QRCode.toDataURL(url, { margin: 1, width: 320 })
  if (attempt !== activeQr) throw new Error('二维码已刷新')
  attempt.key = key
  attempt.jar = mergeCookie('', r.cookies)
  return { key, url, img, expireIn: 120 }
}

export async function qrPoll(key: string): Promise<QrState> {
  const attempt = activeQr
  const expired: QrState = { state: 'expired', code: 800, message: '二维码已过期，请刷新' }
  if (!attempt || !key || attempt.key !== key) return expired
  const r = await req(`${BASE}/api/login/qrcode/client/login`, {
    method: 'POST',
    headers: HEAD,
    body: form({ key, type: 3 }),
    cookie: attempt.jar
  })
  if (attempt !== activeQr) return expired
  attempt.jar = mergeCookie(attempt.jar, r.cookies)
  const body = r.json as { code?: number; message?: string; cookie?: string } | null
  const code = Number(body?.code ?? 0)
  if (code === 803) {
    activeQr = undefined
    const cookie = mergeCookie(attempt.jar, (body?.cookie ?? '').split(';'))
    if (!/^MUSIC_U=\S+/.test(pickCookie(cookie, ['MUSIC_U']))) {
      return { state: 'fail', code, message: '未收到网易云登录凭据，请重新扫码' }
    }
    return {
      state: 'ok',
      code,
      message: '登录成功',
      cookie,
      account: body?.message ?? ''
    }
  }
  if (code === 800) {
    activeQr = undefined
    return expired
  }
  if (code === 802) return { state: 'scanned', code, message: '已扫码，手机上点确认' }
  if (code === 801) return { state: 'waiting', code, message: '等待扫码' }
  return { state: 'fail', code, message: body?.message ?? `未知状态 ${code}` }
}

export async function profile(cookie: string): Promise<{ account: string; avatar?: string; detail: string }> {
  const r = await req(`${BASE}/api/nuser/account/get`, { headers: HEAD, cookie })
  const body = r.json as
    | { profile?: { nickname?: string; avatarUrl?: string; userId?: number }; account?: unknown }
    | null
  const p = body?.profile
  if (!p?.nickname) throw new Error('网易云没返回账号信息（cookie 可能已失效）')
  return {
    account: p.nickname,
    avatar: p.avatarUrl,
    detail: `网易云 · UID ${p.userId ?? '—'}`
  }
}

export async function searchSong(
  keyword: string,
  cookie: string
): Promise<{ id: number; name: string; artist: string } | null> {
  const url = `${BASE}/api/search/get/web?csrf_token=&s=${encodeURIComponent(keyword)}&type=1&offset=0&limit=10`
  const r = await req(url, { headers: HEAD, cookie, timeout: 4000 })
  const body = r.json as
    | { result?: { songs?: { id: number; name: string; artists?: { name: string }[] }[] } }
    | null
  const songs = body?.result?.songs ?? []
  if (songs.length === 0) return null
  // 搜索第一条常是「晴天 (原唱 周杰伦) — 某某翻唱」，优先选名字最贴近关键词、
  // 且没有「原唱/翻唱/cover」这类后缀的那条。
  const norm = (text: string): string => text.toLowerCase().replace(/[\s\-·/]+/g, '')
  const query = norm(keyword)
  const score = ({ name, artists }: (typeof songs)[number]): number => {
    let s = 0
    const title = norm(name)
    if (title === query) s += 100
    else if (query.includes(title)) s += 50
    else if (title.includes(query)) s += 20
    if (artists?.some((a) => a.name && query.includes(norm(a.name)))) s += 40
    if (/原唱|翻唱|cover|翻自/i.test(name)) s -= 60
    s -= name.length / 100
    return s
  }
  const best = songs.filter((s) => s?.id && s.name).sort((a, b) => score(b) - score(a))[0]
  if (!best) return null
  return { id: best.id, name: best.name, artist: best.artists?.map((a) => a.name).join(' / ') ?? '' }
}

export async function lyricDoc(songId: number, cookie: string): Promise<LyricDoc> {
  const url = `${BASE}/api/song/lyric?id=${songId}&lv=-1&kv=-1&tv=-1`
  const r = await req(url, { headers: HEAD, cookie, timeout: 4000 })
  const body = r.json as
    | { lrc?: { lyric?: string }; tlyric?: { lyric?: string }; romalrc?: { lyric?: string } }
    | null
  const lrc = body?.lrc?.lyric ?? ''
  if (!lrc) throw new Error('这首没有歌词')
  return {
    format: 'lrc',
    lrc,
    translation: body?.tlyric?.lyric ?? '',
    roman: body?.romalrc?.lyric ?? ''
  }
}

export const cookieKeys = ['MUSIC_U', '__csrf']
export const authCookie = (cookie: string): string => pickCookie(cookie, cookieKeys)
