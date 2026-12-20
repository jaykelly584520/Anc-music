import { liveAudioPlaying, liveAudioTime, usePlayer } from '../store'
import { streamUrl } from '../utils'
import type { Track } from '../types'

/**
 * 音频分析层（离线 · 整首）
 *
 * 与之前的 AnalyserNode 实时频谱不是二选一，而是两层：
 *  - 实时层：analyser.ts，永远在，供频谱条 / 封面环 / 光尘即时用；
 *  - 离线层：本文件，把整首歌拉下来 decode 成 PCM，在 Worker 里算出一张「拍点时间表」，
 *    于是画面可以按拍预排、可以在安静段落不出拍、可以按底鼓/军鼓/踩镲分别驱动。
 *
 * 缓存按 guid 落在 IndexedDB 里，同一首歌只算一次。拿不到表时全部特效自动退回实时层。
 */

export interface Beat {
  /** 秒 */
  t: number
  /** 强度 0–1 */
  s: number
  /** 三频带占比（底鼓 / 军鼓 / 踩镲） */
  lo: number
  mid: number
  hi: number
}

export interface BeatTable {
  guid: string
  /** 整曲时长（秒） */
  dur: number
  /** 估算 BPM */
  bpm: number
  /** 整曲动感系数 0.45–1：越乱越低，特效据此整体收力 */
  groove: number
  beats: Beat[]
  envelope?: { fps: number; db: Float32Array; top: number; onsets: Uint32Array }
}

const DB_NAME = 'anc-beats'
const STORE = 'tables'
const VERSION = 1

let dbPromise: Promise<IDBDatabase | null> | null = null
function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, VERSION)
      req.onupgradeneeded = () => {
        const d = req.result
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'guid' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

async function readCache(guid: string): Promise<BeatTable | null> {
  const d = await openDb()
  if (!d) return null
  return new Promise((resolve) => {
    try {
      const req = d.transaction(STORE, 'readonly').objectStore(STORE).get(guid)
      req.onsuccess = () => resolve((req.result as BeatTable | undefined) ?? null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function writeCache(t: BeatTable): Promise<void> {
  const d = await openDb()
  if (!d) return
  try {
    d.transaction(STORE, 'readwrite').objectStore(STORE).put(t)
  } catch {
    // 缓存写不进只影响下次重算，不影响当前
  }
}

/** 当前这一首的表；没算好之前是 null，特效就是实时层那一套 */
let currentGuid = ''
type BeatMode = 'off' | 'analyzed' | 'on'
let currentMode: BeatMode = 'off'
let currentTable: BeatTable | null = null
export function readBeatTable(guid: string): BeatTable | null {
  return currentTable?.guid === guid && currentMode !== 'off' ? currentTable : null
}
const pending = new Set<string>()
const failed = new Set<string>()

/**
 * 拍点脉冲：给 canvas 特效每帧读，不经过 React，不触发重渲染。
 * value 0–1，按 0.16s 时间常数衰减；lo/hi 是本次重音的频带侧重。
 */
export const beatPulse = { value: 0, lo: 0, hi: 0, groove: 1 }

let worker: Worker | null = null
function getWorker(): Worker {
  if (!worker) worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  return worker
}

/**
 * 拉整首音频 → decodeAudioData 拿 PCM → Worker 算拍点 → 落缓存。
 * 全程只在空闲时跑，一次一首，失败一次就不再对同一首反复尝试。
 */
async function analyze(track: Track, port: number): Promise<void> {
  const guid = track.guid
  if (pending.has(guid) || failed.has(guid)) return
  pending.add(guid)
  const started = Date.now()
  try {
    const url = track.localPath
      ? `http://127.0.0.1:${port}/local/stream?p=${encodeURIComponent(track.localPath)}`
      : streamUrl(port, guid)
    const bytes = await window.fn.beatAudio(url)
    if (!bytes) throw new Error('audio unavailable')
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayBufferLike)
    const ab = u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? (u8.buffer as ArrayBuffer) : u8.slice().buffer
    if (ab.byteLength < 64 * 1024) throw new Error('audio too small')

    const ac = new AudioContext()
    let decoded: AudioBuffer
    try {
      decoded = await ac.decodeAudioData(ab)
    } finally {
      void ac.close().catch(() => undefined)
    }

    // 用 set 复制成独立数组：既不动 AudioBuffer 自己的内存，也保证是同一 realm 的纯 TypedArray
    const src = decoded.getChannelData(0)
    const pcm = new Float32Array(src.length)
    pcm.set(src)
    const sampleRate = decoded.sampleRate
    const dur = decoded.duration

    const result = await new Promise<Omit<BeatTable, 'guid' | 'dur'>>((resolve, reject) => {
      const w = getWorker()
      const id = `${guid}:${Date.now()}`
      const onMsg = (ev: MessageEvent): void => {
        const d = ev.data as Partial<BeatTable> & { id: string; ok: boolean; error?: string }
        if (d.id !== id) return
        w.removeEventListener('message', onMsg)
        if (d.ok) resolve({ bpm: d.bpm ?? 0, groove: d.groove ?? 0.5, beats: d.beats ?? [], envelope: d.envelope })
        else reject(new Error(d.error ?? 'worker failed'))
      }
      w.addEventListener('message', onMsg)
      // 不用 transfer：经 IPC 拿到的字节在跨 context 复制后 transfer 会报 DataCloneError，
      // 一次复制几十 MB 对一首歌只发生一次，代价可接受。
      w.postMessage({ id, pcm, sampleRate })
    })

    const table: BeatTable = { guid, dur, ...result }
    await writeCache(table)
    if (currentGuid === guid && currentMode !== 'off') currentTable = table
    if (typeof console !== 'undefined') {
      console.info(
        `[anc-beats] ${track.title} · ${table.bpm || '—'} BPM · ${table.beats.length} 拍 · 动感 ${table.groove.toFixed(2)} · ${Date.now() - started}ms`
      )
    }
  } catch (err) {
    failed.add(guid)
    if (typeof console !== 'undefined') console.warn('[anc-beats] 分析失败', track.title, err)
  } finally {
    pending.delete(guid)
  }
}

/** 切歌时调用：先把缓存里的表挂上，没有就在后台算 */
export function focusTrack(track: Track | undefined, port: number, mode: BeatMode): void {
  const guid = track?.guid ?? ''
  if (guid === currentGuid && mode === currentMode) return
  currentMode = mode
  currentGuid = guid
  currentTable = null
  beatPulse.value = 0
  beatPulse.lo = 0
  beatPulse.hi = 0
  if (!track || mode === 'off') return
  void readCache(guid).then((t) => {
    if (currentGuid !== guid || currentMode !== mode) return
    if (t && t.beats?.length) {
      currentTable = t
      if (t.envelope) return
    }
    // Wrong-source requests can send a third-party song ID to the NAS. For
    // online streams use only the live spectrum already available in the player.
    if (mode === 'on' && (track.localPath || (!track.onlineOnly && (track.sourcePlatform ?? 'fnos') === 'fnos'))) {
      void analyze(track, port)
    }
  })
}

/** 拍点时钟：只在全屏里跑，按播放进度把脉冲推上去 */
let clockRaf = 0
let clockOn = false
function tick(): void {
  clockRaf = requestAnimationFrame(tick)
  const st = usePlayer.getState()
  const t = liveAudioPlaying() ? liveAudioTime() : st.currentTime
  const table = currentTable
  if (!table || !st.playing) {
    beatPulse.value *= 0.9
    return
  }
  const beats = table.beats
  // 二分找最近一次已经发生的拍
  let lo = 0
  let hi = beats.length - 1
  let idx = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (beats[m].t <= t) {
      idx = m
      lo = m + 1
    } else hi = m - 1
  }
  if (idx < 0) {
    beatPulse.value *= 0.9
    return
  }
  const b = beats[idx]
  const age = t - b.t
  if (age > 0.6) {
    beatPulse.value *= 0.9
    return
  }
  const g = b.s * Math.exp(-age / 0.16) * table.groove
  // 只升不降地写，避免同一拍被下一帧重复压低
  if (g > beatPulse.value) {
    beatPulse.value = g
    beatPulse.lo = b.lo
    beatPulse.hi = b.hi
  } else {
    beatPulse.value = Math.max(g, beatPulse.value * 0.88)
  }
  beatPulse.groove = table.groove
}

export function startBeatClock(): void {
  if (clockOn) return
  clockOn = true
  clockRaf = requestAnimationFrame(tick)
}
export function stopBeatClock(): void {
  clockOn = false
  cancelAnimationFrame(clockRaf)
}
export function beatTableReady(): boolean {
  return Boolean(currentTable)
}
