import { lstatSync, realpathSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 三个构建目标共用项目下的 out/。只在构建前清理一次，避免旧分块混进安装包。
const root = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'))
const out = resolve(root, 'out')
const entry = lstatSync(out, { throwIfNoEntry: false })
if (entry) {
  if (!entry.isDirectory() || entry.isSymbolicLink() || realpathSync(out) !== out) {
    throw Error('无法确认项目构建目录，已停止清理')
  }
  rmSync(out, { recursive: true, maxRetries: 3 })
}
