import type { Track } from './types'
import type { SodaStation } from '../../shared/sodaRadio'

type Queue = { queue: Track[]; index: number; playOrder: number[] }
type Source = (station: SodaStation) => Promise<Track[]>

function mix<T>(list: T[]): void {
  for (let i = list.length - 1; i > 0; --i) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
}

function remaining({ index, playOrder }: Queue): number {
  const position = playOrder.indexOf(index)
  return position < 0 ? Infinity : playOrder.length - position - 1
}

// Keep the current song, user-inserted "play next" and the order already shown in the queue.
// Retire only old, already played entries on very long listening sessions.
function append(state: Queue, tracks: Track[], shuffle: boolean): Queue {
  let { queue, index, playOrder } = state
  const position = playOrder.indexOf(index)
  if (position > 160) {
    const kept = playOrder.slice(position - 100)
    queue = kept.map(i => queue[i])
    playOrder = queue.map((_, i) => i)
    index = 100
  }
  const tail = tracks.map((_, i) => queue.length + i)
  if (shuffle) mix(tail)
  return { queue: queue.concat(tracks), index, playOrder: playOrder.concat(tail) }
}

/** One controller per radio queue. FM batches have no numerical page or total. */
export function createSodaQueue(station: SodaStation, fetchBatch: Source, catalog?: () => Promise<SodaStation[]>) {
  let scenes: SodaStation[] | undefined
  let sceneIndex = 0
  // The default feed can return almost the same twenty songs repeatedly. Only
  // shuffle in the general feed may draw from the platform's own scene list.
  async function nextScene(): Promise<SodaStation> {
    if (!scenes) scenes = [...new Set(await catalog!())]
    if (!scenes.length) return 'EXPLORE'
    if (sceneIndex >= scenes.length) sceneIndex = 0
    if (sceneIndex === 0) mix(scenes)
    return scenes[sceneIndex++]
  }
  const seen = new Set<string>()
  let job: Promise<void> | undefined
  let retryAfter = 0
  const remember = (guid: string): void => {
    seen.add(guid)
    if (seen.size > 800) seen.delete(seen.values().next().value!)
  }
  async function fill(read: () => Queue | undefined, commit: (change: Queue) => void, shuffle: boolean) {
    let duplicates = 0
    let diversify = false
    for (let page = 0; page < 10; ++page) {
      const before = read()
      if (!before || remaining(before) >= 120) return
      let tracks: Track[]
      try {
        const channel = diversify ? await nextScene() : station
        if (!read()) return
        tracks = await fetchBatch(channel)
      } catch {
        if (read()) retryAfter = Date.now() + 15000
        return
      }
      const current = read()
      if (!current) return
      current.queue.forEach(t => remember(t.guid))
      const fresh: Track[] = []
      for (const track of tracks) {
        if (track.sourcePlatform !== 'qishui' || !track.guid || seen.has(track.guid)) continue
        remember(track.guid)
        fresh.push(track)
      }
      if (shuffle && station === 'DEFAULT' && catalog && tracks.length && fresh.length < tracks.length * .6) {
        diversify = true
      }
      if (!fresh.length) {
        if (!tracks.length || ++duplicates >= 2) {
          retryAfter = Date.now() + 30000
          return
        }
        continue
      }
      duplicates = 0
      commit(append(current, fresh, shuffle))
    }
  }
  return {
    station,
    ensure(read: () => Queue | undefined, commit: (change: Queue) => void, shuffle: boolean): Promise<void> {
      if (job) return job
      const state = read()
      if (!state || remaining(state) > 40 || Date.now() < retryAfter) return Promise.resolve()
      job = fill(read, commit, shuffle).finally(() => { job = undefined })
      return job
    }
  }
}
