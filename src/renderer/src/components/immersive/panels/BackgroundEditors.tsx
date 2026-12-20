import { useState } from 'react'
import { usePlayer } from '../../../store'
import { backgroundUrl } from '../../../backgroundUrl'

export function BackgroundPicture({ mode, hasImage }: { mode: 'monet' | 'nomand'; hasImage: boolean }) {
  const setTuning = usePlayer(s => s.setImmersiveBgTuning)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const change = async (clear: boolean) => {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      if (clear) {
        await window.fn.monetImage.clear()
        setTuning({ monetSource: 'cover-derived', nomandSource: 'cover-derived' })
      } else {
        const url = await window.fn.monetImage.choose()
        if (url) setTuning(mode === 'monet' ? { monetSource: 'uploaded-global' } : { nomandSource: 'uploaded-global' })
      }
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="fol-row fol-row-line">
        <span className="fol-row-label">{hasImage ? '自定义图片' : '尚未选图'}</span>
        <div className="imm-pn-btns">
          <button type="button" disabled={busy} className="imm-pn-btn" onClick={() => void change(false)}>
            {hasImage ? '更换图片' : '选择图片'}
          </button>
          {hasImage && <button type="button" className="imm-pn-btn" disabled={busy} onClick={() => void change(true)}>清除</button>}
        </div>
      </div>
      <p className="imm-pn-note" role="status">
        {failed ? '未能更新图片。请选择不超过 24 MB 的有效图片。' : '莫奈与漫游共用这张图片。未选图时使用歌曲封面。'}
      </p>
    </>
  )
}

export function EmbeddedBackgrounds() {
  const tuning = usePlayer(s => s.immersiveBgTuning)
  const add = usePlayer(s => s.addImmBgUrl)
  const update = usePlayer(s => s.updateImmBgUrl)
  const remove = usePlayer(s => s.deleteImmBgUrl)
  const choose = usePlayer(s => s.selectImmBgUrl)
  const [draft, setDraft] = useState('')
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [error, setError] = useState('')
  const reset = () => {
    setDraft('')
    setNote('')
    setEditing(null)
    setError('')
  }
  const save = () => {
    const url = backgroundUrl(draft)
    if (!url) return setError('请填写以 http:// 或 https:// 开头的网页地址，地址中不能含有账号密码。')
    if (tuning.immBgUrls.some(it => it.url === url && it.id !== editing)) return setError('这个地址已在列表中，可直接选用。')
    if (editing) update(editing, { url, note: note.trim() || url })
    else add(url, note)
    reset()
  }
  return (
    <form className="imm-pn-group imm-pn-embed" onSubmit={event => { event.preventDefault(); save() }}>
      <div className="imm-pn-group-title">网页背景</div>
      {tuning.immBgUrls.length > 0 && <div className="imm-pn-urllist">
        {tuning.immBgUrls.map(it => (
          <div key={it.id} className="imm-pn-urlrow" data-on={it.id === tuning.immBgUrlSel ? '1' : '0'}>
            <button type="button" className="imm-pn-urlpick" title={it.url}
              aria-pressed={it.id === tuning.immBgUrlSel} onClick={() => choose(it.id)}>
              <b>{it.note}</b>
              {it.note !== it.url && <span>{it.url}</span>}
            </button>
            <button type="button" className="imm-pn-mini" onClick={() => {
              setEditing(it.id)
              setDraft(it.url)
              setNote(it.note === it.url ? '' : it.note)
              setError('')
            }}>编辑</button>
            <button type="button" className="imm-pn-mini" onClick={() => {
              if (editing === it.id) reset()
              remove(it.id)
            }}>移除</button>
          </div>
        ))}
      </div>}
      <label className="imm-pn-field">
        <span>网页地址</span>
        <input className="imm-pn-input" inputMode="url" spellCheck={false} autoComplete="off"
          aria-invalid={!!error} placeholder="https://…" value={draft}
          onChange={e => { setDraft(e.target.value); setError('') }} />
      </label>
      <label className="imm-pn-field">
        <span>名称</span>
        <input className="imm-pn-input" placeholder="选填" maxLength={100} value={note}
          onChange={e => setNote(e.target.value)} />
      </label>
      <p role="status" className="imm-pn-note">{error || '只添加可信网站。部分网站不允许嵌入，未添加网页时使用歌曲封面。'}</p>
      <div className="imm-pn-btns">
        <button className="imm-pn-btn" type="submit" disabled={!draft.trim()}>{editing ? '保存修改' : '添加并使用'}</button>
        {editing && <button className="imm-pn-btn" type="button" onClick={reset}>取消</button>}
      </div>
    </form>
  )
}
