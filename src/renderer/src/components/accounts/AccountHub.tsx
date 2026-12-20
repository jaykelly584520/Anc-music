import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePlayer } from '../../store'
import { SELF_HOSTED, type PlatformSource } from '../../platformLibrary'
import { openAppleMusic, useAppleMode, useAppleRegion } from '../../applePlayback'
import { sourceMode } from '../../source'
import { api, prepareLibrary, resetLibraryCache, type LibrarySeed } from '../../api'
import { brandIconOf } from './brandIcons'

/** 选择音源只预览其状态，确认连接后才切换当前曲库。 */

type PlatformId = PlatformSource

interface Meta {
  id: PlatformId
  name: string
  color: string
  mark: string
}

const CATEGORIES: [string, PlatformId[]][] = [
  ['个人曲库', ['fnos']],
  ['在线音乐', ['netease', 'kugou', 'qq', 'qishui', 'apple']],
  ['试听', ['bodian']],
  ['网页播放器', ['ytmusic', 'spotify']],
  ['自建服务器', ['navidrome', 'subsonic', 'audiostation', 'emby', 'jellyfin']]
]
const ORDER = CATEGORIES.flatMap(([, ids]) => ids)
const sectionFor = (id: PlatformId): string | undefined => CATEGORIES.find(([, ids]) => ids[0] === id)?.[0]

const META: Record<PlatformId, Meta> = {
  fnos: { id: 'fnos', name: '飞牛', color: '#12A8D8', mark: '飞' },
  apple: { id: 'apple', name: 'Apple Music', color: '#FA2B56', mark: 'A' },
  netease: { id: 'netease', name: '网易云', color: '#E60026', mark: '云' },
  kugou: { id: 'kugou', name: '酷狗', color: '#2C6BF3', mark: 'K' },
  qq: { id: 'qq', name: 'QQ音乐', color: '#1EBE4C', mark: 'Q' },
  bodian: { id: 'bodian', name: '波点', color: '#1FBFA8', mark: '波' },
  ytmusic: { id: 'ytmusic', name: 'YT Music', color: '#F5194C', mark: 'Y' },
  spotify: { id: 'spotify', name: 'Spotify', color: '#1ED760', mark: 'S' },
  qishui: { id: 'qishui', name: '汽水音乐', color: '#1F5C4A', mark: '汽' },
  navidrome: { id: 'navidrome', name: 'Navidrome', color: '#3E63DD', mark: 'N' },
  subsonic: { id: 'subsonic', name: 'Subsonic', color: '#2BB3F3', mark: 'S' },
  audiostation: { id: 'audiostation', name: 'Audio Station', color: '#1AAE9F', mark: '群' },
  emby: { id: 'emby', name: 'Emby', color: '#52B54B', mark: 'E' },
  jellyfin: { id: 'jellyfin', name: 'Jellyfin', color: '#A55EEA', mark: 'J' }
}

export function sourceTitle(id: PlatformSource): string { return META[id]?.name ?? '飞牛' }

/** 自建服务器的地址提示（地址填根地址，不填端口走默认） */
const SERVER_HINT: Partial<Record<PlatformId, string>> = {
  navidrome: 'http://192.168.1.5:4533',
  subsonic: 'http://192.168.1.5:4040',
  audiostation: 'http://192.168.1.5:5000',
  emby: 'http://192.168.1.5:8096',
  jellyfin: 'http://192.168.1.5:8096'
}

/** 主进程 platforms:list 返回的平台视图 */
interface RemoteView {
  id: PlatformId
  name: string
  color: string
  mark: string
  linked: boolean
  verified: boolean
  account: string
  detail: string
  avatar?: string
  since?: number
  homeUrl: string
  methods: string
}

function AppleProfile({ view, busy, note, logout }: {
  view: RemoteView; busy: boolean; note: string; logout: () => Promise<void>
}): React.JSX.Element {
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')
  const [mode, setMode] = useAppleMode()
  const [region, setRegion] = useAppleRegion()
  const browser = mode === 'browser'
  const verify = useCallback(async () => {
    setChecking(true)
    setMessage('')
    try {
      const res = await window.fn.platforms.sync('apple')
      if (!res.ok) setMessage(res.msg)
    } catch {
      setMessage('暂时无法确认登录状态，可稍后重试。')
    } finally { setChecking(false) }
  }, [])
  const opened = useRef(false)
  useEffect(() => {
    if (view.verified) setMessage('')
    if (browser || opened.current || !view.linked) return
    opened.current = true
    if (!view.verified) void verify()
  }, [view.linked, view.verified, verify, browser])
  const open = async (target: 'home' | 'library' | 'login'): Promise<void> => {
    setMessage('')
    try { await openAppleMusic(target) } catch { setMessage('无法打开 Apple Music，请切换播放方式后再试。') }
  }
  const label = browser ? '系统浏览器中的 Apple 账户' : view.verified ? view.account : 'Apple 账户'
  return (
    <div className="ac-profile ac-apple">
      <div className="ac-profile-meta">
        <div className="apple-options" role="group" aria-label="Apple Music 播放方式">
          {[['window','官方窗口'],['browser','系统浏览器'],['preview','Anc 内试听']].map(([value,text]) =>
            <button key={value} type="button" aria-pressed={mode === value}
              onClick={() => { setMode(value); setMessage('') }}>{text}</button>)}
        </div>
        <div className="ac-profile-name">{label}</div>
        <div className="ac-profile-sub" role="status">
          {browser ? '登录和退出均在浏览器完成，使用浏览器中已有的订阅。'
            : view.verified ? <><i className="ac-dot is-live" /> 官方窗口已登录，订阅状态以 Apple Music 为准。</>
            : checking ? '正在检查 Apple Music 会话…' : '在 Apple 官方页面完成登录和双重认证。'}
        </div>
        <div className="ac-profile-acts">
          <button type="button" className="btn btn-primary" disabled={busy}
            onClick={() => void open(browser || view.verified ? 'home' : 'login')}>
            {browser ? '打开 Apple Music ↗' : view.verified ? '打开官方播放器 ↗' : '登录 Apple 账户 ↗'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void open('library')}>我的资料库 ↗</button>
          {!browser && <button type="button" className="btn btn-ghost" disabled={busy || checking} onClick={() => void verify()}>
            {checking ? '验证中…' : '验证账号'}
          </button>}
          {!browser && view.linked && <button type="button" className="ac-link" disabled={busy || checking}
            onClick={() => { setMessage(''); void logout() }}>退出登录</button>}
        </div>
        <label className="apple-region">榜单与播放地区
          <select value={region} disabled={busy} onChange={e => {
            setRegion(e.target.value)
            resetLibraryCache()
            if (usePlayer.getState().source === 'apple') usePlayer.getState().bumpNas()
          }}>
            <option value="cn">中国大陆</option><option value="tw">台湾</option>
          </select>
        </label>
        <div className="ac-profile-sub">{mode === 'preview' ? '在 Anc 内播放公开试听片段，可随时切回官方播放。'
          : '选歌后在 Apple Music 页面点播放。若官方窗口无法播放整曲，可改用系统浏览器。'}</div>
        {(message || (!view.verified && note)) && <div className="ac-note" role="status">{message || note}</div>}
      </div>
    </div>
  )
}

/** 走真扫码接口的平台 */
const QR_PLATFORMS: PlatformId[] = ['netease', 'kugou', 'qishui']
/** 有真实歌词接口的平台 */
const LYRIC_PLATFORMS: PlatformId[] = ['netease', 'kugou', 'qq', 'qishui']

interface QrInfo {
  key: string
  url: string
  img: string
  expireIn: number
}

interface LyricView {
  title: string
  artist: string
  format: string
  lineCount: number
  wordLevel: boolean
  hasTranslation: boolean
  lines: { time: number; text: string; translation?: string }[]
}

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/**
 * 平台标识：v2.10.196 起换成各家官方图标（见 brandIcons.ts）。
 * 万一某个来源没有图标，才退回「品牌色圆底 + 首字」，不会留空白。
 */
function Mark({ p, big }: { p: Meta; big?: boolean }): React.JSX.Element {
  const icon = brandIconOf(p.id)
  if (icon) {
    return (
      <span
        className={`ac-mark has-img${big ? ' ac-mark-big' : ''}`}
        aria-hidden="true"
        title={p.name}
      >
        <img className="ac-mark-img" src={icon} alt="" draggable={false} />
      </span>
    )
  }
  return (
    <span
      className={`ac-mark${big ? ' ac-mark-big' : ''}`}
      style={{ background: p.color }}
      aria-hidden="true"
    >
      {p.mark}
    </span>
  )
}

const fmtSince = (ts?: number): string => {
  if (!ts) return ''
  const d = new Date(ts)
  const p2 = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}

export default function AccountHub({ visible = true }: { visible?: boolean }): React.JSX.Element {
  const config = usePlayer((s) => s.config)
  const user = usePlayer((s) => s.user)
  const authed = usePlayer((s) => s.authed)
  const login = usePlayer((s) => s.login)
  const logout = usePlayer((s) => s.logout)
  const forgetLogin = usePlayer((s) => s.forgetLogin)
  const authError = usePlayer((s) => s.authError)
  const bumpNas = usePlayer((s) => s.bumpNas)
  /** 当前音源（v2.10.196：切换入口搬到这里，账号页即音源切换页） */
  const source = usePlayer((s) => s.source)
  const hasQueue = usePlayer(s => s.queue.length > 0)
  const [appleMode] = useAppleMode()
  const setSource = usePlayer((s) => s.setSource)

  const [sel, setSel] = useState<PlatformId>(source)
  const panel = useRef(0)
  const [checking, setChecking] = useState(false)
  const [editing, setEditing] = useState(false)
  const [srvLoading, setSrvLoading] = useState(false)
  const [webQuery, setWebQuery] = useState('')
  const [busy, setBusy] = useState(false)

  /** 在设置页内显示检测、加载和失败信息。切换成功后进入曲库首页。 */
  const [switchNote, setSwitchNote] = useState('')

  /** 自建服务器表单（切到哪台就读哪台的已存配置，密码只回「已保存」） */
  const [srvBase, setSrvBase] = useState('')
  const [srvUser, setSrvUser] = useState('')
  const [srvPass, setSrvPass] = useState('')
  const [srvHasPass, setSrvHasPass] = useState(false)
  const [srvMsg, setSrvMsg] = useState('')
  const [srvBusy, setSrvBusy] = useState(false)

  // ---- 飞牛表单 ----
  const [baseUrl, setBaseUrl] = useState(config.baseUrl || '')
  const [username, setUsername] = useState(config.username || '')
  const [password, setPassword] = useState('')
  const [accessCode, setAccessCode] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [keepLogin, setKeepLogin] = useState(config.keepLogin === true)
  const [rememberUser, setRememberUser] = useState(config.rememberUser === true)
  const [cleared, setCleared] = useState(false)
  const nasUrl = usePlayer(s => s.baseUrl)

  // ---- 其它平台 ----
  const [views, setViews] = useState<Partial<Record<PlatformId, RemoteView>>>({})
  const [pending, setPending] = useState<PlatformId | null>(null)
  const [note, setNote] = useState('')
  const [viewError, setViewError] = useState(false)
  const viewRev = useRef(0)
  const paneRef = useRef<HTMLDivElement>(null)
  // ---- 扫码登录（网易云 / 酷狗 真接口）----
  const [qr, setQr] = useState<QrInfo | null>(null)
  const [qrMsg, setQrMsg] = useState('')
  const qrGen = useRef(0)
  useEffect(() => {
    if (sel !== 'qishui' || !qr) return
    return () => { void window.fn.platforms.qrCancel(sel, qr.key).catch(() => {}) }
  }, [sel, qr])
  useEffect(() => {
    if (!visible) {
      panel.current++
      setChecking(false)
      ++qrGen.current
      setQr(null)
      setQrMsg('')
    }
  }, [visible])
  useEffect(() => {
    if (!visible) return
    const active = paneRef.current?.parentElement?.querySelector<HTMLButtonElement>('.ac-row.is-on')
    active?.scrollIntoView({block:'nearest', inline:'nearest'})
  }, [sel, visible])

  // ---- 歌词接口自检 ----
  const [lyricQ, setLyricQ] = useState('')
  const [lyricBusy, setLyricBusy] = useState(false)
  const [lyricView, setLyricView] = useState<LyricView | null>(null)
  const [lyricMsg, setLyricMsg] = useState('')

  const reload = useCallback(async (): Promise<void> => {
    const request = ++viewRev.current
    try {
      const res = await window.fn.platforms.list()
      if (request !== viewRev.current) return
      if (!res.ok) throw new Error()
      setViewError(false)
      const map: Partial<Record<PlatformId, RemoteView>> = {}
      for (const v of res.data as RemoteView[]) map[v.id] = v
      setViews(map)
    } catch {
      if (request === viewRev.current) setViewError(true)
    }
  }, [])

  useEffect(() => {
    void reload()
    const off = window.fn.platforms.onChanged(() => void reload())
    return () => {
      panel.current++
      viewRev.current++
      qrGen.current++
      off()
    }
  }, [reload])

  /* 切到某台自建服务器时，把它已存的地址/账号读回来（密码不回显，只记「已保存」） */
  useEffect(() => {
    if (!SELF_HOSTED.includes(sel)) return undefined
    let alive = true
    setSrvLoading(true)
    setSrvBase('')
    setSrvUser('')
    setSrvHasPass(false)
    setSrvMsg('')
    setSrvPass('')
    void window.fn.platforms
      .serverGet(sel)
      .then(
        (res: {
          ok?: boolean
          data?: { baseUrl?: string; username?: string; hasPassword?: boolean } | null
        }) => {
          if (!alive) return
          const d = res && res.ok === true ? res.data : null
          if (!res?.ok) setSrvMsg('暂时无法读取服务器设置，请重新选择。')
          setSrvBase(d?.baseUrl ?? '')
          setSrvUser(d?.username ?? '')
          setSrvHasPass(Boolean(d?.hasPassword))
        }
      )
      .catch(() => {
        if (alive) {
          setSrvBase('')
          setSrvUser('')
          setSrvHasPass(false)
          setSrvMsg('读取配置失败，请重新选择服务器')
        }
      })
      .finally(() => { if (alive) setSrvLoading(false) })
    return () => {
      alive = false
    }
  }, [sel])

  const fnosOn = authed && Boolean(nasUrl || config.baseUrl)
  const accountName = user?.nickname || user?.username || config.username || '飞牛账号'

  const viewOf = (id: PlatformId): RemoteView | undefined => views[id]

  const statusOf = (id: PlatformId): { on: boolean; text: string } => {
    if (id === 'fnos') {
      return fnosOn
        ? { on: true, text: user?.username || user?.nickname || config.username || '已登录' }
        : { on: false, text: '未登录' }
    }
    const v = viewOf(id)
    if (!v && viewError) return { on: false, text: '状态未知' }
    if (sourceMode[id] === 'web' && !v?.linked) return { on: false, text: '浏览器打开' }
    if (id === 'qishui' && !v?.linked) return { on: false, text: '游客可用' }
    if (id === 'apple' && appleMode === 'browser') return { on: false, text: '系统浏览器' }
    if (id === 'apple') return v?.verified ? { on: true, text: '官方窗口已登录' }
      : { on: false, text: v?.linked ? '网页待确认' : '网页账号' }
    /* 自建服务器的 linked 语义是「配过服务器」，不是「登录成功」，文案要分开说 */
    if (SELF_HOSTED.includes(id)) {
      if (!v?.linked) return { on: false, text: '未配置' }
      return v.verified ? { on: true, text: v.account || '已验证' } : { on: false, text: '待验证' }
    }
    if (v?.linked) return v.verified ? { on: true, text: v.account || '已登录' } : { on: false, text: '账号待验证' }
    return { on: false, text: sourceMode[id] === 'library' || sourceMode[id] === 'preview' ? '游客可用' : '未登录' }
  }

  const meta = META[sel]
  const remote = sel === 'fnos' ? undefined : viewOf(sel)
  const remoteLinked = Boolean(remote?.linked)
  const isServer = SELF_HOSTED.includes(sel)
  const isCurrent = String(source) === sel
  const mode = sourceMode[sel]
  const headTitle = isServer ? `${meta.name} 服务器` : meta.name
  const webOnly = mode === 'web'
  const support = sel === 'qishui'
    ? '可搜索歌曲、听推荐和场景电台。部分歌曲仅提供试听。'
    : webOnly
    ? '在默认浏览器中搜索和播放。当前曲库和队列保持不变。'
    : sel === 'apple' ? '用 Apple 账户登录后，可在官方播放器使用已有订阅。可播放内容由账号和地区决定。'
    : sel === 'bodian' ? '通过酷我公开曲库浏览和搜索，仅提供试听片段。'
    : mode === 'library' ? '可直接搜索和浏览公开曲库。实际播放范围和音质取决于平台授权。'
    : ''
  const disableSwitch = checking || busy || (isServer && (!remoteLinked || srvBusy || srvLoading || editing)) || (sel === 'fnos' && !fnosOn)

  const submit = async (): Promise<void> => {
    if (busy) return
    if (!baseUrl.trim() || !username.trim() || !password) {
      usePlayer.setState({ authError: '请填写服务器地址、用户名和密码' })
      return
    }
    setBusy(true)
    try {
      const success = await login({
        baseUrl: baseUrl.trim(),
        username: username.trim(),
        password,
        accessCode: advanced ? accessCode || undefined : undefined,
        keepLogin,
        rememberUser
      })
      if (success) {
        setPassword('')
        setAccessCode('')
        setCleared(false)
        setSwitchNote(isCurrent ? '已连接飞牛音乐' : '已登录飞牛，可切换到此曲库。')
      }
    } catch (err) {
      usePlayer.setState({
        authError: '无法连接飞牛，请检查地址和网络后重试。'
      })
    } finally {
      setBusy(false)
    }
  }

  const doLogout = async (): Promise<void> => {
    if (busy || !window.confirm('退出飞牛账号？播放队列中的飞牛歌曲将被移除。')) return
    setBusy(true)
    try {
      await logout()
      setPassword('')
      setAccessCode('')
      setSwitchNote('已退出飞牛账号')
    } catch {
      setSwitchNote('退出失败，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  const doForget = async (): Promise<void> => {
    if (busy || !window.confirm('忘记这台设备上的飞牛账号？将清除保存的登录信息并从队列移除飞牛歌曲，NAS 中的文件会保留。')) return
    setBusy(true)
    try {
      await forgetLogin()
      setBaseUrl('')
      setUsername('')
      setPassword('')
      setAccessCode('')
      setKeepLogin(false)
      setRememberUser(false)
      setCleared(true)
      setSwitchNote('已清除这台设备上的飞牛登录信息')
    } catch {
      setSwitchNote('未能清除登录信息，请稍后重试。')
    } finally {
      setBusy(false)
    }
  }

  // 先在目标音源上验证。失败或切走时，当前曲库与队列保持原样。
  const checkLibrary = async (activate: boolean): Promise<void> => {
    if (webOnly || checking || (activate && (disableSwitch || isCurrent))) return
    const rev = panel.current
    const before = usePlayer.getState()
    setChecking(true)
    setSwitchNote(activate ? '正在加载' + meta.name + '曲库…' : '')
    setSrvMsg('')
    try {
      let message = ''
      let seed: LibrarySeed | undefined
      if (sel === 'fnos') {
        const [profile, library] = await Promise.all([api.me(), activate ? prepareLibrary(sel) : undefined])
        if (rev !== panel.current) return
        if (!profile) throw new Error('未能确认当前飞牛账号')
        if (!usePlayer.getState().authed || before.baseUrl !== usePlayer.getState().baseUrl) throw new Error('账号已变更')
        seed = library
        usePlayer.setState({ user: profile })
      } else if (isServer) {
        const result = await window.fn.platforms.serverTest(sel)
        if (!result.ok) throw new Error(result.msg || '服务器没有响应')
        message = result.data?.detail || '服务器已连接'
        if (activate) seed = await prepareLibrary(sel)
        await reload()
      } else {
        seed = await prepareLibrary(sel)
        const page = seed.page!
        const counts = [page.tracks.total, page.albums.total, page.playlists.total]
        if (!counts.some(Boolean)) throw new Error('平台没有返回曲库数据，请稍后再试')
        message = [`${counts[0]} 首歌曲`, `${counts[1]} 张专辑`, `${counts[2]} 个${sel === 'qishui' ? '歌单与电台' : '歌单'}`]
          .filter((_, i) => counts[i]).join(' · ')
      }
      if (rev !== panel.current) return
      if (activate) {
        if (!seed || usePlayer.getState().source !== before.source) return
        setSource(sel, seed)
      }
      else if (isCurrent) { resetLibraryCache(); bumpNas() }
      if (!activate) setSwitchNote(['连接成功', message].filter(Boolean).join(' · '))
    } catch (e) {
      if (rev === panel.current) setSwitchNote(sel === 'fnos'
        ? '飞牛连接失败，请检查网络和服务器地址，必要时重新登录。'
        : e instanceof Error ? e.message : '连接失败，请稍后重试。')
    } finally {
      if (rev === panel.current) setChecking(false)
    }
  }

  const openOfficial = async (query = ''): Promise<void> => {
    const rev = panel.current
    const term = encodeURIComponent(query.trim())
    const url = term && sel === 'spotify' ? `https://open.spotify.com/search/${term}`
      : term && sel === 'ytmusic' ? `https://music.youtube.com/search?q=${term}` : remote?.homeUrl
    if (!url) return
    try {
      const result = await window.fn.app.openExternal(url)
      if (!result.ok) throw new Error('打开网页失败')
    } catch {
      if (panel.current === rev) setSwitchNote('无法打开官方网页，请检查默认浏览器设置')
    }
  }

  const saveServer = async (): Promise<void> => {
    if (srvBusy || srvLoading || checking) return
    const rev = panel.current
    setSrvBusy(true)
    setSrvMsg('保存中…')
    try {
      const res = await window.fn.platforms.serverSave(sel, {
        baseUrl: srvBase, username: srvUser, password: srvPass
      })
      if (rev !== panel.current) return
      if (!res.ok) throw new Error(res.msg || '保存失败')
      setSrvBase(res.data.baseUrl)
      setSrvUser(res.data.username)
      setSrvHasPass(res.data.hasPassword)
      setSrvPass('')
      setEditing(false)
      setSrvMsg('配置已保存，点击「测试连接」验证账号。')
      if (isCurrent) {
        setSource('fnos')
        setSrvMsg('已保存。当前已切回飞牛，点击「切换音源」可验证并重新启用。')
      }
      await reload()
    } catch (e) {
      if (rev === panel.current) setSrvMsg(e instanceof Error ? e.message : '保存失败')
    } finally {
      if (rev === panel.current) setSrvBusy(false)
    }
  }

  const clearServer = async (): Promise<void> => {
    if (srvBusy || checking || !window.confirm(`清除 ${meta.name} 的本机配置？`)) return
    const rev = panel.current
    setSrvBusy(true)
    try {
      const res = await window.fn.platforms.serverClear(sel)
      if (!res.ok) throw new Error(res.msg || '清除失败')
      if (usePlayer.getState().source === sel) setSource('fnos')
      if (rev !== panel.current) return
      setSrvBase('')
      setSrvUser('')
      setSrvPass('')
      setSrvHasPass(false)
      setSwitchNote('')
      setSrvMsg('已清除这台服务器的配置')
      await reload()
    } catch (e) {
      if (rev === panel.current) setSrvMsg(e instanceof Error ? e.message : '清除失败')
    } finally {
      if (rev === panel.current) setSrvBusy(false)
    }
  }

  /** 打开平台官方登录页（内嵌窗口），等它登录成功或用户关窗 */
  const doWebLogin = async (): Promise<void> => {
    if (pending) return
    const id = sel
    if (id === 'fnos') return
    qrGen.current++
    setQr(null)
    setQrMsg('')
    setPending(id)
    setNote('请在弹出的官方页面完成登录。')
    try {
      const rev = panel.current
      const res = await window.fn.platforms.login(id).catch(() => ({ ok: false, msg: '登录窗口未能打开，请稍后重试。', data: null }))
      if (rev !== panel.current) return
      if (!res.ok) {
        setNote(res.msg)
      } else {
        const d = res.data as {
          linked: boolean
          account?: string
          detail?: string
          message?: string
        }
        if (d.linked) {
          setNote(`已登录：${d.account ?? ''}`)
          await reload()
        } else {
          setNote(d.message || '登录窗口已关闭')
        }
      }
    } finally {
      setPending(null)
    }
  }

  const cancelPending = async (): Promise<void> => {
    if (!pending) return
    const rev = panel.current
    await window.fn.platforms.cancel(pending).catch(() => {})
    if (rev === panel.current) setNote('已取消登录')
  }

  /** 扫码结果只归发起它的面板所有。 */
  const doQrLogin = async (): Promise<void> => {
    const id = sel
    if (id === 'fnos') return
    const gen = ++qrGen.current
    setQr(null)
    setQrMsg('正在获取二维码…')
    setLyricMsg('')
    try {
      const res = await window.fn.platforms.qrStart(id)
      if (gen !== qrGen.current) {
        if (id === 'qishui' && res.ok) void window.fn.platforms.qrCancel(id, (res.data as QrInfo).key).catch(() => {})
        return
      }
      if (!res.ok) {
        setQrMsg(res.msg)
        return
      }
      const info = res.data as QrInfo
      setQr(info)
      setQrMsg('等待扫码')
      void pollQr(info.key, gen).catch(() => {
        if (gen === qrGen.current) setQrMsg('扫码状态查询失败，请刷新二维码')
      })
    } catch (e) {
      if (gen === qrGen.current) setQrMsg(e instanceof Error ? e.message : '无法获取二维码')
    }
  }

  const pollQr = async (key: string, gen: number): Promise<void> => {
    const id = sel
    for (let i = 0; i < 150; i += 1) {
      await new Promise((r) => setTimeout(r, 2000))
      if (gen !== qrGen.current) return
      const res = await window.fn.platforms.qrPoll(id, key)
      if (gen !== qrGen.current) return
      if (!res.ok) {
        setQrMsg(res.msg)
        return
      }
      const st = res.data as { state: string; message?: string; link?: { account?: string } }
      const label =
        st.state === 'waiting'
          ? '等待扫码'
          : st.state === 'scanned'
            ? st.message || '已扫码，请确认'
            : st.state === 'expired'
              ? '二维码已过期，点「刷新二维码」'
              : st.state === 'ok'
                ? `已登录：${st.link?.account ?? ''}`
                : st.message || '扫码失败'
      setQrMsg(label)
      if (st.state === 'ok') {
        setQr(null)
        setNote(`已登录：${st.link?.account ?? ''}`)
        resetLibraryCache()
        if (isCurrent) bumpNas()
        await reload()
        return
      }
      if (st.state === 'expired' || st.state === 'fail') {
        setQr(null)
        return
      }
    }
    setQr(null)
    setQrMsg('二维码已过期，请刷新')
  }

  const doLyric = async (): Promise<void> => {
    const id = sel
    if (!LYRIC_PLATFORMS.includes(id) || lyricBusy) return
    const q = lyricQ.trim()
    if (!q) {
      setLyricMsg('请输入歌名')
      return
    }
    const rev = panel.current
    setLyricBusy(true)
    setLyricMsg('')
    setLyricView(null)
    try {
      const res = await window.fn.platforms.lyric(id, q)
      if (rev !== panel.current) return
      if (!res.ok) {
        setLyricMsg(res.msg)
        return
      }
      const d = res.data as LyricView
      setLyricView(d)
      setLyricMsg(
        `${d.title} — ${d.artist}｜${d.lineCount} 行｜${d.format.toUpperCase()}${
          d.wordLevel ? ' 逐字' : ' 行级'
        }${d.hasTranslation ? '｜带翻译' : ''}`
      )
    } catch (e) {
      if (rev === panel.current) setLyricMsg('暂时无法查询歌词，请稍后再试。')
    } finally {
      if (rev === panel.current) setLyricBusy(false)
    }
  }

  const doRemoteLogout = async (): Promise<void> => {
    const id = sel
    if (id === 'fnos' || busy || !window.confirm(`退出 ${meta.name} 登录？此设备上保存的账号会话会一并清除。`)) return
    setBusy(true)
    setNote('')
    try {
      const rev = panel.current
      const res = await window.fn.platforms.logout(id).catch(() => ({ ok: false, msg: '无法退出，请稍后重试。' }))
      if (rev !== panel.current) return
      if (res.ok) { resetLibraryCache(); if (isCurrent) bumpNas() }
      setNote(res.ok ? '已退出登录，本机会话已清空' : res.msg)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const doRemoteSync = async (): Promise<void> => {
    const id = sel
    if (id === 'fnos' || busy) return
    setBusy(true)
    setNote('')
    try {
      const rev = panel.current
      const res = await window.fn.platforms.sync(id).catch(() => ({ ok: false, msg: '网络连接失败，请稍后重试。' }))
      if (rev !== panel.current) return
      setNote(res.ok ? '已验证账号' : res.msg)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const rows = useMemo(
    () =>
      ORDER.map((id) => ({
        id,
        meta: META[id],
        ...statusOf(id)
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [views, fnosOn, user, config.username, viewError]
  )

  return (
    <div className="ac">
      <div className="ac-list" role="group" aria-label="可用音源">
        {rows.map((r) => {
          const isSrc = String(source) === r.id
          return (
            <div key={r.id} className="ac-entry">
              {sectionFor(r.id) && <div className="ac-category">{sectionFor(r.id)}</div>}
            <button
              type="button"
              className={`ac-row${sel === r.id ? ' is-on' : ''}${r.on ? '' : ' is-off'}${
                isSrc ? ' is-src' : ''
              }`}
              title={isSrc ? '当前音源' : `管理 ${r.meta.name}`} aria-pressed={sel === r.id}
              onClick={() => {
                if (r.id === sel) return
                panel.current++
                qrGen.current++
                setChecking(false)
                setEditing(false)
                setSrvBusy(false)
                setSrvMsg('')
                setSrvPass('')
                setSrvBase('')
                setSrvUser('')
                setSrvHasPass(false)
                setSrvLoading(SELF_HOSTED.includes(r.id))
                setPassword('')
                setAccessCode('')
                setAdvanced(false)
                setLyricBusy(false)
                paneRef.current?.scrollTo(0, 0)
                setWebQuery('')
                setSel(r.id)
                setSwitchNote('')
                usePlayer.setState({ authError: '' })
                setNote('')
                setQr(null)
                setQrMsg('')
                setLyricMsg('')
                setLyricQ('')
                setLyricView(null)
              }}
            >
              <Mark p={r.meta} />
              <span className="ac-row-txt">
                <span className="ac-row-name">{r.meta.name}</span>
                <span className="ac-row-state">
                  <i className={`ac-dot${r.on ? ' is-live' : ''}`} />
                  {r.text}
                </span>
              </span>
              {isSrc && <span className="ac-src-badge">当前</span>}
            </button>
            </div>
          )
        })}
      </div>

      <div className="ac-pane" ref={paneRef}>
        {viewError && <div className="ac-error" role="alert">账号状态读取失败。<button className="ac-link" onClick={() => void reload()}>重试</button></div>}
        <div className="ac-pane-head">
          <Mark p={meta} />
          <span className="ac-pane-title">{headTitle}</span>
          {mode === 'preview' && <span className="ac-kind">仅试听</span>}
          <span className="ac-pane-head-gap" />
          {hasQueue && !webOnly && !isCurrent && !disableSwitch &&
            <span className="ac-switch-hint">切换后将停止播放并清空队列</span>}
          {webOnly ? (
            <button className="ac-switch" disabled={!remote?.homeUrl} onClick={() => void openOfficial()}>打开官网 ↗</button>
          ) : isCurrent ? (
            <span className="ac-switch is-on">{sel === 'fnos' && !fnosOn ? '需要登录' : '当前音源'}</span>
          ) : (
            <button className="ac-switch" disabled={disableSwitch} onClick={() => void checkLibrary(true)}>
              {checking ? '加载中…' : '设为当前音源'}
            </button>
          )}
        </div>
        {support && <div className="ac-support">
          <span>{support}</span>
          {!webOnly && (
            <button className="ac-link" disabled={checking} onClick={() => void checkLibrary(false)}>
              {checking ? '检查中…' : '检查连接'}
            </button>
          )}
        </div>}
        {(sel === 'spotify' || sel === 'ytmusic') && (
          <form className="ac-search-site" onSubmit={(event) => {
            event.preventDefault()
            if (webQuery.trim()) void openOfficial(webQuery)
          }}>
            <label className="ac-field"><input value={webQuery} onChange={e => setWebQuery(e.target.value)}
              aria-label={`搜索 ${meta.name}`} placeholder="歌曲、专辑或艺人" /></label>
            <button className="btn btn-ghost" type="submit" disabled={!webQuery.trim()}>网页搜索 ↗</button>
          </form>
        )}
        {switchNote && <div role="status" className="ac-switch-note">{switchNote}</div>}

        {sel === 'fnos' ? (
          fnosOn ? (
            <div className="ac-profile">
              <div className="ac-avatar">
                {user?.avatar ? (
                  <img className="ac-avatar-img" src={user.avatar} alt="" draggable={false} />
                ) : (
                  <span className="ac-avatar-letter">
                    {(user?.username || config.username || 'A').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <Mark p={meta} big />
              </div>
              <div className="ac-profile-meta">
                <div className="ac-profile-name" title={accountName}>{accountName}</div>
                <div className="ac-profile-sub">{nasUrl || config.baseUrl}</div>
                <div className="ac-profile-acts">
                  <button className="btn btn-ghost" disabled={busy || checking} onClick={() => void checkLibrary(false)}>
                    {checking ? '检查中…' : '检查连接'}
                  </button>
                  <button className="btn btn-ghost" onClick={() => void doLogout()} disabled={busy}>
                    退出登录
                  </button>
                  <button className="btn btn-ghost" onClick={() => void doForget()} disabled={busy}>
                    忘记账号
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <form className="ac-form" onSubmit={e => { e.preventDefault(); void submit() }}>
              <div className="ac-form-grid">
                <label className="ac-field">
                  <span>NAS 地址</span>
                  <input
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="192.168.1.100:5666"
                    spellCheck={false}
                    autoComplete="off"
                  />
                </label>
                <label className="ac-field">
                  <span>用户名</span>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="飞牛音乐账号"
                    autoComplete="off"
                  />
                </label>
                <label className="ac-field">
                  <span>密码</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="登录密码"
                    autoComplete="off"
                  />
                </label>
                {advanced && (
                  <label className="ac-field">
                    <span>访问码（可选）</span>
                    <input
                      type="password" value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      placeholder="服务器访问码"
                      autoComplete="off"
                    />
                  </label>
                )}
              </div>
              <div className="ac-form-opts">
                <label className="login-check">
                  <input type="checkbox" checked={keepLogin} onChange={(e) => setKeepLogin(e.target.checked)} />
                  <span>保持登录</span>
                </label>
                <label className="login-check">
                  <input
                    type="checkbox"
                    checked={rememberUser}
                    onChange={(e) => setRememberUser(e.target.checked)}
                  />
                  <span>记住用户名</span>
                </label>
                <button type="button" className="ac-link" onClick={() => setAdvanced((v) => !v)}>
                  {advanced ? '收起访问码' : '填写访问码'}
                </button>
              </div>
              <div className="ac-form-acts">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy ? '正在连接…' : '登录'}
                </button>
                {(config.baseUrl || config.username || cleared) && <button className="btn btn-ghost" type="button" onClick={() => void doForget()} disabled={busy || cleared}>
                  {cleared ? '已清除' : '忘记账号'}
                </button>}
              </div>
              {authError && <div className="ac-error">{authError}</div>}
              <div className="ac-hint">局域网可填写 IP 和端口，远程连接建议使用 HTTPS 地址。</div>
            </form>
          )
        ) : isServer ? (
          srvLoading ? <div className="ac-hint">正在读取配置…</div> : remoteLinked && !editing ? (
            <div className="ac-profile">
              <div className="ac-avatar">
                <span className="ac-avatar-letter">
                  {(remote?.account || srvUser || meta.mark).slice(0, 1).toUpperCase()}
                </span>
                <Mark p={meta} big />
              </div>
              <div className="ac-profile-meta">
                <div className="ac-profile-name">{remote?.account || srvUser || '已配置'}</div>
                <div className="ac-profile-sub">{remote?.detail || `${meta.name} · 已配置`}</div>
                <div className="ac-profile-sub">服务器地址：{srvBase || '—'}</div>
                <div className="ac-profile-acts">
                  <button className="btn btn-ghost" onClick={() => void checkLibrary(false)} disabled={srvBusy || checking}>
                    {checking ? '连接中…' : '测试连接'}
                  </button>
                  <button className="btn btn-ghost" disabled={srvBusy || checking}
                    onClick={() => { setEditing(true); setSwitchNote(''); setSrvMsg('') }}>编辑配置</button>
                  <button className="ac-link" onClick={() => void clearServer()} disabled={srvBusy || checking}>
                    清除配置
                  </button>
                </div>
                {srvMsg && <div className="ac-note">{srvMsg}</div>}
              </div>
            </div>
          ) : (
            <div className="ac-form">
              <div className="ac-form-grid">
                <label className="ac-field">
                  <span>服务器地址</span>
                  <input
                    value={srvBase} disabled={srvBusy}
                    onChange={(e) => setSrvBase(e.target.value)}
                    placeholder={SERVER_HINT[sel] ?? 'http://192.168.1.5:4533'}
                    spellCheck={false}
                    autoComplete="off"
                  />
                </label>
                <label className="ac-field">
                  <span>账号</span>
                  <input
                    value={srvUser} disabled={srvBusy}
                    onChange={(e) => setSrvUser(e.target.value)}
                    placeholder="服务器账号"
                    autoComplete="off"
                  />
                </label>
                <label className="ac-field">
                  <span>密码</span>
                  <input
                    type="password"
                    value={srvPass} disabled={srvBusy}
                    onChange={(e) => setSrvPass(e.target.value)}
                    placeholder={srvHasPass ? '地址和账号未变时可留空' : '密码'}
                    autoComplete="off"
                  />
                </label>
              </div>
              <div className="ac-form-acts">
                <button className="btn btn-primary" onClick={() => void saveServer()} disabled={srvBusy}>
                  {srvBusy ? '保存中…' : '保存'}
                </button>
                {editing && <button className="btn btn-ghost" disabled={srvBusy} onClick={() => {
                  setSrvBase(remote?.homeUrl || '')
                  setSrvUser(remote?.account || '')
                  setSrvPass('')
                  setSrvMsg('')
                  setEditing(false)
                }}>取消</button>}
              </div>
              {srvMsg && <div className="ac-note">{srvMsg}</div>}
              <div className="ac-hint">
                填写服务器根地址，可包含反向代理路径。变更地址或账号时，请重新输入密码。
              </div>
            </div>
          )
        ) : webOnly && !remoteLinked ? null : sel === 'apple' ? (
          remote && <AppleProfile view={remote} busy={busy || checking} note={note} logout={doRemoteLogout} />
        ) : remoteLinked ? (
          <div className="ac-profile">
            <div className="ac-avatar">
              {remote?.avatar ? (
                <img className="ac-avatar-img" src={remote.avatar} alt="" draggable={false} />
              ) : (
                <span className="ac-avatar-letter">
                  {(remote?.account || meta.mark).slice(0, 1).toUpperCase()}
                </span>
              )}
              <Mark p={meta} big />
            </div>
            <div className="ac-profile-meta">
              <div className="ac-profile-name">{remote?.verified ? remote.account : '账号待验证'}</div>
              <div className="ac-profile-sub">{remote?.verified ? remote.detail : '上次未能确认账号，请重新验证或登录。'}</div>
              {remote?.since ? (
                <div className="ac-profile-sub">登录时间：{fmtSince(remote.since)}</div>
              ) : null}
              <div className="ac-profile-acts">
                <button className="btn btn-ghost" onClick={() => void doRemoteSync()} disabled={busy}>
                  {busy ? '验证中…' : '验证账号'}
                </button>
                {sel !== 'qishui' && <button className="btn btn-ghost" onClick={() => void doWebLogin()} disabled={Boolean(pending)}>
                  {pending ? '窗口已打开…' : '重新登录'}
                </button>}
                <button className="btn btn-ghost" onClick={() => void doRemoteLogout()} disabled={busy}>
                  退出登录
                </button>
              </div>
              {note && <div className="ac-note">{note}</div>}
            </div>
          </div>
        ) : (
          <div className="ac-form">
            {QR_PLATFORMS.includes(sel) && (
              <div className="ac-qr">
                <div className="ac-remote-title">{sel === 'qishui' ? '关联个人歌单' : '手机扫码'}</div>
                <div className="ac-qr-body">
                  {qr && <div className="ac-qr-frame">
                    <img className="ac-qr-img" src={qr.img} alt={`${meta.name} 登录二维码`} draggable={false} />
                  </div>}
                  <div className="ac-qr-side">
                    <div className="ac-remote-body">
                      {sel === 'qishui' ? '听歌无需登录。用抖音扫码授权后可读取汽水歌单。' :
                        <>请使用 {meta.name} 手机应用扫码，并在手机上确认登录。</>}
                    </div>
                    <div className="ac-form-acts">
                      <button className="btn btn-primary" onClick={() => void doQrLogin()} disabled={busy || qrMsg === '正在获取二维码…'}>
                        {qr ? '刷新二维码' : '扫码登录'}
                      </button>
                      {qr && (
                        <button className="btn btn-ghost" onClick={() => { qrGen.current++; setQr(null); setQrMsg('') }}>
                          取消
                        </button>
                      )}
                    </div>
                    {qrMsg && <div className="ac-note" role="status">{qrMsg}</div>}
                  </div>
                </div>
              </div>
            )}
            {sel === 'qishui' ? (
              <div className="ac-form-acts">
                <button className="ac-link" type="button" onClick={() => void openOfficial()}>汽水音乐官网 ↗</button>
                <span className="ac-hint">此接口已停止维护，连接异常时可前往官网。</span>
              </div>
            ) : <>
            <div className="ac-remote-head">
              <div className="ac-remote-title">{meta.name} 网页账号</div>
              <div className="ac-remote-body">
                请在独立的官方登录窗口完成验证。
              </div>
            </div>
            <div className="ac-form-acts">
              <button className="btn btn-primary" onClick={() => void doWebLogin()} disabled={Boolean(pending) || busy}>
                {pending === sel ? '等待登录中…' : '打开登录窗口'}
              </button>
              {pending === sel && (
                <button className="btn btn-ghost" onClick={() => void cancelPending()}>
                  取消登录
                </button>
              )}
            </div>
            {note && <div className="ac-note">{note}</div>}
            </>}
          </div>
        )}

        {sel === 'fnos' && <div className="ac-privacy">
          <strong>连接与隐私</strong>
          <p>音乐直接从你的 NAS 读取。开启「保持登录」后，凭据会保存在这台设备上。</p>
          <p>在线匹配会发送歌名、艺人和时长。可在「歌词」中选择「仅用自带」。</p>
        </div>}
        {LYRIC_PLATFORMS.includes(sel) && (
          <details className="ac-lyric" key={sel}>
            <summary>查询歌词</summary>
            <div className="ac-lyric-acts">
              <input
                className="ac-lyric-input"
                value={lyricQ}
                onChange={(e) => setLyricQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void doLyric()
                }}
                placeholder="输入歌曲名称" aria-label="要查询的歌名"
                spellCheck={false}
              />
              <button className="btn btn-ghost" onClick={() => void doLyric()} disabled={lyricBusy || !lyricQ.trim()}>
                {lyricBusy ? '查询中…' : '查询'}
              </button>
            </div>
            {lyricMsg && <div className="ac-note">{lyricMsg}</div>}
            {lyricView && (
              <div className="ac-lyric-list">
                {lyricView.lines.slice(0, 3).map((l, i) => (
                  <div className="ac-lyric-row" key={`${l.time}-${i}`}>
                    <span className="ac-lyric-time">{mmss(l.time)}</span>
                    <span className="ac-lyric-text">{l.text}</span>
                    {l.translation && <span className="ac-lyric-trans">{l.translation}</span>}
                  </div>
                ))}
                {lyricView.lines.length > 3 && (
                  <div className="ac-hint">仅预览前三行</div>
                )}
              </div>
            )}
          </details>
        )}
      </div>
    </div>
  )
}
