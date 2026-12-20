/** Only ordinary web pages can be embedded by the background renderer. */
export function backgroundUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!/^https?:\/\//i.test(text) || /[\u0000-\u001f\u007f]/.test(text)) return null
  try {
    const url = new URL(text)
    if (url.username || url.password || !url.hostname) return null
    return url.href
  } catch {
    return null
  }
}
