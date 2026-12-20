import { useLayoutEffect, useRef, useState } from 'react'
import { openAppleMusic } from '../applePlayback'
import { useApplePanel } from '../applePanel'
import { useWebChoice } from '../favoriteActions'
import { useOverlayLayer } from '../hooks/overlayStack'
import { usePlayer } from '../store'
import { artistNames, coverKey } from '../utils'
import Cover from './Cover'
import './removeTrack.css'

/** 官网账号收藏与本机标记分开确认。打开链接或关闭播放器不能证明账号已修改。 */
export default function AppleHeartDialog() {
  const choice = useWebChoice()
  const covered = useApplePanel(s => s.visible)
  const active = usePlayer(s => s.source === 'apple')
  const ref = useRef<HTMLDialogElement>(null)
  const [opened, setOpened] = useState(false)
  const [error,setError] = useState('')
  const cancel = () => choice?.finish(false)
  useOverlayLayer('apple-heart', !!choice && !covered, cancel)
  useLayoutEffect(() => { setOpened(false); setError('') }, [choice])
  useLayoutEffect(() => {
    if (!choice) return
    if (!active) { choice.finish(false); return }
    if (covered) return
    const el = ref.current!
    el.showModal()
    return () => el.close()
  },[choice,active,covered])
  if (!choice || !active || covered) return null
  const {track,liked} = choice
  const open = async () => {
    setError('')
    try { await openAppleMusic(track); setOpened(true) }
    catch { setError('无法打开 Apple Music，请检查网络或切换到系统浏览器。') }
  }
  return <dialog ref={ref} className="remove-track apple-heart" aria-labelledby="apple-heart-title"
    data-keep-open onKeyDown={e => e.stopPropagation()} onCancel={e => {e.preventDefault();cancel()}}>
    <section>
      <h2 id="apple-heart-title">{liked ? '加入本机喜欢' : '从本机喜欢中移除'}</h2>
      <div className="remove-song">
        <span><Cover coverId={coverKey(track)} size={80} /></span>
        <div><strong>{track.title}</strong><small>Apple Music · {artistNames(track)}</small></div>
      </div>
      <p>Apple 账号的星标需要你在官网{liked ? '点亮' : '取消'}。完成后回到这里更新本机标记。Anc 无法自动核验官网结果。</p>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button onClick={cancel}>取消</button>
        <button className={opened ? '' : 'web-primary'} onClick={() => void open()}>{opened ? '重新打开' : '打开歌曲'}</button>
        <button className={opened ? 'web-primary' : ''} onClick={() => choice.finish(true)}>{opened ? '更新本机' : '仅改本机'}</button>
      </footer>
    </section>
  </dialog>
}
