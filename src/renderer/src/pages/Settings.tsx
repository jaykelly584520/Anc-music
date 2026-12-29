import { useEffect, useRef, useState } from 'react'
import { usePlayer, type ImmTuning } from '../store'
import AccountHub, { sourceTitle } from '../components/accounts/AccountHub'
import Slider from '../components/Slider'
import { usePreference } from '../usePreference'
import { useTranslationFirst } from '../useLyricPresentation'
import { SungText } from '../components/SungText'
import type { AppConfig, CollageEffect, LyricSourceMode } from '../types'
import { STYLE_LABEL } from '../components/immersive/registry'
import { Choices, Row, Switch } from './SettingsControls'
import UpdateSettings from './UpdateSettings'
import AboutAnc from './AboutAnc'
import { useUpdateBadge } from '../updates'
import './preferences.css'
import { IconFolder } from '../components/Icons'

/** v2.11.0 均衡器：10 段中心频率（与 analyser.ts 的 EQ_FREQS 同口径） */
const EQ_FREQ_LABEL = ['31.5', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']
/** 常用预设：值都是 dB（-12..+12），整数好记也好手调 */
const EQ_PRESETS: [string, number[]][] = [
  ['平坦', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ['人声', [-1, -1, 0, 1, 3, 4, 3, 1, 0, -1]],
  ['流行', [1, 2, 1, 0, -1, 0, 1, 2, 2, 1]],
  ['摇滚', [2, 3, 2, 1, 0, -1, -1, 0, 2, 3]],
  ['低音增强', [6, 5, 3, 1, 0, 0, 0, 0, 0, -1]],
  ['古典', [0, 0, 0, 0, 0, 1, 2, 2, 1, 1]]
]

const COLLAGE_EFFECTS: [CollageEffect, string][] = [
  ['drift', '漂移'],
  ['dissolve', '消散'],
  ['wave', '波浪'],
  ['fly', '飞入飞出']
]

interface CacheStats {
  count: number
  bytes: number
  dir: string
}

/** 在线歌词缓存统计（v2.10.195） */
interface LyricCacheInfo {
  count: number
  hitCount: number
  missCount: number
  bytes: number
  dir: string
}

interface LocalData {
  folders: string[]
  tracks: { guid: string; title: string; localPath: string }[]
}

const fmtBytes = (b: number): string => {
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`
  if (b >= 1024) return `${(b / 1024).toFixed(0)} KB`
  return `${b} B`
}

function Playback(): React.JSX.Element {
  const crossfade = usePlayer(s => s.crossfadeSec)
  const remember = usePlayer(s => s.config.rememberPlayback !== false)
  const eqOn = usePlayer(s => s.eqOn)
  const bands = usePlayer(s => s.eqBands)
  const { setCrossfadeSec, patchConfig, setEqOn, setEqBand, setEqBands } = usePlayer.getState()
  return <>
    <section className="section">
      <h2>播放</h2>
      <Row name="记住播放进度" hint="启动时恢复上次的队列和位置，保持暂停。">
        <Switch name="记住播放进度" checked={remember} change={v => void patchConfig({ rememberPlayback: v })} />
      </Row>
      <Row name="交叉淡入淡出" hint="切歌时平滑过渡。单曲循环时自动暂停此效果。">
        <Choices name="交叉淡入淡出" value={crossfade} options={[[0, '关'], [1, '1 秒'], [3, '3 秒'], [5, '5 秒'], [8, '8 秒']]} change={setCrossfadeSec} />
      </Row>
    </section>
    <section className="section">
      <Row name="均衡器" hint={eqOn ? '调节十个频段，或选择适合当前音乐的预设。' : '关闭时保留上次的调节值。'}>
        <Switch name="均衡器" checked={eqOn} change={setEqOn} />
      </Row>
      {eqOn && <div className="pref-eq">
        <div className="eq-presets" role="group" aria-label="均衡器预设">
          {EQ_PRESETS.map(([name, values]) => {
            const active = values.every((v, i) => Math.abs((bands[i] ?? 0) - v) < 0.01)
            return <button key={name} aria-pressed={active} className={active ? 'eq-chip active' : 'eq-chip'}
              onClick={() => setEqBands(values)}>{name}</button>
          })}
        </div>
        <div className="eq-bands">{EQ_FREQ_LABEL.map((label, i) => {
          const db = bands[i] ?? 0
          const hz = label.replace('k', ' k') + (label.endsWith('k') ? 'Hz' : ' Hz')
          return <div className="eq-band" key={label}>
            <span className="eq-hz">{hz}</span>
            <Slider ariaLabel={hz + ' 增益'} value={db} min={-12} max={12} step={0.5}
              onChange={v => setEqBand(i, v)} format={v => v.toFixed(1) + ' dB'} />
            <span className="eq-db">{db > 0 ? '+' : ''}{db.toFixed(1)} dB</span>
          </div>
        })}</div>
      </div>}
    </section>
  </>
}

const sourceHint = {
  auto: '优先使用歌曲自带的歌词，缺失或不匹配时在线查找。',
  local: '仅读取本地文件、个人曲库和已保存的逐字歌词，关闭在线匹配。',
  online: '使用音乐平台提供的歌词，跳过本地和个人曲库的歌词文件。'
}
function Lyrics(): React.JSX.Element {
  const source = usePlayer(s => s.lyricSourceMode)
  const current = usePlayer(s => s.queue[s.index])
  const loading = usePlayer(s => s.lyricLoading)
  const hasLyrics = usePlayer(s => Boolean(s.lyrics.length || s.previewLyrics.length))
  const style = usePlayer(s => s.immersiveStyle)
  const presentation = usePlayer(s => s.immersiveTuning[style]?.presentation ?? 'motion')
  const { refetchLyric, setLyricSourceMode, setImmersiveTuning } = usePlayer.getState()
  const [mode, setMode] = usePreference('anc.lyric.mode', 'sweep')
  const [follow, setFollow] = usePreference('anc.lyric.follow', 'spring')
  const [rest, setRest] = usePreference('anc.lyric.interlude', 'yes')
  const [light, setLight] = usePreference('anc.lyric.light', 'soft')
  const [translation, setTranslation] = usePreference('anc.lyric.translation', 'yes')
  const [translationFirst, setTranslationFirst] = useTranslationFirst()
  const [px, setPx] = usePreference('anc.lyric.px', '16')
  const size = Math.max(12, Math.min(34, Number(px) || 16))
  const [result, setResult] = useState('')
  const revision = useRef(0)
  useEffect(() => { revision.current++; setResult('') }, [current?.guid, source])
  async function refresh(): Promise<void> {
    const id = ++revision.current
    setResult('')
    const before = usePlayer.getState()
    try {
      await refetchLyric()
      if (revision.current !== id) return
      const after = usePlayer.getState()
      if ((before.lyrics !== after.lyrics && after.lyrics.length) || (before.previewLyrics !== after.previewLyrics && after.previewLyrics.length)) {
        setResult('歌词已更新')
      } else setResult(after.lyrics.length || after.previewLyrics.length ? '未找到更合适的歌词，已保留当前版本。' : '未找到匹配的歌词。')
    } catch { if (revision.current === id) setResult('暂时无法刷新，请稍后再试。') }
  }
  return <>
    <section className="section">
      <h2>普通歌词</h2>
      <div className="pref-lyric-preview" data-lyric-light={mode === 'sweep' ? light : 'off'} aria-label="普通歌词预览">
        <span style={{ fontSize: size }}>
          {mode === 'sweep'
            ? <SungText text="月光落在安静的海面" time={0} endTime={9} previewTime={4.53} light={light !== 'off'} />
            : '月光落在安静的海面'}
        </span>
        {translation === 'yes' && <small>有译文时显示在下方</small>}
      </div>
      <Row name="高亮方式" hint={mode === 'sweep' ? '缺少逐字时间时，根据整句时长估算。' : '唱到这一句时整行点亮。'}>
        <Choices name="高亮方式" value={mode} options={[[ 'sweep', '逐字' ], [ 'line', '整句' ]]} change={setMode} />
      </Row>
      {mode === 'sweep' && <Row name="逐字浮光" hint="高亮沿歌词移动，长音轻轻上浮，字尾留有余光。">
        <Choices name="逐字浮光" value={light} options={[[ 'off', '关闭' ], [ 'soft', '轻柔' ], [ 'bright', '明亮' ]]} change={setLight} />
      </Row>}
      <Row name="换行动画" hint="连续演唱时跟随，拖动进度或点选歌词时立即定位。">
        <Choices name="换行动画" value={follow} options={[[ 'spring', '弹性' ], [ 'glide', '平滑' ], [ 'fixed', '即时' ]]} change={setFollow} />
      </Row>
      <Row name="前奏与间奏" hint="在较长的停顿中显示律动光点和下一句倒计时。">
        <Switch name="前奏与间奏" checked={rest!=='no'} change={v=>setRest(v?'yes':'no')} />
      </Row>
      <Row name="歌词字号">
        <div className="pref-size">
          <button aria-label="缩小歌词" disabled={size <= 12} onClick={() => setPx(String(size - 1))}>−</button>
          <output aria-label="歌词字号">{size}</output>
          <button aria-label="放大歌词" disabled={size >= 34} onClick={() => setPx(String(size + 1))}>+</button>
        </div>
      </Row>
      <Row name={translationFirst ? '显示原文副行' : '显示译文'}>
        <Switch name={translationFirst ? '显示原文副行' : '显示译文'} checked={translation === 'yes'} change={v => setTranslation(v ? 'yes' : 'no')} />
      </Row>
      <Row name="主歌词与译文互换" hint="普通歌词与特效歌词共用，没有译文的句子保留原文。">
        <Switch name="主歌词与译文互换" checked={translationFirst} change={setTranslationFirst} />
      </Row>
    </section>
    <section className="section">
      <h2>特效歌词</h2>
      <Row name={STYLE_LABEL[style]} hint="每种样式单独记忆，可在播放页切换样式。">
        <Choices<ImmTuning['presentation']> name="特效歌词显示" value={presentation}
          options={[[ 'motion', '原版动效' ], [ 'sweep', '清晰逐字' ], [ 'line', '整句阅读' ]]}
          change={v => setImmersiveTuning({ presentation: v })} />
      </Row>
    </section>
    <section className="section">
      <h2>歌词来源</h2>
      <Row name="匹配方式" hint={sourceHint[source]}>
        <Choices<LyricSourceMode> name="歌词来源" value={source}
          options={[[ 'auto', '自动' ], [ 'local', '仅用自带' ], [ 'online', '仅用在线' ]]} change={setLyricSourceMode} />
      </Row>
      {current && <Row name={current.title} hint={<span role="status">{loading ? '正在匹配歌词…' : result || (hasLyrics ? '歌词与歌曲不符时，可重新匹配。' : '暂无歌词')}</span>}>
        <button className="btn btn-ghost" disabled={loading} onClick={() => void refresh()}>
          {loading ? '匹配中…' : source === 'local' ? '重新读取' : '重新匹配'}
        </button>
      </Row>}
    </section>
  </>
}

function Appearance(): React.JSX.Element {
  const config = usePlayer(s => s.config)
  const patch = usePlayer(s => s.patchConfig)
  const [size, setSize] = usePreference('anc.ui.size', document.documentElement.dataset.uiSize ?? 'small')
  const effects: CollageEffect[] = config.collageEffects?.length ? config.collageEffects : ['dissolve']
  return <>
    <section className="section">
      <h2>界面</h2>
      <Row name="主题">
        <div role="group" aria-label="主题" className="pref-themes">
          {([['system','跟随系统'],['light','浅色'],['dark','深色']] as const).map(([id, label]) =>
            <button key={id} aria-pressed={config.theme === id} onClick={() => void patch({ theme: id })}>
              <span className={'pref-theme ' + id} aria-hidden="true"><i /><i /><i /></span>
              {label}
            </button>)}
        </div>
      </Row>
      <Row name="界面字号" hint="歌词大小可在「歌词」中单独调整。">
        <Choices name="界面字号" value={size} options={[[ 'small', '小' ], [ 'medium', '中' ], [ 'large', '大' ]]}
          change={v => { document.documentElement.dataset.uiSize = v; setSize(v) }} />
      </Row>
    </section>
    <section className="section">
      <h2>推荐封面墙</h2>
      <Row name="动态封面" hint="关闭后保留静态拼贴，减少画面移动。">
        <Switch name="动态封面" checked={!config.collagePaused} change={v => void patch({ collagePaused: !v })} />
      </Row>
      {!config.collagePaused && <>
        <Row name="动效" hint="可组合选择，至少保留一种。">
          <div className="seg" role="group" aria-label="封面动效">
            {COLLAGE_EFFECTS.map(([effect, label]) => {
              const active = effects.includes(effect)
              return <button key={effect} aria-pressed={active} className={active ? 'active' : ''}
                disabled={active && effects.length === 1} onClick={() => void patch({
                  collageEffects: active ? effects.filter(v => v !== effect) : [...effects, effect]
                })}>{label}</button>
            })}
          </div>
        </Row>
        <Row name="动效速度">
          <Choices<NonNullable<AppConfig['collageSpeed']>> name="动效速度" value={config.collageSpeed ?? 'normal'}
            options={[[ 'slow', '慢' ], [ 'normal', '适中' ], [ 'fast', '快' ]]} change={v => void patch({ collageSpeed: v })} />
        </Row>
      </>}
    </section>
  </>
}

function Storage(): React.JSX.Element {
  const limit = usePlayer(s => s.config.coverCacheLimitGB ?? 2)
  const patch = usePlayer(s => s.patchConfig)
  const [covers, setCovers] = useState<CacheStats | null>(null)
  const [lyrics, setLyrics] = useState<LyricCacheInfo | null>(null)
  const [local, setLocal] = useState<LocalData | null>(null)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    setFailed(false)
    const load = async (task: Promise<{ ok?: boolean; data?: unknown }>, setter: (data: any) => void): Promise<void> => {
      try {
        const result = await task
        if (!result?.ok || !result.data) throw new Error()
        if (active) setter(result.data)
      } catch { if (active) { setter(null); setFailed(true) } }
    }
    void load(window.fn.coverCache.stats(), setCovers)
    void load(window.fn.lyrics.cacheStats(), setLyrics)
    void load(window.fn.local.list(), setLocal)
    const off = window.fn.local.onLocalChanged(() => setReload(n => n + 1))
    return () => { active = false; off() }
  }, [reload])
  async function run(name: string, action: () => Promise<{ok?:boolean; msg?:string} | null>, confirm?: string): Promise<void> {
    if (busy || (confirm && !window.confirm(confirm))) return
    setBusy(name)
    setNotice('')
    try {
      const res = await action()
      if (!res) return
      if (!res.ok) setNotice(res.msg || name + '失败，请重试。')
      else setNotice(name + '完成')
      setReload(n => n + 1)
    } catch { setNotice(name + '失败，请检查文件权限后重试。') }
    finally { setBusy('') }
  }
  const disabled = Boolean(busy)
  const unknown = failed ? '暂时无法读取' : '正在统计…'
  return <>
    {failed && <div className="pref-feedback" role="alert">部分信息暂时不可用。<button onClick={() => setReload(n => n + 1)}>重新读取</button></div>}
    {(busy || notice) && <div className="pref-feedback" role="status">{busy ? '正在' + busy + '…' : notice}</div>}
    <section className="section">
      <h2>本地音乐</h2>
      <Row name="音乐文件夹" hint={!local ? unknown : local.folders.length
        ? local.folders.length + ' 个文件夹 · ' + local.tracks.length + ' 首歌曲'
        : '添加后，可在侧栏的「本地音乐」中播放。'}>
        {Boolean(local?.folders.length) && <button className="btn btn-ghost" disabled={disabled}
          onClick={() => void run('扫描', window.fn.local.rescan)}>重新扫描</button>}
        <button className="btn btn-primary" disabled={disabled} onClick={() => void run('添加文件夹', async () => {
          const dir = await window.fn.local.chooseFolder()
          return dir ? window.fn.local.addFolder(dir) : null
        })}><IconFolder size={14} /> 添加文件夹</button>
      </Row>
      {local?.folders.map(f => <Row key={f} name={<span className="pref-path" title={f}>{f}</span>}>
        <button className="btn btn-ghost" disabled={disabled} onClick={() => void run('移除文件夹',
          () => window.fn.local.removeFolder(f), '从曲库移除以下文件夹？电脑中的音乐文件会保留。\n' + f)}>移除</button>
      </Row>)}
    </section>
    <section className="section">
      <h2>缓存</h2>
      <Row name="专辑封面" hint={covers ? covers.count + ' 张 · ' + fmtBytes(covers.bytes) : unknown}>
        <button className="btn btn-ghost" disabled={disabled || !covers?.count} onClick={() => void run('清理封面',
          window.fn.coverCache.clear, '清理本机封面缓存？下次浏览时会重新下载封面。')}>清理封面</button>
      </Row>
      {covers && <div className="pref-meter" aria-hidden="true"><i style={{ width: Math.min(100, covers.bytes / (limit * 1024 ** 3) * 100) + '%' }} /></div>}
      <Row name="封面缓存上限" hint="达到上限后自动清理较早的封面。">
        <Choices name="封面缓存上限" value={limit} options={[1,2,3,4,5].map(n => [n, n + ' GB'])}
          change={v => void patch({ coverCacheLimitGB: v })} />
      </Row>
      <Row name="在线歌词" hint={lyrics ? lyrics.hitCount + ' 首已匹配 · ' + fmtBytes(lyrics.bytes) : unknown}>
        <button className="btn btn-ghost" disabled={disabled || !lyrics?.count} onClick={() => void run('清理歌词',
          window.fn.lyrics.cacheClear, '清理在线歌词缓存？与歌曲一起保存的歌词文件会保留。')}>清理歌词</button>
      </Row>
    </section>
  </>
}

function System(): React.JSX.Element {
  const tray = usePlayer(s => s.config.minimizeToTray)
  const patch = usePlayer(s => s.patchConfig)
  const [gpu, setGpu] = useState<{ accelerated: boolean; fails: number } | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    void window.fn.app.gpuInfo().then(setGpu).catch(() => setError('暂时无法读取显示模式'))
  }, [])
  async function retryGpu(): Promise<void> {
    if (pending || !window.confirm('将重启播放器并尝试硬件加速。现在重启？')) return
    setPending(true)
    try {
      const result = await window.fn.app.gpuRetry()
      if (!result.ok) throw new Error()
    } catch {
      setError('暂时无法切换，请稍后重试。')
      setPending(false)
    }
  }
  return <>
    <section className="section">
      <h2>系统</h2>
      <Row name="关闭窗口后保留在托盘" hint={tray ? '音乐会继续播放，可从托盘菜单退出。' : '关闭窗口时同时退出播放器。'}>
        <Switch name="关闭窗口后保留在托盘" checked={tray} change={v => void patch({ minimizeToTray: v })} />
      </Row>
      <Row name="图形加速" hint={error || (!gpu ? '正在读取…' : gpu.accelerated ? '特效歌词会根据播放流畅度自动调节画质。' : '已切换到兼容模式，部分视觉效果会简化。')}>
        {gpu?.accelerated && <span className="pref-status">硬件加速</span>}
        {gpu && !gpu.accelerated && <button className="btn btn-ghost" disabled={pending}
          onClick={() => void retryGpu()}>{pending ? '正在重启…' : '重试硬件加速'}</button>}
      </Row>
      <details className="pref-keys">
        <summary>键盘快捷键</summary>
        <dl>{[
          ['播放或暂停','空格'], ['快退或快进 5 秒','← / →'], ['上一首或下一首','Ctrl + ← / →'],
          ['调节音量','− / +'], ['静音','M'], ['喜欢或取消喜欢','L'],
          ['全屏特效歌词','F'], ['刷新曲库','F5']
        ].map(([name, key]) => <div key={name}><dt>{name}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
      </details>
    </section>
    <UpdateSettings />
    <AboutAnc />
  </>
}

const groups = ['音源与账号', '播放', '歌词', '外观', '存储', '系统与更新'] as const
export default function Settings(): React.JSX.Element {
  const [group, setGroup] = useState<typeof groups[number]>(groups[0])
  const available = useUpdateBadge()
  const source = usePlayer(s => s.source)
  const signedIn = usePlayer(s => s.authed)
  const root = useRef<HTMLDivElement>(null)
  const select = (id: typeof group): void => {
    setGroup(id)
    root.current?.closest('.content-scroll')?.scrollTo({ top: 0, behavior: 'instant' })
  }
  return <div className="preferences" ref={root}>
    <header className="pref-head">
      <h1>设置</h1>
      {group !== groups[0] && <button type="button" className="pref-source" onClick={() => select(groups[0])}>
        {source === 'fnos' && !signedIn ? '选择音源' : <>当前音源 <strong>{sourceTitle(source)}</strong></>}
      </button>}
    </header>
    <nav aria-label="设置分类">
      {groups.map(label => <button key={label} aria-pressed={group === label}
        onClick={() => select(label)}>{label}{available && label === '系统与更新' && <span className="update-dot" aria-label="有可用更新" />}</button>)}
    </nav>
    <div className="pref-pages">
      <section hidden={group !== '音源与账号'}><AccountHub visible={group === groups[0]} /></section>
      {group === '播放' && <Playback />}
      {group === '歌词' && <Lyrics />}
      {group === '外观' && <Appearance />}
      {group === '存储' && <Storage />}
      {group === '系统与更新' && <System />}
    </div>
  </div>
}

