import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomic } from '../../writeAtomic'

/**
 * 平台凭据仓库（v2.10.134）
 *
 * Folia 的做法：网易的 cookie 由 @neteasecloudmusicapienhanced/api 自己落盘，
 * QQ / 酷狗 / 波点 / 汽水各有一个 safeStorage 加密的 session 仓库。
 * 这里做同一件事：把所有平台的 cookie 串放进一个 safeStorage 加密的文件，
 * 明文永不落盘。键名约定：`<platformId>` = cookie 串，`kugou:device` = 设备 mid。
 */
export class ApiSessions {
  private file: string
  private bag: Record<string, string> = {}

  constructor() {
    this.file = join(app.getPath('userData'), 'platforms-sessions.bin')
    this.load()
  }

  private load(): void {
    try {
      if (!existsSync(this.file)) return
      const raw = readFileSync(this.file, 'utf8').trim()
      if (!raw) return
      if (raw.startsWith('plain:')) {
        this.bag = JSON.parse(raw.slice(6)) as Record<string, string>
        if (safeStorage.isEncryptionAvailable()) this.flush()
        else unlinkSync(this.file)
        return
      }
      if (safeStorage.isEncryptionAvailable()) {
        this.bag = JSON.parse(safeStorage.decryptString(Buffer.from(raw, 'base64'))) as Record<string, string>
      }
    } catch {
      this.bag = {}
    }
  }

  private flush(): void {
    try {
      if (!safeStorage.isEncryptionAvailable()) return
      const encoded = safeStorage.encryptString(JSON.stringify(this.bag)).toString('base64')
      writeAtomic(this.file, encoded)
    } catch {
      /* 写盘失败不影响本次会话 */
    }
  }

  get(key: string): string {
    return this.bag[key] ?? ''
  }

  set(key: string, value: string): void {
    this.bag[key] = value
    this.flush()
  }

  clear(key: string): void {
    if (!(key in this.bag)) return
    delete this.bag[key]
    this.flush()
  }
}
