import { app } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomic } from '../writeAtomic'
import type { PlatformId, PlatformLink } from './types'

/**
 * 平台登录记录（v2.10.133）
 *
 * 只存「谁登录了、什么时候登的、头像地址」这类给人看的信息。
 * 真正的凭据 —— cookie / localStorage / 令牌 —— 全部留在 Electron 自己的
 * 加密会话分区里（persist:anc-plat-<id>），这个文件里一个字都不写。
 */
export class PlatformVault {
  private file: string
  private data: Partial<Record<PlatformId, PlatformLink>> = {}

  constructor() {
    this.file = join(app.getPath('userData'), 'platforms.json')
    this.load()
  }

  private load(): void {
    try {
      if (!existsSync(this.file)) return
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Record<PlatformId, PlatformLink>>
      if (raw && typeof raw === 'object') this.data = raw
    } catch {
      this.data = {}
    }
  }

  private flush(): void {
    try {
      writeAtomic(this.file, JSON.stringify(this.data))
    } catch {
      /* 写不进去不影响本次登录 */
    }
  }

  get(id: PlatformId): PlatformLink | undefined {
    return this.data[id]
  }

  set(id: PlatformId, link: Omit<PlatformLink, 'since'>, newLogin = false): PlatformLink {
    const prev = this.data[id]
    const next: PlatformLink = { ...link, since: !newLogin && prev?.account === link.account ? prev.since : Date.now() }
    this.data[id] = next
    this.flush()
    return next
  }

  delete(id: PlatformId): void {
    if (!(id in this.data)) return
    delete this.data[id]
    this.flush()
  }
}
