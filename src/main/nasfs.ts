import https from 'node:https'
import { createHash } from 'node:crypto'

/**
 * 飞牛 NAS 文件操作（通过 WebDAV）
 *
 * 背景：飞牛音乐的 /music/api/v1 完全没有删除曲目的接口（track 端点只有
 * list / metadata / stream / transcode / hls / roam / *-detail），要从曲库真删
 * 只能落到 NAS 文件系统。飞牛的 WebDAV 服务（默认 5005 HTTP / 5006 HTTPS）
 * 用同一个账号密码就能访问用户目录，支持 DELETE，正好补上这一块。
 *
 * 路径映射：音乐接口返回的 audioSpec.path 形如 /vol1/1000/Music/xxx.flac，
 * WebDAV 根下暴露的是共享目录名（/Music/xxx.flac），所以需要用共享名替换
 * 掉 /vol{n}/{uid}/ 前缀。
 */

export interface DavCreds {
  baseUrl: string
  username: string
  password: string
}

export class DavError extends Error {
  code: number
  constructor(code: number, message: string) {
    super(message)
    this.name = 'DavError'
    this.code = code
  }
}

interface RawRes {
  status: number
  headers: Record<string, string | string[] | undefined>
  body: string
}

function rawRequest(
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string
): Promise<RawRes> {
  return new Promise((resolve, reject) => {
    const u = new URL(url)
    if (u.protocol !== 'https:') {
      reject(new DavError(4712, '删除文件只允许使用校验证书的 HTTPS WebDAV'))
      return
    }
    const opts = {
      method,
      headers: { ...headers, ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}) },
      rejectUnauthorized: true,
      timeout: 12000
    }
    const req = https.request(u, opts)
    req.on('response', (res) => {
      let data = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => {
        data += c
        if (data.length > 400000) {
          const error = new DavError(4713, 'NAS 目录响应过大，已停止请求')
          reject(error)
          req.destroy(error)
        }
      })
      res.on('aborted', () => reject(new DavError(4713, 'NAS 响应中断，请稍后重试')))
      res.on('error', reject)
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: data }))
    })
    req.on('timeout', () => {
      req.destroy(new Error('连接超时'))
    })
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

const PROPFIND_BODY =
  '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop>' +
  '<D:displayname/><D:resourcetype/></D:prop></D:propfind>'

/** 删除操作只使用 HTTPS 5006；证书错误或连接失败都不降级到 HTTP。 */
const endpointCache = new Map<string, string>()

function davOrigin(baseUrl: string): string {
  let url: URL
  try { url = new URL(baseUrl) } catch { throw new DavError(4705, 'NAS 地址无效') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new DavError(4705, 'NAS 地址必须是 HTTP 或 HTTPS 地址，账号密码应单独填写')
  }
  return `https://${url.hostname}:5006`
}

const cacheKey = (origin: string, auth: string): string =>
  origin + '|' + createHash('sha256').update(auth).digest('hex')

function checkAccess(status: number): void {
  if (status === 401) throw new DavError(4706, 'NAS 拒绝了账号密码，请检查 WebDAV 登录信息')
  if (status === 403) throw new DavError(4707, '没有访问或删除这个文件的权限')
}

async function findEndpoint(origin: string, auth: string): Promise<string> {
  const key = cacheKey(origin, auth)
  const hit = endpointCache.get(key)
  if (hit) return hit

  let res: RawRes
  try {
    res = await rawRequest(origin + '/', 'OPTIONS', { Authorization: auth })
  } catch (error) {
    if (error instanceof DavError) throw error
    const code = (error as NodeJS.ErrnoException)?.code ?? ''
    if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|TLS/.test(code)) {
      throw new DavError(4712, 'NAS HTTPS 证书校验失败，请配置受信任、未过期且与 NAS 地址匹配的证书')
    }
    throw new DavError(4701, '无法连接 NAS 的 HTTPS WebDAV（5006），请检查服务、地址和网络；不会改用 HTTP 发送密码')
  }
  checkAccess(res.status)
  if (res.status === 200 || res.status === 204 || res.status === 207) {
    endpointCache.set(key, origin)
    return origin
  }
  throw new DavError(
    4701,
    `NAS HTTPS WebDAV 探测失败（HTTP ${res.status}），请检查服务配置`
  )
}

/** 解析 WebDAV 根下的共享目录名（/Music/ → Music） */
const shareCache = new Map<string, string[]>()

async function listShares(origin: string, auth: string): Promise<string[]> {
  const key = cacheKey(origin, auth)
  const hit = shareCache.get(key)
  if (hit) return hit
  const res = await rawRequest(origin + '/', 'PROPFIND', {
    Authorization: auth,
    Depth: '1',
    'Content-Type': 'application/xml; charset=utf-8'
  }, PROPFIND_BODY)
  checkAccess(res.status)
  if (res.status !== 207) throw new DavError(4702, `读取 NAS 目录失败（HTTP ${res.status}）`)
  const names: string[] = []
  for (const m of res.body.matchAll(/<D:displayname>([^<]*)<\/D:displayname>/g)) {
    const name = m[1].trim()
    if (name) names.push(name)
  }
  shareCache.set(key, names)
  return names
}

/** 把 /vol{n}/{uid}/Share/... 映射成 WebDAV 的 /Share/... */
function fileSegments(nasPath: string): string[] {
  const segs = nasPath.split('/').slice(1)
  if (!nasPath.startsWith('/') || segs.length < 4 || !/^vol\d+$/i.test(segs[0]) ||
      /[\\\x00-\x1f\x7f]/.test(nasPath) || segs.some(s => !s || s === '.' || s === '..')) {
    throw new DavError(4703, '曲目路径无效，不能删除共享目录或包含目录跳转的路径')
  }
  return segs
}

async function toDavPath(segs: string[], origin: string, auth: string): Promise<string> {
  const share = segs[2]
  const shares = await listShares(origin, auth)
  const real =
    shares.find((s) => s === share) ??
    shares.find((s) => s.toLowerCase() === share.toLowerCase())
  if (!real) {
    throw new DavError(4704, `NAS 上找不到「${share}」这个共享目录，无法删除（可能没有访问权限）`)
  }
  const rest = segs.slice(3)
  const path = [real, ...rest].map((s) => encodeURIComponent(s)).join('/')
  return `/${path}`
}

const encodeAuth = (c: DavCreds): string =>
  'Basic ' + Buffer.from(`${c.username}:${c.password}`, 'utf8').toString('base64')

/**
 * 删除 NAS 上的曲目文件（走 WebDAV DELETE）。
 * 返回被删除的 NAS 绝对路径，便于界面回执。
 */
export async function deleteNasFile(
  creds: DavCreds,
  nasPath: string
): Promise<{ path: string; via: string }> {
  if (!creds.baseUrl || !creds.username || !creds.password) {
    throw new DavError(4705, '缺少 NAS 账号密码，无法删除曲库文件（请保持登录状态）')
  }
  // IPC 已检查曲目元数据；底层仍单独防止共享根目录和目录跳转。
  const segments = fileSegments(nasPath)
  const target = davOrigin(creds.baseUrl)
  const auth = encodeAuth(creds)
  const origin = await findEndpoint(target, auth)
  const davPath = await toDavPath(segments, origin, auth)

  const res = await rawRequest(origin + davPath, 'DELETE', { Authorization: auth })
  if (res.status === 401) {
    // 凭据失效后清掉缓存；下一次操作重新探测。
    endpointCache.delete(cacheKey(origin, auth))
    shareCache.delete(cacheKey(origin, auth))
    throw new DavError(4706, 'NAS 拒绝了账号密码（WebDAV 可能关闭或密码已变更），无法删除')
  }
  if (res.status === 403) throw new DavError(4707, '没有删除这个文件的权限')
  if (res.status === 404) throw new DavError(4708, '文件在 NAS 上已经不存在（可能已被删掉）')
  if (res.status === 423) throw new DavError(4709, '文件被占用，稍后再试')
  if (res.status !== 204 && res.status !== 200 && res.status !== 202) {
    throw new DavError(4710, `NAS 删除失败（HTTP ${res.status}）`)
  }
  // 复核一次：WebDAV 返回 404 才说明真的没了，否则报错让用户知道没删干净
  const check = await rawRequest(origin + davPath, 'PROPFIND', {
    Authorization: auth,
    Depth: '0',
    'Content-Type': 'application/xml; charset=utf-8'
  }, PROPFIND_BODY)
  if (check.status !== 404) {
    throw new DavError(4711, '飞牛已收到删除请求，暂时无法确认文件已移除，请刷新曲库核对')
  }
  return { path: nasPath, via: origin }
}
