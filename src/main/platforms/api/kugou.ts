import crypto from 'node:crypto'
import zlib from 'node:zlib'
import { mergeCookie, req, UA_ANDROID } from './http'
import type { LyricDoc, QrStart, QrState } from './types'

/**
 * 酷狗（v2.10.134）
 *
 * 全部照 Folia 的 kugoumusicapi 实现：
 *  - 签名：md5(盐 + 按 key 排序的 "k=v" 拼接 + [data] + 盐)
 *      web 盐     NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt
 *      android 盐 OIlwieks28dk2k092lksi2UIkp
 *  - 设备：dfid '-'、uuid '-'、mid = BigInt('0x'+md5(guid)).toString(10)、clientver 20489
 *  - 扫码 key：GET login-user.kugou.com/v2/qrcode  （appid 1001 / type 1 / plat 4 / srcappid 2919）
 *      回包 data.qrcode + data.qrcode_img（已经是 PNG dataURL，不用自己渲染）
 *  - 扫码状态：GET /v2/get_userinfo_qrcode  （0 过期 / 1 待扫 / 2 待确认 / 4 成功，成功给 token+userid）
 *  - 歌词检索：GET lyrics.kugou.com/v1/search?keyword=&lrctxt=1&man=no&appid=1005&clientver=20489
 *  - 歌词下载：GET lyrics.kugou.com/download?id=&accesskey=&fmt=krc&charset=utf8
 *      contenttype !== 0 → base64 明文 LRC；否则 KRC（前 4 字节头 + 16 字节 XOR + zlib）
 */

const SALT_WEB = 'NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt'
const SALT_AND = 'OIlwieks28dk2k092lksi2UIkp'
const APPID = 1005
const SRCAPPID = 2919
const CLIENTVER = 20489
const KRC_KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105]

const md5 = (s: string): string => crypto.createHash('md5').update(s).digest('hex')

const signWeb = (params: Record<string, string | number>): string => {
  const sorted = Object.keys(params)
    .map((k) => `${k}=${params[k]}`)
    .sort()
    .join('')
  return md5(`${SALT_WEB}${sorted}${SALT_WEB}`)
}

const signAndroid = (params: Record<string, string | number>, data = ''): string => {
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('')
  return md5(`${SALT_AND}${sorted}${data}${SALT_AND}`)
}

const newDevice = (mid?: string): { dfid: string; mid: string; uuid: string } => ({
  dfid: '-',
  mid: mid || BigInt(`0x${md5(crypto.randomUUID().replace(/-/g, '').toUpperCase())}`).toString(10),
  uuid: '-'
})

const baseParams = (mid: string): Record<string, string | number> => ({
  dfid: '-',
  mid,
  uuid: '-',
  clientver: CLIENTVER,
  clienttime: Math.floor(Date.now() / 1000)
})

const headersFor = (mid: string, clienttime: number): Record<string, string> => ({
  'User-Agent': UA_ANDROID,
  dfid: '-',
  mid,
  clienttime: String(clienttime),
  'kg-rc': '1',
  'kg-thash': '5d816a0',
  'kg-rec': '1',
  'kg-rf': 'B9EDA08A64250DEFFBCADDEE00F8F25F'
})

const qs = (params: Record<string, string | number>): string =>
  Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&')

let activeQr: { key: string; jar: string } | undefined
let device = newDevice()

export function setDevice(mid: string): void {
  if (mid) device = newDevice(mid)
}

export const deviceMid = (): string => device.mid

/** 沿用本次扫码授权的设备和登录态，只允许访问本人歌单所需的四个操作。 */
export async function kugouCloudRequest(cookie: string, action: 'lists'|'songs'|'add'|'remove',
  params: Record<string,unknown>): Promise<unknown> {
  const uid = Number(/(?:^|;\s*)userid=(\d+)(?:;|$)/.exec(cookie)?.[1])
  const token = /(?:^|;\s*)token=([^;]+)/.exec(cookie)?.[1]
  if (!token || !Number.isSafeInteger(uid) || uid < 1) throw new Error('请在音源与账号中使用酷狗扫码登录')
  const path = {lists:'/v7/get_all_list',songs:'/v4/get_list_all_file_v3',
    add:'/cloudlist.service/v6/add_song', remove:'/v4/delete_songs'}[action]
  const now = Math.floor(Date.now()/1000)
  const input: Record<string,string|number> = {...baseParams(device.mid),appid:APPID,clienttime:now,userid:uid,token}
  if (action === 'lists') input.plat = 1
  if (action === 'add') { input.last_time = now; input.last_area = 'gztx' }
  const body = JSON.stringify({...params,userid:uid,token})
  input.signature = signAndroid(input,body)
  const headers = {...headersFor(device.mid,now),'Content-Type':'application/json',
    ...action === 'add' ? {} : {'x-router':'cloudlist.service.kugou.com'}}
  const response = await req('https://gateway.kugou.com' + path + '?' + qs(input), {
    method:'POST',headers,body,sessionFetch:(url,init) => fetch(url,{...init,redirect:'error'})
  }).catch(() => { throw new Error('无法连接酷狗收藏服务') })
  const reply = response.json as {status?:number;error_code?:number;data?:unknown} | null
  if (response.status !== 200 || reply?.status !== 1 || Number(reply.error_code || 0) !== 0) {
    throw new Error('酷狗未确认请求，请检查扫码登录状态后刷新')
  }
  return reply.data
}

export async function qrStart(): Promise<QrStart> {
  const attempt = { key: '', jar: '' }
  activeQr = attempt
  const now = Math.floor(Date.now() / 1000)
  const params: Record<string, string | number> = {
    ...baseParams(device.mid),
    appid: 1001,
    type: 1,
    plat: 4,
    qrcode_txt: `https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=${APPID}&`,
    srcappid: SRCAPPID
  }
  params.clienttime = now
  params.signature = signWeb(params)
  const r = await req(`https://login-user.kugou.com/v2/qrcode?${qs(params)}`, {
    headers: { ...headersFor(device.mid, now), 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' }
  })
  if (attempt !== activeQr) throw new Error('二维码已刷新')
  attempt.jar = mergeCookie('', r.cookies)
  const body = r.json as
    | { data?: { qrcode?: string; qrcode_img?: string }; status?: number; error_code?: number }
    | null
  const key = body?.data?.qrcode ?? ''
  if (!key) throw new Error(`酷狗没给扫码 key（error_code ${body?.error_code ?? '—'}）`)
  attempt.key = key
  const img = body?.data?.qrcode_img?.trim() ?? ''
  return {
    key,
    url: `https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=${encodeURIComponent(key)}`,
    img: img && !/^(?:https?:|data:)/i.test(img) ? `data:image/png;base64,${img}` : img,
    expireIn: 300
  }
}

export async function qrPoll(key: string): Promise<QrState> {
  const attempt = activeQr
  const expired: QrState = { state: 'expired', code: 0, message: '二维码已过期，请刷新' }
  if (!attempt || !key || attempt.key !== key) return expired
  const now = Math.floor(Date.now() / 1000)
  const params: Record<string, string | number> = {
    ...baseParams(device.mid),
    appid: APPID,
    plat: 4,
    srcappid: SRCAPPID,
    qrcode: key
  }
  params.clienttime = now
  params.signature = signWeb(params)
  const r = await req(`https://login-user.kugou.com/v2/get_userinfo_qrcode?${qs(params)}`, {
    headers: { ...headersFor(device.mid, now), Cookie: attempt.jar }
  })
  if (attempt !== activeQr) return expired
  attempt.jar = mergeCookie(attempt.jar, r.cookies)
  const body = r.json as
    | { data?: { status?: number; token?: string; userid?: number; nickname?: string }; error_code?: number }
    | null
  const st = Number(body?.data?.status ?? -1)
  if (st === 4) {
    activeQr = undefined
    if (!body?.data?.token || !(Number(body.data.userid) > 0)) {
      return { state: 'fail', code: st, message: '未收到完整的酷狗登录凭据，请重新扫码' }
    }
    const cookie = mergeCookie(attempt.jar, [`token=${body.data.token}`, `userid=${body.data.userid}`])
    return {
      state: 'ok',
      code: st,
      message: '登录成功',
      cookie,
      account: body.data.nickname || `酷狗账号 ${body.data.userid ?? ''}`,
      detail: `酷狗 · ID ${body.data.userid ?? '—'}`
    }
  }
  if (st === 2) return { state: 'scanned', code: st, message: '已扫码，请在手机上确认' }
  if (st === 1) return { state: 'waiting', code: st, message: '等待扫码' }
  if (st === 0) {
    activeQr = undefined
    return expired
  }
  return { state: 'fail', code: st, message: `酷狗返回状态 ${st}` }
}

export interface LyricCandidate {
  id: string
  accesskey: string
  title: string
  artist: string
}

export async function searchLyric(keyword: string, hash = ''): Promise<LyricCandidate[]> {
  const now = Math.floor(Date.now() / 1000)
  const params: Record<string, string | number> = {
    ...baseParams(device.mid),
    album_audio_id: 0,
    appid: APPID,
    clientver: CLIENTVER,
    duration: 0,
    hash,
    keyword: hash ? '' : keyword,
    lrctxt: 1,
    man: 'no'
  }
  params.clienttime = now
  // 这条接口裸调返回空 body，必须带 android 签名（真机对表：无签名 200 空、带签名 200 有 candidates）
  params.signature = signAndroid(params)
  const r = await req(`https://lyrics.kugou.com/v1/search?${qs(params)}`, {
    headers: headersFor(device.mid, now),
    timeout: 4000
  })
  const body = r.json as
    | { candidates?: { id: string; accesskey: string; song: string; singer: string; hash?: string; filehash?: string }[]; status?: number }
    | null
  if (r.status !== 200 || !body) throw new Error('酷狗歌词搜索暂不可用')
  const list = (body.candidates ?? []).filter((candidate) => {
    if (!candidate?.id || !candidate.accesskey) return false
    const returned = candidate.hash || candidate.filehash
    return !hash || !returned || returned.toLowerCase() === hash.toLowerCase()
  })
  // 酷狗歌词库翻唱/代唱很多，按「词条是否对得上关键词」排序后交给上层逐条试，
  // 上层会跳掉「此歌曲由××APP提供」这种推广词条。
  const sorted = [...list].sort((a, b) => {
    if (hash) return Number(Boolean(b.hash || b.filehash)) - Number(Boolean(a.hash || a.filehash))
    const sa = `${a.song}${a.singer}`.includes(keyword) ? 0 : 1
    const sb = `${b.song}${b.singer}`.includes(keyword) ? 0 : 1
    return sa - sb
  })
  return sorted.slice(0, 5).map((c) => ({
    id: String(c.id),
    accesskey: c.accesskey,
    title: c.song,
    artist: c.singer
  }))
}

/** KRC → 明文（前 4 字节头 + 16 字节 XOR 循环 + zlib inflate） */
export function decodeKrc(base64: string): string {
  const buf = Buffer.from(base64, 'base64')
  const body = Buffer.from(buf.subarray(4))
  for (let i = 0; i < body.length; i += 1) {
    body[i] = (body[i] ?? 0) ^ (KRC_KEY[i % KRC_KEY.length] ?? 0)
  }
  try {
    return zlib.inflateSync(body).toString('utf8')
  } catch {
    return ''
  }
}

export async function lyricDoc(id: string, accesskey: string): Promise<LyricDoc & { title?: string; artist?: string }> {
  const now = Math.floor(Date.now() / 1000)
  const params: Record<string, string | number> = {
    ...baseParams(device.mid),
    ver: 1,
    client: 'android',
    id,
    accesskey,
    fmt: 'krc',
    charset: 'utf8'
  }
  params.clienttime = now
  params.signature = signAndroid(params)
  /* v2.10.198：歌词正文下载单独收紧到 5s，别让它吃默认 15s */
  const r = await req(`https://lyrics.kugou.com/download?${qs(params)}`, {
    headers: headersFor(device.mid, now),
    timeout: 5000
  })
  const body = r.json as
    | { content?: string; contenttype?: number; status?: number; charset?: string }
    | null
  if (!body?.content) throw new Error(`酷狗没返回歌词（status ${body?.status ?? '—'}）`)
  const plain = Buffer.from(body.content, 'base64').toString('utf8')
  if (Number(body.contenttype) !== 0) return { format: 'lrc', lrc: plain }
  return { format: 'krc', lrc: decodeKrc(body.content) }
}
