import { useState } from 'react'
import { projectLinks } from '../../../shared/projectLinks'
import logoMark from '../assets/logo-mark.png'
import { IconFolder } from '../components/Icons'
import { useUpdateView } from '../updates'

export default function AboutAnc(): React.JSX.Element {
  const { current } = useUpdateView()
  const links = projectLinks(current)
  const [failure, setFailure] = useState('')

  async function open(url?: string): Promise<void> {
    setFailure('')
    try {
      const result = await (url ? window.fn.app.openExternal(url) : window.fn.app.openLicenses())
      if (result.ok) return
    } catch { /* Show a selectable fallback when the system handler is unavailable. */ }
    setFailure(url ? '无法打开浏览器，请复制此链接 ' + url : '请在安装目录的 resources/lyrics 文件夹中查看许可。')
  }

  return <section className="section pref-about" aria-labelledby="about-anc">
    <h2 id="about-anc">关于 Anc</h2>
    <div className="pref-about-row">
      <div className="pref-about-brand">
        <img src={logoMark} alt="" width="42" height="42" draggable={false} />
        <div><strong>Anc {current}</strong><div>有朝｜設計事務所</div></div>
      </div>
      <div className="pref-action">
        <button type="button" className="btn btn-ghost" title={links.github}
          onClick={() => void open(links.github)}>GitHub <span aria-hidden="true">↗</span></button>
        <button type="button" className="btn btn-ghost" title="前往 GitHub 提交公开问题"
          onClick={() => void open(links.feedback)}>反馈问题 <span aria-hidden="true">↗</span></button>
      </div>
    </div>
    <details>
      <summary>开源许可与署名</summary>
      <div className="pref-about-licenses">
        <div>
          <p>歌词舞台基于 chthollyphile 与 Folia 贡献者的 Folia 0.8.4。歌词舞台和 Folium 汽水音乐模组 1.0.2 沿用 AGPL v3 许可。</p>
          <p>sayqz 的 qishui-music-api 采用 MIT 许可。字体和笔画数据的许可与署名也保存在本机。</p>
          <p>WebView2 SDK 的许可和声明位于安装目录的 resources/apple-player 文件夹中。</p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={() => void open()}>
          <IconFolder size={15} />打开许可文件夹
        </button>
      </div>
    </details>
    {failure && <p className="pref-notes" role="status">{failure}</p>}
  </section>
}
