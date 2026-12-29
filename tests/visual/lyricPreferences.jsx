const $ = selector => document.querySelector(selector)
const check = (ok, message) => { if (!ok) throw Error('Lyric preferences: ' + message) }

// Runs inside the isolated visual fixture. Uses synthetic text and a paused clock.
export async function testLyricPreferences({ usePlayer, settle }) {
  const state = usePlayer.getState
  const before = state()
  const keys = ['anc.lyric.translation-first', 'anc.lyric.translation', 'anc.lyric.mode']
  const saved = keys.map(key => localStorage.getItem(key))
  const source = [
    { time: 0, endTime: 3, text: 'A quiet room', translation: '安静的房间',
      words: [{ start: 0, end: 1, text: 'A quiet' }, { start: 1.4, end: 3, text: 'room' }] },
    { time: 4, endTime: 7, text: 'No translation here' },
    { time: 8, endTime: 11, text: 'Night light', translation: '夜灯' }
  ]
  const originalJSON = JSON.stringify(source)
  const waitFor = async (predicate, label) => {
    const deadline = performance.now() + 18000
    while (!predicate()) {
      check(performance.now() < deadline, label)
      await settle(45)
    }
  }
  const press = async (selector, label) => {
    const el = typeof selector === 'string' ? $(selector) : selector()
    check(el, label || selector)
    el.click()
    await settle(80)
  }
  try {
    localStorage.setItem(keys[0], 'no')
    localStorage.setItem(keys[1], 'yes')
    localStorage.setItem(keys[2], 'sweep')
    window.dispatchEvent(new Event('storage'))
    usePlayer.setState({ playing: false, lyrics: source, currentTime: 1.8, duration: 12,
      immersive: false, showLyrics: true, route: { name: 'home' },
      immersiveStyle: 'sonnet', immersiveText: { ...before.immersiveText, subHidden: false },
      immersiveTuning: { ...before.immersiveTuning, sonnet: { ...before.immersiveTuning.sonnet, presentation: 'sweep' } } })
    await waitFor(() => $('.lrc-line.active .lrc-original')?.textContent === source[0].text, 'regular original')
    await press('.lyric-tools button[title="主歌词与译文互换"]')
    check($('.lrc-line.active .lrc-original')?.textContent === source[0].translation, 'regular translated main')
    check($('.lrc-line.active .lrc-translation')?.textContent === source[0].text, 'regular original subline')
    check([...document.querySelectorAll('.lrc-line.active .lrc-unit')].map(el => el.textContent).join('') === source[0].translation,
      'original word tokens leaked into translation')
    check(localStorage.getItem(keys[0]) === 'yes', 'choice not persisted')
    usePlayer.setState({ currentTime: 5 })
    await waitFor(() => $('.lrc-line.active .lrc-original')?.textContent === source[1].text, 'missing translation fallback')
    await press('.lyric-tools button[title="主歌词与译文互换"]')
    const translatedOnly = [{ time: 0, endTime: 3, text: '', translation: '窗边的微光' }]
    usePlayer.setState({ lyrics: translatedOnly, currentTime: 1.8 })
    await waitFor(() => $('.lrc-line.active .lrc-original')?.textContent === '' &&
      $('.lyric-tools button[title="主歌词与译文互换"]')?.getAttribute('aria-pressed') === 'false', 'translation-only original state')
    await press('.lyric-tools button[title="主歌词与译文互换"]')
    await waitFor(() => $('.lrc-line.active .lrc-original')?.textContent === translatedOnly[0].translation, 'translation-only main')
    check($('.lyric-tools button[title="主歌词与译文互换"]')?.getAttribute('aria-pressed') === 'true',
      'translation-only swap control disappeared')
    await press('.lyric-tools button[title="主歌词与译文互换"]')
    await waitFor(() => $('.lrc-line.active .lrc-original')?.textContent === '' &&
      $('.lyric-tools button[title="主歌词与译文互换"]')?.getAttribute('aria-pressed') === 'false', 'translation-only toggle back')
    check(state().lyrics === translatedOnly && translatedOnly[0].translation === '窗边的微光', 'translation-only source mutated')
    usePlayer.setState({ lyrics: source, currentTime: 1.8 })
    await waitFor(() => $('.lrc-line.active .lrc-original')?.textContent === source[0].text, 'restore regular lyric fixture')
    await press('.lyric-tools button[title="主歌词与译文互换"]')
    usePlayer.setState({ currentTime: 1.8, immersive: 'window', showLyrics: false })
    await waitFor(() => $('.anc-original-stage') && $('.reading-main')?.textContent === source[0].translation, 'effect translated main')
    check($('.reading-translation')?.textContent === source[0].text, 'effect original subline')
    await press('.imm-gear')
    await waitFor(() => $('.imm-panel-scrim:modal .anc-stage-dock .reading-main')?.textContent === source[0].translation, 'live preview translated main')
    await press(() => [...document.querySelectorAll('.imm-pn-tab')].find(el => el.textContent === '字幕'), 'subtitle tab')
    await press('.imm-pn-toggle[aria-label="主歌词与译文互换"]')
    await waitFor(() => $('.anc-stage-dock .reading-main')?.textContent === source[0].text, 'live preview toggle back')
    check(localStorage.getItem(keys[0]) === 'no', 'choice not reset')
    check(JSON.stringify(source) === originalJSON && state().lyrics === source, 'source lyrics mutated')
  } finally {
    keys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]))
    window.dispatchEvent(new Event('storage'))
    usePlayer.setState({ playing: before.playing, lyrics: before.lyrics, currentTime: before.currentTime,
      duration: before.duration, immersive: before.immersive, showLyrics: before.showLyrics, route: before.route,
      immersiveStyle: before.immersiveStyle, immersiveText: before.immersiveText, immersiveTuning: before.immersiveTuning })
    await settle(120)
  }
}
