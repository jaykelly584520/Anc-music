import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePlayer } from '../store'
import { canEditNas } from '../api'
import type { HealthGroup, HealthItem, HealthProgress, HealthReport } from '../types'

/**
 * 曲库体检（v2.11.2）
 *
 * 一眼看四项：没歌词 / 没封面 / 坏文件 / 重复曲目。
 * 本地和 NAS 分开扫：本地快（读文件头就够了），NAS 慢（每首都要问一次歌词接口），
 * 所以 NAS 那侧给了进度条和随时取消 —— 扫到一半想停就停，已经扫出来的照样出报告。
 * 「补抓歌词」只补本机歌词缓存，绝不替你去改 NAS 文件（没有那个接口，也不该动你的库）。
 */

type Tab = 'noLyric' | 'noCover' | 'bad' | 'dup'

const TAB_LABEL: Record<Tab, string> = {
  noLyric: '没歌词',
  noCover: '没封面',
  bad: '坏文件',
  dup: '重复曲目'
}

function fmtSize(n?: number): string {
  if (!n || n <= 0) return ''
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${Math.round(n / 1024)} KB`
}

export default function Health(): React.JSX.Element {
  const [reports, setReports] = useState<Partial<Record<'local' | 'nas', HealthReport>>>({})
  const isNas = usePlayer((s) => s.source === 'fnos')
  const [selection, setScope] = useState<'local' | 'nas'>('local')
  const scope = isNas ? selection : 'local'
  const [tab, setTab] = useState<Tab>('noLyric')
  const [busy, setBusy] = useState<'' | 'local' | 'nas' | 'fill'>('')
  const [progress, setProgress] = useState<HealthProgress | null>(null)
  const [fillInfo, setFillInfo] = useState<{ done: number; total: number; title: string } | null>(null)
  const [toast, setToast] = useState('')
  const [openGroup, setOpenGroup] = useState<string>('')

  const loadLatest = useCallback(async (): Promise<void> => {
    const res = await window.fn.health.latest()
    if (res.ok && res.data) setReports(res.data as Partial<Record<'local' | 'nas', HealthReport>>)
  }, [])

  useEffect(() => {
    void loadLatest()
    const off1 = window.fn.health.onProgress((p) => setProgress(p as HealthProgress))
    const off2 = window.fn.health.onFillProgress((p) =>
      setFillInfo(p as { done: number; total: number; title: string })
    )
    return () => {
      off1()
      off2()
    }
  }, [loadLatest])

  const scan = async (which: 'local' | 'nas'): Promise<void> => {
    if (busy || (which === 'nas' && (!isNas || !canEditNas()))) return
    setBusy(which)
    setProgress(null)
    setToast('')
    try {
      const res = await window.fn.health.scan(which)
      if (res.ok) {
        setReports((prev) => ({ ...prev, [which]: res.data as HealthReport }))
        const r = res.data as HealthReport
        setToast(
          `${which === 'local' ? '本地' : 'NAS'}体检完成：${r.scanned}/${r.total} 首，` +
            `没词 ${r.noLyric.length}、没封面 ${r.noCover.length}、坏文件 ${r.bad.length}、重复 ${r.dup.length} 组`
        )
      } else {
        setToast(res.msg || '体检失败')
      }
    } catch (e) {
      setToast(e instanceof Error ? e.message : '体检失败')
    } finally {
      setBusy('')
      setProgress(null)
    }
  }

  const cancel = async (): Promise<void> => {
    await window.fn.health.cancel()
    setToast('已请求停止：这一轮扫完手头这首就停（已扫出的照样出报告）')
  }

  const fixLyrics = async (): Promise<void> => {
    const r = reports[scope]
    if (!r || !r.noLyric.length || busy) return
    setBusy('fill')
    setFillInfo({ done: 0, total: r.noLyric.length, title: '' })
    try {
      const res = await window.fn.health.fixLyrics(
        r.noLyric.map((i) => ({
          title: i.title,
          artist: i.artist,
          durationSec: Math.round(Number(i.duration ?? 0))
        }))
      )
      if (res.ok) {
        const d = res.data as { total: number; hit: number; miss: number; cancelled: boolean }
        setToast(
          d.cancelled
            ? `补词中断：已补到 ${d.hit} 首`
            : `补词跑完：${d.total} 首里补到 ${d.hit} 首，${d.miss} 首三个在线源都没有（会记 7 天负缓存）`
        )
        /* 补完顺手重扫一遍本地：命中缓存的那批会从「没歌词」里消失 */
        if (scope === 'local') void scan('local')
      } else {
        setToast(res.msg || '补词失败')
      }
    } finally {
      setBusy('')
      setFillInfo(null)
    }
  }

  const reveal = (item: HealthItem): void => {
    if (item.path && item.scope === 'local') void window.fn.local.reveal(item.path)
  }

  const report = reports[scope]
  const list = useMemo<HealthItem[]>(() => {
    if (!report) return []
    if (tab === 'noLyric') return report.noLyric
    if (tab === 'noCover') return report.noCover
    return report.bad
  }, [report, tab])

  const pct = progress && progress.total > 0 ? Math.min(100, (progress.scanned / progress.total) * 100) : 0

  return (
    <>
      <div className="page-head">
        <div>
          <div className="page-title">曲库体检</div>
          <div className="page-desc">
            {isNas
              ? '检查本地与飞牛曲库的歌词、封面、音频文件和重复版本，可随时停止。'
              : '检查本地音乐的歌词、封面、音频文件和重复版本。'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {(busy === 'local' || busy === 'nas') && (
            <button className="btn btn-ghost" onClick={() => void cancel()}>
              取消
            </button>
          )}
          <button className="btn btn-ghost" onClick={() => void scan('local')} disabled={Boolean(busy)}>
            扫本地
          </button>
          {isNas && (
            <button className="btn" onClick={() => void scan('nas')} disabled={Boolean(busy)}>
              扫 NAS
            </button>
          )}
        </div>
      </div>

      {(busy === 'local' || busy === 'nas' || busy === 'fill') && (
        <div className="health-progress">
          <div className="hp-line">
            <span>
              {busy === 'fill'
                ? `补抓歌词 ${fillInfo?.done ?? 0}/${fillInfo?.total ?? 0}`
                : progress
                  ? `${progress.scanned}/${progress.total} · ${progress.message}`
                  : '准备中…'}
            </span>
            <span className="hp-pct">
              {busy === 'fill'
                ? `${Math.round(((fillInfo?.done ?? 0) / Math.max(1, fillInfo?.total ?? 1)) * 100)}%`
                : `${Math.round(pct)}%`}
            </span>
          </div>
          <div className="hp-bar">
            <div
              style={{
                width: `${
                  busy === 'fill'
                    ? Math.round(((fillInfo?.done ?? 0) / Math.max(1, fillInfo?.total ?? 1)) * 100)
                    : pct
                }%`
              }}
            />
          </div>
        </div>
      )}

      {toast && <div className="health-toast">{toast}</div>}

      <div className="health-scope">
        {(['local', 'nas'] as const).filter((s) => isNas || s === 'local').map((s) => {
          const r = reports[s]
          return (
            <button
              key={s}
              className={`health-scope-btn${scope === s ? ' active' : ''}`}
              onClick={() => setScope(s)}
            >
              {s === 'local' ? '本地音乐' : 'NAS 曲库'}
              {r ? <span className="hs-num">{r.total}</span> : <span className="hs-num">未扫</span>}
            </button>
          )
        })}
      </div>

      {report ? (
        <>
          <div className="health-cards">
            <div className="health-card" onClick={() => setTab('noLyric')}>
              <div className="hc-num">{report.noLyric.length}</div>
              <div className="hc-label">没歌词</div>
              {report.onlineOnly > 0 && <div className="hc-sub">另有 {report.onlineOnly} 首靠在线词补位</div>}
            </div>
            <div className="health-card" onClick={() => setTab('noCover')}>
              <div className="hc-num">{report.noCover.length}</div>
              <div className="hc-label">没封面</div>
            </div>
            <div className="health-card" onClick={() => setTab('bad')}>
              <div className="hc-num">{report.bad.length}</div>
              <div className="hc-label">坏文件</div>
            </div>
            <div className="health-card" onClick={() => setTab('dup')}>
              <div className="hc-num">{report.dup.length}</div>
              <div className="hc-label">重复组</div>
            </div>
          </div>

          <div className="health-meta">
            扫描 {report.scanned}/{report.total} 首 · {new Date(report.finishedAt || report.startedAt).toLocaleString('zh-CN')}
            {report.cancelled ? ' · 中途取消' : ''}
            {report.note ? ` · ${report.note}` : ''}
          </div>

          <div className="health-tabs">
            {(['noLyric', 'noCover', 'bad', 'dup'] as Tab[]).map((t) => (
              <button key={t} className={`health-tab${tab === t ? ' active' : ''}`} onClick={() => setTab(t)}>
                {TAB_LABEL[t]}
                <span>
                  {t === 'noLyric'
                    ? report.noLyric.length
                    : t === 'noCover'
                      ? report.noCover.length
                      : t === 'bad'
                        ? report.bad.length
                        : report.dup.length}
                </span>
              </button>
            ))}
            {tab === 'noLyric' && report.noLyric.length > 0 && (
              <button className="btn btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => void fixLyrics()} disabled={Boolean(busy)}>
                一键补抓歌词
              </button>
            )}
          </div>

          {tab === 'dup' ? (
            <div className="health-list">
              {report.dup.length === 0 && <div className="empty">没有发现重复</div>}
              {report.dup.map((g: HealthGroup) => (
                <div key={g.key + g.title} className="health-dup">
                  <div className="hd-row" onClick={() => setOpenGroup((v) => (v === g.key ? '' : g.key))}>
                    <div>
                      <div className="hd-title">
                        {g.title} <span className="hd-count">{g.items.length} 首</span>
                      </div>
                      <div className="hd-reason">{g.reason}</div>
                    </div>
                    <span className="hd-caret">{openGroup === g.key ? '收起' : '展开'}</span>
                  </div>
                  {openGroup === g.key && (
                    <div className="hd-items">
                      {g.items.map((i) => (
                        <div key={i.guid + (i.path ?? '')} className="hr">
                          <div className="hr-main">
                            <div className="hr-title" title={i.title}>
                              {i.title}
                            </div>
                            <div className="hr-sub" title={i.path}>
                              {i.artist}
                              {i.size ? ` · ${fmtSize(i.size)}` : ''}
                              {i.path ? ` · ${i.path}` : ''}
                            </div>
                          </div>
                          {i.scope === 'local' && i.path && (
                            <button className="hr-act" onClick={() => reveal(i)}>
                              定位
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="health-list">
              {list.length === 0 && <div className="empty">这一类没问题</div>}
              {list.map((i) => (
                <div key={i.guid + (i.path ?? '')} className="hr">
                  <div className="hr-main">
                    <div className="hr-title" title={i.title}>
                      {i.title}
                    </div>
                    <div className="hr-sub" title={i.path}>
                      {i.artist}
                      {i.duration ? ` · ${Math.round(i.duration)}s` : ''}
                      {i.size ? ` · ${fmtSize(i.size)}` : ''} · {i.reason}
                    </div>
                  </div>
                  {i.path && i.scope === 'local' && (
                    <button className="hr-act" onClick={() => reveal(i)}>
                      定位
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="empty">
          {scope === 'local'
            ? '还没扫过本地曲库 —— 点右上角「扫本地」，几千首也就几秒'
            : '还没扫过 NAS —— 逐曲查歌词会慢，建议先扫本地，NAS 挑空闲时跑并随时可取消'}
        </div>
      )}
    </>
  )
}
