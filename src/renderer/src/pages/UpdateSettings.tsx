import { useState } from 'react'
import { useUpdateView } from '../updates'
import { Row, Switch } from './SettingsControls'
import type { UpdateAction, UpdateView } from '../../../shared/updates'

function status(s: UpdateView): string {
  if (s.error) return s.error
  switch (s.status) {
    case 'checking': return '正在检查更新…'
    case 'unpublished': return '暂时没有可公开下载的版本。'
    case 'latest': return s.revision ? '版本与外观均已更新。' : '已是最新版本。'
    case 'available': return s.visualOnly ? '有新的外观调整，应用后立即生效。'
      : '发现新版本 ' + s.next + (s.size ? ' · ' + (s.size / 1048576).toFixed(1) + ' MB' : '')
    case 'downloading': return '正在下载 ' + s.next + ' · ' + (s.progress ?? 0) + '%'
    case 'ready': return s.atQuit ? '退出播放器时将自动安装。' : '新版本已准备好。'
    case 'installing': return '正在验证安装包…'
    case 'error': return '检查失败，请稍后重试。'
    default: return '下载前会先征求你的确认。'
  }
}
export default function UpdateSettings(): React.JSX.Element {
  const state = useUpdateView()
  const [failure, setFailure] = useState(false)
  function send(request: UpdateAction | boolean): void {
    setFailure(false)
    const bridge = window.fn.update
    void (typeof request === 'boolean' ? bridge.auto(request) : bridge.action(request)).catch(() => setFailure(true))
  }
  const busy = ['downloading','checking','installing'].includes(state.status)
  const button = (label: string, action: UpdateAction, primary = false) =>
    <button type="button" className={primary ? 'btn btn-primary' : 'btn btn-ghost'} onClick={() => send(action)}>{label}</button>
  return <section className="section">
    <h2>软件更新</h2>
    <Row name={'Anc  ' + state.current} hint={<span role="status">{failure ? '更新服务暂不可用，请稍后重试。' : status(state)}</span>}>
      {state.status === 'available' ? (state.visualOnly ? button('应用外观','apply',true) : button('下载更新','download',true))
        : state.status === 'ready' ? <>
          {state.atQuit ? button('取消安排','defer') : button('退出时安装','atQuit')}
          {button('重启更新','restart',true)}
        </> : state.status === 'installing' ? null : busy ? button('取消','cancel') : button('检查更新','check')}
    </Row>
    {state.status === 'downloading' && <div className="pref-meter" role="progressbar" aria-label="更新进度"
      aria-valuenow={state.progress ?? 0}><i style={{width: (state.progress ?? 0) + '%'}} /></div>}
    {state.notes && <details className="pref-keys"><summary>更新内容</summary><p className="pref-notes">{state.notes}</p></details>}
    {state.canRestore && !busy && <Row name="已应用在线外观" hint="恢复后不会改变个人偏好。">
      {button('恢复内置外观','restore')}
    </Row>}
    <Row name="自动检查更新" hint="启动后在后台检查，仅在设置中提示。">
      <Switch name="自动检查更新" checked={state.auto} change={send} />
    </Row>
  </section>
}
