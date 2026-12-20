import { createHash } from 'node:crypto'

/**
 * 飞牛 Web 端硬编码的签名常量（逆向所得）。
 * 官方改版可能变更，届时只需更新这两个值。
 */
const AUTHX_PREFIX = 'NDzZTVxnRKP8Z0jXg1VAMonaG8akvh'
const CLIENT_KEY = '6D5602D4-A342-4799-A0F0-BB795E7167D0'

export const md5 = (s: string): string => createHash('md5').update(s, 'utf8').digest('hex')
export const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex')

export type QueryValue = string | number | boolean | null | undefined
export type Query = Record<string, QueryValue>

/**
 * 服务端校验的是「解码后、按 key 排序」的 k=v&k=v 串，
 * 所以直接拼接原始值即等价，无需先转义再解码回来。
 */
export function canonicalQuery(query?: Query): string {
  if (!query) return ''
  const keys = Object.keys(query)
    .filter((k) => query[k] !== null && query[k] !== undefined)
    .sort()
  const parts: string[] = []
  for (const k of keys) parts.push(`${k}=${String(query[k])}`)
  return parts.join('&')
}

/** 生成 authx 请求头：nonce=xxx&timestamp=xxx&sign=xxx */
export function signHeader(method: string, pathname: string, query?: Query, body?: string): string {
  const isGet = method.toUpperCase() === 'GET'
  const payloadHash = isGet ? md5(canonicalQuery(query)) : md5(body ?? '')
  const nonce = String(Math.floor(Math.random() * 900000) + 100000)
  const timestamp = String(Date.now())
  const sign = md5([AUTHX_PREFIX, pathname, nonce, timestamp, payloadHash, CLIENT_KEY].join('_'))
  return `nonce=${nonce}&timestamp=${timestamp}&sign=${sign}`
}
