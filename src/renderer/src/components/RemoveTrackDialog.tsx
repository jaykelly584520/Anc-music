import { useLayoutEffect, useRef, useState } from 'react'
import { canEditNas, markTrackRemoved } from '../api'
import { useOverlayLayer } from '../hooks/overlayStack'
import type { PlatformSource } from '../platformLibrary'
import { sourceMode } from '../source'
import { usePlayer, type CtxMenu } from '../store'
import { removalFor, trackOrigin, type Removal } from '../trackRemoval'
import { artistNames, coverKey } from '../utils'
import { sourceTitle } from './accounts/AccountHub'
import Cover from './Cover'
import './removeTrack.css'

export function originName(origin: string) {
  if (origin === 'local') return '本地音乐'
  return Object.hasOwn(sourceMode, origin) ? sourceTitle(origin as PlatformSource) : '其他音源'
}

type Props = {
  ctx: CtxMenu
  plan: Removal
  done: (message?: string) => void
}

export default function RemoveTrackDialog({ ctx, plan, done }: Props) {
  const { track } = ctx
  const { kind, origin, position } = plan
  const label = originName(origin)
  const local = kind === 'local'
  const nas = kind === 'nas'
  const [trash, setTrash] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [opened] = useState(() => usePlayer.getState())
  const cancel = () => { if (!lock.current) done() }
  useOverlayLayer('track-delete', true, cancel)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('button')?.focus()
    return () => el.close()
  }, [])
  const path = local ? track.localPath : nas && typeof track.audioSpec?.path === 'string' ? track.audioSpec.path : ''
  const confirm = async () => {
    if (lock.current || kind === 'unavailable') return
    lock.current = true
    setBusy(true)
    try {
      const state = usePlayer.getState()
      const now = removalFor(ctx, state.queue, state.source)
      if (now.kind !== kind || now.origin !== origin || now.position !== position ||
          (kind === 'queue' && opened.queue !== state.queue) ||
          (nas && (!canEditNas(track.guid) || state.nasRev !== opened.nasRev))) {
        throw new Error('曲库或播放队列已更新，请重新选择歌曲')
      }
      if (kind === 'queue') {
        state.discardTracks((_, i) => i === position)
        done('已从播放队列删除')
      } else if (local) {
        const result = await window.fn.local.removeTrack(track.localPath!, trash)
        if (!result.ok) throw new Error(result.msg || '本地音乐删除失败')
        state.discardTracks(t => trackOrigin(t) === 'local' && t.localPath === track.localPath)
        done(result.data?.trashed ? '文件已移到系统回收站' : '已从本地音乐移除')
      } else if (nas) {
        const result = await window.fn.nas.removeTrack(track.guid, path || undefined)
        if (!result.ok) throw new Error(result.msg || '飞牛文件删除失败')
        markTrackRemoved(track.guid)
        state.discardTracks(t => t.guid === track.guid && trackOrigin(t) === 'fnos')
        state.bumpNas()
        done('已删除飞牛曲库中的文件')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请刷新后重试')
      setBusy(false)
      lock.current = false
    }
  }
  return <dialog ref={dialog} className="remove-track" aria-labelledby="remove-title"
    aria-describedby="remove-detail" data-keep-open onKeyDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); cancel() }}
    onClick={e => { if (e.target === e.currentTarget) cancel() }}>
    <section>
      <h2 id="remove-title">{nas ? '删除飞牛上的文件？' : local ? '从本地音乐删除？' : '从播放队列删除？'}</h2>
      <div className="remove-song">
        <span><Cover coverId={coverKey(track)} size={80} /></span>
        <div><strong dir="auto">{track.title}</strong><small>{label} · {artistNames(track)}</small></div>
      </div>
      {path && <div className="remove-path" dir="auto">{path}</div>}
      {local && <label><input type="checkbox" checked={trash} disabled={busy} onChange={e => setTrash(e.target.checked)} />
        同时将文件移到系统回收站</label>}
      <p id="remove-detail">{nas ? '将删除飞牛上的音频文件，并移除队列中的同一首歌。能否恢复取决于飞牛的回收站设置。'
        : local ? (trash ? '音频文件将离开原文件夹，同时移除队列中的这首歌。' : '保留电脑里的原文件。重新扫描文件夹后，这首歌可能再次出现。')
        : '仅删除队列中的这一项。' + label + '的曲库、歌单和收藏都会保留。'}</p>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} onClick={cancel}>{error ? '关闭' : '取消'}</button>
        {!error && <button disabled={busy} className="remove-confirm" onClick={() => void confirm()}>
          {busy ? '正在删除…' : nas ? '删除飞牛文件' : local ? (trash ? '移到回收站' : '从曲库移除') : '从队列删除'}
        </button>}
      </footer>
    </section>
  </dialog>
}
