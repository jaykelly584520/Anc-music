import { useCallback, useEffect, useMemo, useState } from 'react'
import TrackList from '../components/TrackList'
import { usePlayer } from '../store'
import type { LocalTrack, Track } from '../types'
import { IconFolder, IconPlay } from '../components/Icons'

/** LocalTrack → Track 适配（供 TrackList / 播放队列使用） */
export function toTrack(t: LocalTrack): Track {
  return {
    guid: t.guid,
    title: t.title,
    artists: [{ guid: `local-artist:${t.artistName}`, name: t.artistName }],
    album: { guid: '', name: t.album || '本地音乐' },
    audioSpec: {
      format: t.ext.toUpperCase(),
      duration: t.duration,
      bitRate: t.bitRate,
      sampleRate: t.sampleRate,
      bitDepth: t.bitDepth,
      channels: t.channels
    },
    coverId: t.coverId,
    size: t.size,
    localPath: t.localPath
  }
}

interface LocalData {
  folders: string[]
  tracks: LocalTrack[]
}

export default function LocalMusic(): React.JSX.Element {
  const playQueue = usePlayer((s) => s.playQueue)
  const route = usePlayer(s => s.route)
  const filter = route.name === 'local' ? route.filter : undefined
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const currentGuid = index >= 0 ? queue[index]?.guid : undefined
  const [data, setData] = useState<LocalData | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (): Promise<void> => {
    setLoading(true)
    setError('')
    try {
      const res = await window.fn.local.list()
      if (res.ok) setData(res.data)
      else setError(res.msg || '读取本地曲库失败')
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取本地曲库失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    // 右键菜单里删除单曲后，主进程会广播 local:changed，这里同步刷新列表
    return window.fn.local.onLocalChanged(() => {
      void load()
    })
  }, [load])

  const addFolder = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const picked = await window.fn.local.chooseFolder()
      if (picked) {
        const res = await window.fn.local.addFolder(picked)
        if (res.ok) setData(res.data)
        else setError(res.msg || '添加文件夹失败')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加文件夹失败')
    } finally {
      setBusy(false)
    }
  }

  const rescan = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await window.fn.local.rescan()
      if (res.ok) setData(res.data)
      else setError(res.msg || '扫描本地音乐失败')
    } catch (e) {
      setError(e instanceof Error ? e.message : '扫描本地音乐失败')
    } finally {
      setBusy(false)
    }
  }

  const removeFolder = async (folder: string): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await window.fn.local.removeFolder(folder)
      if (res.ok) setData(res.data)
      else setError(res.msg || '移除文件夹失败')
    } catch (e) {
      setError(e instanceof Error ? e.message : '移除文件夹失败')
    } finally {
      setBusy(false)
    }
  }

  const tracks = useMemo(() => {
    const all = data?.tracks ?? []
    if (!filter) return all.map(toTrack)
    const label = filter.label.toLowerCase()
    return all.filter(t => (filter.kind === 'artist' ? t.artistName : t.album)?.trim().toLowerCase() === label).map(toTrack)
  }, [data, filter])

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">{filter?.label ?? '本地音乐'}</div>
          <div className="page-desc">
            {filter ? `本地${filter.kind === 'artist' ? '艺人' : '专辑'} · ${tracks.length} 首` : tracks.length ? `共 ${tracks.length} 首 · 来自 ${data?.folders.length ?? 0} 个文件夹` : '把电脑里的音乐文件夹加进来，和 NAS 曲库一起听'}
          </div>
        </div>
        {filter ? <button className="btn btn-ghost" onClick={() => usePlayer.getState().navigate({ name: 'local' })}>
          全部本地音乐
        </button> : (
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" onClick={() => void rescan()} disabled={busy || loading || !data?.folders.length}>
              {busy ? '正在扫描…' : '重新扫描'}
            </button>
            <button className="btn btn-primary" onClick={() => void addFolder()} disabled={busy || loading}>
              <IconFolder size={15} /> 添加文件夹
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="empty" role="alert" style={{ marginBottom: 12 }}>
          <div>{error}</div>
          <button className="btn btn-ghost" style={{ marginTop: 10 }} onClick={() => void (data ? rescan() : load())} disabled={loading || busy}>
            {data ? '重新扫描' : '重试'}
          </button>
        </div>
      )}

      {!filter && data && data.folders.length > 0 && (
        <div className="local-folders">
          {data.folders.map((f) => (
            <div key={f} className="local-folder">
              <IconFolder size={14} />
              <span className="lf-path" title={f}>
                {f}
              </span>
              <button className="lf-open" title="在资源管理器中打开" onClick={() => void window.fn.local.openFolder(f)}>
                <IconFolder size={14} />
              </button>
              <button className="lf-del" onClick={() => void removeFolder(f)} disabled={busy}>
                移除
              </button>
            </div>
          ))}
        </div>
      )}

      {tracks.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <button className="btn btn-ghost" onClick={() => playQueue(tracks, 0)}>
            <IconPlay size={15} /> 播放全部
          </button>
        </div>
      )}

      {loading ? (
        <div className="loading"><div className="spinner" />正在读取本地曲库…</div>
      ) : tracks.length > 0 ? (
        <TrackList tracks={tracks} currentGuid={currentGuid} onPlay={(i) => playQueue(tracks, i)} />
      ) : (
        !busy && !error && <div className="empty">{filter ? '本地曲库中没有匹配的歌曲' : data?.folders.length ? '没有找到可播放的音乐，添加音频文件后请重新扫描' : '点右上角「添加文件夹」，选择音乐所在的目录'}</div>
      )}
    </>
  )
}
