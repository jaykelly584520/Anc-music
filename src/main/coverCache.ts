import { readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

export const validCoverSize = (value: string): boolean =>
  value === '' || (/^[1-9]\d{0,3}$/.test(value) && Number(value) <= 8192)

export function coverName(id: string, size: string): string | null {
  if (!id || id.length > 1024 || !validCoverSize(size)) return null
  const base = /^[a-zA-Z0-9_-]{1,160}$/.test(id)
    ? id
    : 'key_' + createHash('sha256').update(id).digest('hex')
  return base + '@' + size + '.img'
}

export type CoverEntry = { path: string; size: number; mtime: number }

// A cover being written or evicted may disappear during enumeration.
export async function listCovers(dir: string): Promise<CoverEntry[]> {
  const names = (await readdir(dir, { withFileTypes: true }))
    .filter(entry => entry.isFile() && /^(?:lc_[a-f0-9]{32}|[a-z0-9_-]+@\d{0,4})\.img$/i.test(entry.name))
  const entries: CoverEntry[] = []
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(6, names.length) }, async () => {
    while (cursor < names.length) {
      const path = join(dir, names[cursor++].name)
      try {
        const info = await stat(path)
        if (info.isFile()) entries.push({ path, size: info.size, mtime: info.mtimeMs })
      } catch { /* skip unavailable files */ }
    }
  }))
  return entries
}

export async function clearCovers(dir: string): Promise<void> {
  const entries = await listCovers(dir)
  let failed = 0
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(4, entries.length) }, async () => {
    while (cursor < entries.length) {
      try { await unlink(entries[cursor++].path) }
      catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') failed++ }
    }
  }))
  if (failed) throw new Error('有 ' + failed + ' 张封面正在使用，请稍后重试')
}
