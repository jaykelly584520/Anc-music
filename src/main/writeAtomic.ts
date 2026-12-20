import { randomUUID } from 'node:crypto'
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** 在同一目录完成后替换。写入失败时，保留上一次完整的文件。 */
export function writeAtomic(file: string, contents: string | Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true })
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(temp, contents, { mode: 0o600, flag: 'wx' })
    renameSync(temp, file)
  } catch (error) {
    try { unlinkSync(temp) } catch { /* 可能尚未创建 */ }
    throw error
  }
}
