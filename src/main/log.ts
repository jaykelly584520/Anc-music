import { app } from 'electron'
import { appendFileSync, existsSync, statSync, truncateSync } from 'node:fs'
import { join } from 'node:path'

/** 开发期（未打包）或显式 ANC_DEBUG=1 时输出到 stdout；正式包保持安静 */
const DEBUG = !app.isPackaged || process.env['ANC_DEBUG'] === '1'

const MAX_LOG_BYTES = 512 * 1024
let logPath: string | null = null

function resolveLogPath(): string | null {
  if (logPath) return logPath
  try {
    logPath = join(app.getPath('userData'), 'anc-music.log')
    return logPath
  } catch {
    return null
  }
}

function appendLine(line: string): void {
  const file = resolveLogPath()
  if (!file) return
  try {
    if (existsSync(file) && statSync(file).size > MAX_LOG_BYTES) truncateSync(file, 0)
    appendFileSync(file, line + '\n')
  } catch {
    /* 日志失败不影响主流程 */
  }
}

/** 过程日志：只在开发期输出，正式包直接丢弃 */
export function debugLog(...args: unknown[]): void {
  if (!DEBUG) return
  console.log(...args)
}

/** 异常日志：除 stdout（开发期）外，同时落到 userData/anc-music.log，便于线上排查 */
export function warnLog(tag: string, e?: unknown): void {
  let detail = ''
  if (e instanceof Error) detail = e.stack ?? e.message
  else if (e !== undefined) detail = String(e)
  const line = `[${new Date().toISOString()}] ${tag}${detail ? ' ' + detail : ''}`
  if (DEBUG) console.error(line)
  appendLine(line)
}
