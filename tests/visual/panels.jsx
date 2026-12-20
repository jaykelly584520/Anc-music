// Exercise the actual style picker, scoped controls and renderer together in Electron.
import { getContrastRatio } from '../../vendor/folia-0.8.4/src/utils/themeColorMath'
import { checkLyricBounds } from './lyricBounds'
export async function testPanels({keys, usePlayer, tick, settle, frame, changes, expected}) {
  const $ = s => document.querySelector(s)
  const check = (pass, msg) => { if (!pass) throw new Error(msg) }
  const until = async (predicate, label) => {
    const start = performance.now()
    while (!predicate()) {
      if ($('.anc-stage-error')) throw Error('Error boundary in ' + label)
      if (performance.now() - start > 26000) throw Error('Timeout ' + label)
      await tick()
    }
  }
  await until(() => $('.imm-gear'), 'effects menu')
  $('.imm-gear').click()
  await until(() => $('.imm-pn-grid'), 'style chooser')
  const panels = new Set()
  for(const key of keys) {
    const tile = $('.imm-pn-tile[data-key="'+key+'"]')
    check(tile, 'Missing tile ' + key)
    tile.click()
    await tick(); await tick()
    const native = !['bravais','rings','aurora'].includes(key)
    const panel = () => $('.anc-options[data-mode="'+key+'"]')?.shadowRoot
    const preview = () => native ? $('.imm-pn-pv .anc-original-stage')?.shadowRoot?.querySelector('[data-visualizer-style="'+key+'"]')
      : $('.anc-stage-preview')?.querySelector('canvas,.imm-brava-lyric,.aurora-verse')
    if (native) {
      await until(() => panel()?.querySelector('.st-card:not(.anc-beat-settings *)') && preview(), key)
      panels.add(key)
    } else await until(() => $('.anc-options-head') && !$('.anc-options') && preview(), key)
    await settle(native?900:450)
    await until(() => !preview()?.querySelector('[data-picture-arriving]'), key+' first picture')
    const body = $('.imm-pn-tabbody')
    const box = panel() || body
    const fields = box.querySelectorAll('input,button,[role=switch],[role=slider],select,textarea')
    const labels = [...box.querySelectorAll('h3,.imm-pn-group-title')].map(x=>x.innerText)
    const issues = []
    if ($('.anc-stage-error')) issues.push('error boundary')
    if (!fields.length) issues.push('no inputs')
    if (/options\.|ui\.|notifications\./.test(box.textContent)) issues.push('translation missing')
    if (!body || body.scrollWidth > body.clientWidth + 2) issues.push('scroll-x')
    if (frame[0] !== innerWidth || frame[1] !== innerHeight || changes()) issues.push('window')
    if (body.scrollTop > 1) issues.push('settings scroll position')
    if (!preview()) issues.push('incorrect preview')
    checkLyricBounds(preview(), key, $('.imm-pn-pv').getBoundingClientRect(), issues)
    if (key === 'tilt' || key === 'cadenza') {
      const pieces = preview()?.querySelectorAll(key === 'tilt' ? '[data-tilt-lines]' : '[data-cadenza-word]')
      const text = Array.from(pieces || [], node => node.textContent.trim()).filter(Boolean)
      const clean = value => value.replace(/\s/g, '')
      // Tilt lays out the entire phrase. Cadenza creates only words that have started.
      const matches = key === 'tilt' ? clean(text.join('')) === clean(expected)
        : text.length >= 2 && text.every(word => clean(expected).includes(clean(word)))
      if (!matches) issues.push('preview text mismatch ' + text.join(' '))
    }
    if (key === 'cappella') {
      const bounds = $('.imm-pn-pv').getBoundingClientRect()
      const current = preview()?.querySelector('[data-current-lyric]')
      const row = current?.getBoundingClientRect()
      const bubble = current?.querySelector('.rounded-3xl')
      if (!bubble) issues.push('Active bubble missing')
      else {
        const { color, backgroundColor } = getComputedStyle(bubble)
        if (getContrastRatio(color, backgroundColor) < 4.5) {
          issues.push('Low contrast in selected bubble ' + JSON.stringify({ color, backgroundColor }))
        }
      }
      if (!row || row.height < 1 || row.top < bounds.top-1 || row.bottom > bounds.bottom+1) {
        issues.push('Active bubble outside preview '+JSON.stringify({row,bounds}))
      }
    }
    const p = $('.imm-pn-style')
    const tiles = p.querySelectorAll('.imm-pn-tile')
    if (tiles.length !== 23) issues.push('Missing style names')
    for (const tile of tiles) {
      const art = tile.querySelector('.imm-pn-tile-art').getBoundingClientRect()
      const title = tile.querySelector('.imm-pn-tile-label')
      const range = document.createRange()
      range.selectNodeContents(title)
      const rect = range.getBoundingClientRect()
      if (Math.abs(rect.x+rect.width/2-art.x-art.width/2) > 1 || title.scrollWidth > title.clientWidth+1)
        issues.push('Label alignment '+title.textContent)
    }
    const last = $('.imm-pn-tile-rand').getBoundingClientRect()
    if (last.bottom > $('.imm-panel').getBoundingClientRect().bottom + 1) issues.push('grid clipped')
    const latin = [...new Set((box.querySelector('.st-window')?.innerText || box.innerText || '').match(/[A-Za-z]+/g) ?? [])]
    await window.fixture.frame(key+'-options',{labels,latin,fields:fields.length,issues, width:body.clientWidth,
      height:body.clientHeight, total:body.scrollHeight,preview:!!preview(), text:box.textContent.slice(0,78)})
    body.scrollTop = body.scrollHeight
    await tick()
  }
  check(panels.size===keys.filter(k=>!['bravais','rings','aurora'].includes(k)).length,'Incomplete panels')
}
