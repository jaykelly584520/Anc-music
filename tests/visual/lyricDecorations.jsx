import { SonnetPixiRuntime } from '../../vendor/folia-0.8.4/src/components/visualizer/sonnet/createSonnetPixiRuntime'

const check = (condition, label) => { if (!condition) throw Error('Decorations ' + label) }
const $ = selector => document.querySelector(selector)

export async function testLyricDecorations({ usePlayer, settle }) {
  const original = usePlayer.getState()
  const keys = ['anc.lyric.keywordColors', 'anc.lyric.icons']
  const preferences = keys.map(key => [key, localStorage.getItem(key)])
  const originalPatchConfig = window.fn.patchConfig
  const originalCreate = SonnetPixiRuntime.create
  const runtimes = []
  // Test-only interception of the actual renderer factory, without production hooks.
  SonnetPixiRuntime.create = async function (...args) {
    const runtime = await originalCreate.apply(this, args)
    runtimes.push(runtime)
    return runtime
  }
  const waitFor = async (read, label) => {
    const deadline = performance.now() + 18000
    while (!read()) {
      check(performance.now() < deadline, label)
      check(!$('.anc-stage-error'), 'renderer failed')
      await settle(60)
    }
  }
  const click = async element => {
    check(element, 'missing control')
    element.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    await settle(90)
    const box = element.getBoundingClientRect()
    check(element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)), 'occluded control')
    await window.fixture.pointer('mouseDown', box.x + box.width / 2, box.y + box.height / 2)
    await window.fixture.pointer('mouseUp', box.x + box.width / 2, box.y + box.height / 2)
    await settle(100)
  }
  const runtime = () => runtimes.findLast(item => !item.destroyed && item.options.host.isConnected)
  try {
    for (const key of keys) localStorage.setItem(key, 'yes')
    window.dispatchEvent(new StorageEvent('storage'))
    window.fn.patchConfig = async patch => ({ ok: true, data: { ...usePlayer.getState().config, ...patch } })
    usePlayer.setState({ immersive: false, showLyrics: true, playing: false, currentTime: 13.6 })
    await settle(120)
    usePlayer.getState().selectLyricsStyle({ lyricsView: 'effect', immersiveStyle: 'sonnet' })
    usePlayer.getState().setImmersive('window')
    await waitFor(() => $('.imm-gear') && runtime()?.iconTextures.size > 0, 'default flower texture not loaded')
    await click($('.imm-gear'))
    await waitFor(() => $('.imm-panel-scrim:modal'), 'editor did not open')
    await click([...document.querySelectorAll('.imm-pn-tabs button')].find(button => button.textContent === '全局'))
    await waitFor(() => $('[data-lyric-decorations]'), 'missing global controls')
    const colors = $('[data-lyric-decorations] [aria-label="关键词着色"]')
    check(colors.disabled && colors.getAttribute('aria-pressed') === 'false', 'missing-color state')
    check($('[data-lyric-decorations]').textContent.includes('当前主题未设置关键词颜色'), 'missing-color explanation')
    const iconButton = () => $('[data-lyric-decorations] [aria-label="歌词图标"]')
    check(iconButton().getAttribute('aria-pressed') === 'true', 'default icon state')
    const live = runtime()
    const canvas = live.app.canvas
    await click(iconButton())
    check(localStorage.getItem('anc.lyric.icons') === 'no', 'off preference not saved')
    await waitFor(() => live.options.theme.lyricsIconsEnabled === false && live.iconTextures.size === 0, 'renderer kept disabled icon textures')
    check(runtime() === live && live.app.canvas === canvas, 'toggle recreated renderer')
    check(live.options.tuning.showBackgroundDecor && !live.options.tuning.showOnlyText, 'toggle disabled other decorations')
    await window.fixture.frame('decorations-off', { issues: [], iconTextures: live.iconTextures.size })
    await click(iconButton())
    check(localStorage.getItem('anc.lyric.icons') === 'yes', 'on preference not saved')
    await waitFor(() => live.options.theme.lyricsIconsEnabled === true && live.iconTextures.size > 0, 'renderer did not restore icon textures')
    check(runtime() === live && live.app.canvas === canvas, 'restore recreated renderer')
    await window.fixture.frame('decorations-on', { issues: [], iconTextures: live.iconTextures.size })
  } finally {
    SonnetPixiRuntime.create = originalCreate
    window.fn.patchConfig = originalPatchConfig
    for (const [key, value] of preferences) {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    }
    window.dispatchEvent(new StorageEvent('storage'))
    usePlayer.setState(original)
    await settle(120)
  }
}
