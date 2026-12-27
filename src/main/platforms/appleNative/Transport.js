// Runs only on an exact music.apple.com song page inside the user's own WebView.
// The only results are fixed state names and numeric transport times.
((id, command, value, volume) => {
  const current = location.pathname.match(/^\/(?:cn|tw)\/song\/(?:[^/]+\/)?([1-9]\d*)\/?$/)
  if (location.origin !== 'https://music.apple.com' || !current || current[1] !== id) return 'wait'
  const enabled = b => b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getClientRects().length > 0
  const media = [...document.querySelectorAll('audio,video')].filter(el =>
    !el.loop && el.readyState && Number.isFinite(el.duration) && el.duration > 0)
  const item = media.find(el => !el.paused) || (media.length === 1 ? media[0] : null)
  const transport = play => {
    const button = document.querySelector(play ? 'button.playback-play__play' : 'button.playback-play__pause')
    if (enabled(button)) { button.click(); return true }
    return false
  }
  if (command === 'start') {
    const buttons = [...document.querySelectorAll('.song-header-page__buttons button,[data-testid="song-header"] button')]
    const label = b => [b.innerText,b.getAttribute('aria-label'),b.getAttribute('title')].filter(Boolean).map(t=>t.trim())
    const blocked = b => label(b).some(t=>/试听|試聽|preview|订阅|訂閱|试用|試用|trial|subscribe|購買|购买|buy/i.test(t))
    const action = buttons.find(b => enabled(b) && !blocked(b) &&
      (b.querySelector('[data-testid="play-icon"]') || b.getAttribute('data-testid') === 'play-button') &&
      label(b).some(t=>/^(?:播放(?:歌曲|此曲)?|立即播放|play(?: song)?)$/i.test(t)))
    if (!action) {
      if (buttons.some(b => enabled(b) && label(b).some(t=>/试听|試聽|preview/i.test(t)))) return 'restricted'
      return 'wait'
    }
    if (item) item.volume = volume
    action.click()
    return 'sent'
  }
  if (command === 'pause' || command === 'resume') {
    if (item && !item.ended) {
      if (command === 'pause') item.pause()
      else if (item.paused) void item.play().catch(()=>{})
      return 'sent'
    }
    return transport(command === 'resume') ? 'sent' : 'manual'
  }
  if (item && command === 'seek') item.currentTime = Math.min(item.duration, value / 1000)
  if (!item) return 'wait'
  if (volume !== item.volume) item.volume = volume
  const phase = item.ended ? 'ended' : item.paused ? 'paused' : item.readyState < 2 ? 'wait' : 'playing'
  if (phase === 'wait' || phase === 'ended') return phase
  const duration = Math.round(item.duration * 1000)
  return phase + ' ' + Math.min(duration, Math.round(item.currentTime * 1000)) + ' ' + duration
})
