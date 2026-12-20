import { createHash, createPublicKey, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, rename, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { validAppearance, type AppearancePatch } from '../shared/updates'

export interface Channel {
  repository: string
  publicKey: string
}

export interface Release {
  schema: 1
  target: 'anc-win-x64'
  version: string
  size: number
  sha256: string
  notes: string
  hot?: { revision: number; values: AppearancePatch }
}

const MAX_FEED = 32 * 1024
const MAX_INSTALLER = 512 * 1024 * 1024
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
const releaseCDN = new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'])

export class UpdateFailure extends Error {
  code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

export function compareVersion(left: string, right: string): number {
  if (!versionPattern.test(left) || !versionPattern.test(right)) throw new UpdateFailure('manifest')
  const a = left.split('.').map(Number)
  const b = right.split('.').map(Number)
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
}

export function releaseName(version: string): string {
  if (!versionPattern.test(version)) throw new UpdateFailure('manifest')
  return 'anc-win-x64-' + version + '.exe'
}

export function parseRelease(raw: string, channel: Channel): Release {
  try {
    if (Buffer.byteLength(raw) > MAX_FEED) throw new UpdateFailure('size')
    const { payload, signature } = JSON.parse(raw)
    if (typeof payload !== 'string' || typeof signature !== 'string' || !/^[a-zA-Z0-9+/]{86}==$/.test(signature)) {
      throw new UpdateFailure('signature')
    }
    const pub = createPublicKey({key: Buffer.from(channel.publicKey, 'base64'), format: 'der', type: 'spki'})
    if (pub.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from(payload), pub, Buffer.from(signature, 'base64'))) {
      throw new UpdateFailure('signature')
    }
    const r = JSON.parse(payload)
    if (!r || r.schema !== 1 || r.target !== 'anc-win-x64' || typeof r.version !== 'string' || !versionPattern.test(r.version)
      || !Number.isSafeInteger(r.size) || r.size <= 0 || r.size > MAX_INSTALLER
      || typeof r.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(r.sha256)
      || typeof r.notes !== 'string' || r.notes.length > 1200
      || (r.hot !== undefined && (!Number.isSafeInteger(r.hot?.revision) || r.hot.revision < 1 || !validAppearance(r.hot.values)))) {
      throw new UpdateFailure('manifest')
    }
    return r as Release
  } catch (error) {
    if (error instanceof UpdateFailure) throw error
    throw new UpdateFailure('manifest')
  }
}

export function assetUrl(channel: Channel, version?: string): URL {
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(channel.repository) || /\/\.{1,2}$/.test(channel.repository)) {
    throw new UpdateFailure('channel')
  }
  const asset = version ? 'download/v' + version + '/' + releaseName(version) : 'latest/download/anc-stable.json'
  return new URL('https://github.com/' + channel.repository + '/releases/' + asset)
}

export function validRedirect(next: URL, source: URL, channel: Channel): boolean {
  if (next.protocol !== 'https:' || next.username || next.password || next.port || next.hash) return false
  if (releaseCDN.has(next.hostname)) return true
  if (next.hostname !== 'github.com' || next.search) return false
  if (source.pathname.endsWith('/anc-stable.json')) {
    const prefix = '/' + channel.repository + '/releases/download/'
    if (!next.pathname.startsWith(prefix)) return false
    const [tag, file, ...rest] = next.pathname.slice(prefix.length).split('/')
    return Boolean(tag?.startsWith('v') && versionPattern.test(tag.slice(1)) && file === 'anc-stable.json' && !rest.length)
  }
  return next.href === source.href
}

async function request(source: URL, channel: Channel, signal: AbortSignal, fetcher: typeof fetch): Promise<Response> {
  let url = source
  for (let i = 0; i < 5; i++) {
    const response = await fetcher(url, { redirect: 'manual', credentials: 'omit', cache: 'no-store', signal,
      headers: {'User-Agent':'Anc-Desktop-Updater','Accept-Encoding':'identity'} })
    if (response.status === 200 && response.body) return response
    await response.body?.cancel().catch(() => {})
    const location = response.headers.get('location')
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
      throw new UpdateFailure(response.status === 404 && source.pathname.endsWith('/anc-stable.json') ? 'unpublished' : 'network')
    }
    const next = new URL(location, url)
    if (!validRedirect(next, source, channel)) throw new UpdateFailure('redirect')
    url = next
  }
  throw new UpdateFailure('redirect')
}

async function readResponse(response: Response, limit: number, accept: (chunk: Uint8Array) => Promise<void>): Promise<number> {
  const reader = response.body!.getReader()
  let bytes = 0
  try {
    if (Number(response.headers.get('content-length')) > limit) throw new UpdateFailure('size')
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) throw new UpdateFailure('size')
      await accept(value)
    }
    return bytes
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function fetchRelease(channel: Channel, abort: AbortSignal, fetcher = fetch): Promise<string> {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(18000)])
  const response = await request(assetUrl(channel), channel, signal, fetcher)
  const data: Uint8Array[] = []
  await readResponse(response, MAX_FEED, async chunk => { data.push(chunk) })
  return Buffer.concat(data).toString('utf8')
}

export async function checkBinary(path: string, release: Release): Promise<boolean> {
  try {
    const item = await stat(path)
    if (!item.isFile() || item.size !== release.size) return false
    const hash = createHash('sha256')
    for await (const buffer of createReadStream(path)) hash.update(buffer)
    return hash.digest('hex') === release.sha256
  } catch { return false }
}

export async function downloadBinary(channel: Channel, release: Release, directory: string, abort: AbortSignal,
  progress: (p: number) => void, fetcher = fetch): Promise<void> {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(12 * 60_000)])
  const path = join(directory, releaseName(release.version))
  const partial = path + '.part'
  const file = await open(partial, 'w', 0o600)
  try {
    try {
      const response = await request(assetUrl(channel, release.version), channel, signal, fetcher)
      const hash = createHash('sha256')
      let written = 0
      let last = -1
      await readResponse(response, release.size, async chunk => {
        signal.throwIfAborted()
        hash.update(chunk)
        await file.writeFile(chunk)
        written += chunk.byteLength
        const percent = Math.min(99, Math.floor(100 * written / release.size))
        if (percent !== last) progress(last = percent)
      })
      signal.throwIfAborted()
      if (written !== release.size || hash.digest('hex') !== release.sha256) throw new UpdateFailure('hash')
      await file.sync()
    } finally { await file.close() }
    signal.throwIfAborted()
    await rename(partial, path)
  } catch (error) {
    await unlink(partial).catch(() => {})
    throw error
  }
}
