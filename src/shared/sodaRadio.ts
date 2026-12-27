export const SODA_FEEDS = { DEFAULT: '为你推荐', FAMILIAR: '熟悉', EXPLORE: '探索' } as const
export type SodaFeed = keyof typeof SODA_FEEDS
export type SodaStation = SodaFeed | `scene-${string}`

export function isSodaStation(value: unknown): value is SodaStation {
  return typeof value === 'string' && (Object.hasOwn(SODA_FEEDS, value) || /^scene-\d{1,30}$/.test(value))
}

export function playlistStation(guid: string): SodaStation | undefined {
  const key = guid.match(/^pl:qishui:p:(scene-\d{1,30})$/)?.[1]
  return isSodaStation(key) ? key : undefined
}
