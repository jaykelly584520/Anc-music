// 所有时间均来自音频时钟。暂停冻结，拖动后直接求目标帧，不启动额外的定时器。
export function lyricLight(time: number, start: number, end: number): number {
  if (time <= start || time >= end + .16 || end <= start) return 0
  const phase = time < end
    ? Math.min(1, (time - start) / Math.min(.08, (end - start) * .45))
    : 1 - (time - end) / .16
  return phase * phase * (3 - 2 * phase) * Math.min(1, (end - start) / .13)
}

// 逐音节的时间片仍分别着色，同一单词不在音节间换行。
const latinEdge = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Number}\p{Mark}'’\-]$/u
const latinStart = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Number}'’\-]/u
export function stickToPrevious(previous: string, next: string): boolean {
  if (!previous || !next || /\s$/u.test(previous)) return false
  return /^[，。！？、：；…）】》”’.,!?;:]/u.test(next) ||
    /[（【《“‘(]$/u.test(previous) || (latinEdge.test(previous) && latinStart.test(next))
}
