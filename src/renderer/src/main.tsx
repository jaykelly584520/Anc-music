import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import DeskLyric from './components/DeskLyric'
import './styles.css'
import './nowPlaying.css'
import './library.css'
import './effectLyrics.css'

// 桌面歌词浮窗：同一个 index.html，用 ?ancLyric=1 走精简歌词条视图（不跑播放器）
document.documentElement.dataset.uiSize = localStorage.getItem('anc.ui.size') ?? 'small'
const isLyricBar = new URLSearchParams(location.search).has('ancLyric')

// 主进程检测到 GPU 崩溃降级后，切换轻量视觉模式（去掉重模糊与动画，保流畅）
window.fn.onPerfLow(() => {
  document.body.classList.add('perf-low')
})

if (isLyricBar) {
  document.body.classList.add('lyric-bar-body')
  // 浮窗没挂壁纸/播放器，省掉整棵 App
  createRoot(document.getElementById('root') as HTMLElement).render(<DeskLyric />)
} else {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
