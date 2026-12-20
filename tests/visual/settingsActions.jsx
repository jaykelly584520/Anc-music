// Check a real user-editable input for every scene. Revisit the scene to catch
// drift in the persistence adapter and leaks between the three transport modes.
import { getScopeValues, flushParams } from '../../src/renderer/src/components/immersive/folium/paramStore'
import { visualizerScope } from '../../src/renderer/src/components/immersive/folium/visualizerStore'

const $ = s => document.querySelector(s)
const extension = new Set(['aurora', 'rings', 'bravais'])
const assert = (b, s) => { if(!b) throw Error(s) }
const scope = key => extension.has(key) ? visualizerScope(key).scope : 'anc.folia:' + key
const state = key => getScopeValues(scope(key)) ?? {}
const current = key => {
  const raw = state(key)
  return extension.has(key) ? raw : JSON.parse(raw.value ?? '{}')
}
const root = key => extension.has(key) ? $('.imm-pn-tabbody') : $('.anc-options[data-mode="'+key+'"]')?.shadowRoot
function changeValue(element, value) {
  const base = element instanceof HTMLInputElement ? HTMLInputElement : HTMLSelectElement
  Object.getOwnPropertyDescriptor(base.prototype, 'value').set.call(element, String(value))
  element.dispatchEvent(new Event('input', { bubbles:true, composed:true }))
  element.dispatchEvent(new Event('change', { bubbles:true, composed:true }))
}

export async function testActions({keys, tick, settle, usePlayer, changes}) {
  const changed = new Map()
  const wait = async (predicate, message) => {
    const start = performance.now()
    while(!predicate()) {
      if($('.anc-stage-error')) throw Error('Stage exception '+message)
      if(performance.now() - start > 25000) throw Error('Timeout '+message)
      await tick()
    }
  }
  const open = async key => {
    const tile = $('.imm-pn-tile[data-key="'+key+'"]')
    assert(tile,'Missing '+key)
    tile.click()
    await tick(); await tick()
    await wait(() => (extension.has(key) ? !$('.anc-options') && $('.anc-stage-preview')?.querySelector('canvas,.imm-brava-lyric,.aurora-verse')
      : root(key)?.querySelector('.st-card:not(.anc-beat-settings *)') && $('.anc-original-stage')?.shadowRoot?.querySelector('[data-visualizer-style="'+key+'"]')),key)
    assert(usePlayer.getState().immersiveStyle===key,'selection mismatch')
    return root(key)
  }
  const reset = async () => {
    $('.anc-options-head button').click()
    await tick(); await tick()
  }
  await wait(() => $('.imm-gear'),'start')
  $('.imm-gear').click()
  await wait(() => $('.imm-pn-grid'),'picker')
  const titles = [...document.querySelectorAll('.imm-pn-tile-label')].map(t=>t.innerText)
  assert(titles.includes('调谐') && !titles.some(t=>/[a-z]/i.test(t)), 'non-Chinese effect name')
  const edits = {}
  const beatEdits = []
  for(const key of keys) {
    const controls = await open(key)
    await reset()
    const before = JSON.stringify(state(key))
    const fields = Array.from(controls.querySelectorAll('input[type=range]:not(:disabled),select:not(:disabled),button[role=switch]:not(:disabled),button[aria-pressed=false]:not(:disabled),[role=radio][aria-checked=false]'))
      .filter(f => !f.closest('.anc-beat-settings'))
    fields.sort((a,b)=> (a instanceof HTMLInputElement ? 0:1)-(b instanceof HTMLInputElement?0:1))
    if (key === 'tune') {
      assert(!/[a-z]/i.test(controls.textContent),'Tune labels need translation')
      for (const title of ['雪地','猫耳']) {
        const option = Array.from(controls.querySelectorAll('button,[role=radio]')).find(el=>el.textContent.trim()===title)
        assert(option,'Unreachable option '+title)
        option.click()
        await tick(); await tick()
      }
      assert(current(key).character==='folia' && current(key).scene==='snow','Tune selection was discarded')
      await settle(450)
      await window.fixture.frame('tune-snow',{issues:[],current:current(key)})
    } else for(const f of fields) {
      if (f instanceof HTMLInputElement) {
        const delta=Number(f.step || 1) * Math.max(1, Math.floor((Number(f.max)-Number(f.min)) / (Number(f.step || 1) * 4)))
        changeValue(f, f.valueAsNumber + (f.valueAsNumber+delta <= Number(f.max) ? delta : -delta))
      } else if (f instanceof HTMLSelectElement) {
        const next = Array.from(f.options).find(o=>o.value==='0.75') || Array.from(f.options).find(o=>o.value!==f.value)
        if (next) changeValue(f,next.value)
      } else f.click()
      await tick(); await tick()
      if (JSON.stringify(state(key))!==before) break
    }
    const after = JSON.stringify(state(key))
    if (before === after) {
      console.error('Inert settings ' + key+ ' ' + fields.map(el=>el.outerHTML.slice(0,85)).slice(0,5).join(' | '))
      edits[key]='unchanged'
      continue
    }
    for (const section of controls.querySelectorAll('[data-effect]')) {
      const id=section.dataset.effect
      const sliders = Array.from(section.querySelectorAll('input[type=range]'))
      assert(sliders.length,'No beat slider '+id)
      for(const slider of sliders) {
        changeValue(slider,.57)
        await tick()
      }
      const result = JSON.parse(state(key).effects || '{}')[id]
      assert(result?.parts ? Object.values(result.parts).every(n=>n===.57) : result?.strength===.57,'Dead beat slider '+id)
      const button = section.querySelector('button[role=switch],button[aria-checked],button[aria-pressed]')
      assert(button,'No beat switch '+id)
      button.click()
      await tick(); await tick()
      assert(JSON.parse(state(key).effects)[id]?.on===false && !section.querySelector('input[type=range]'),'Dead beat switch '+id)
      beatEdits.push(id)
    }
    flushParams()
    const saved = JSON.parse(localStorage.getItem('folia_folium_params_v1') ?? '{}')[scope(key)]
    assert(JSON.stringify(saved)===JSON.stringify(state(key)), 'Missing disk value '+key)
    assert(!changes() && !usePlayer.getState().playing,'Unexpected playback or maximize on setting')
    changed.set(key,{before,after:JSON.stringify(state(key))})
    const first = JSON.parse(before)
    const data = extension.has(key) ? first : JSON.parse(first.value)
    edits[key] = Object.keys(current(key)).filter(k => JSON.stringify(data[k])!==JSON.stringify(current(key)[k]))
  }
  for(const [key,{after}] of changed) assert(JSON.stringify(state(key))===after, 'Settings leaked to '+key)
  if (changed.has('tune') && changed.has('lumiere')) {
    await open('tune')
    const prior = changed.get('lumiere')
    assert(current('tune').scene==='snow' && current('tune').character==='folia','Mode not restored')
    await reset()
    assert(current('tune').scene==='auto' && current('tune').character==='original','Reset failed')
    assert(Object.keys(JSON.parse(state('tune').effects || '{}')).length===0,'Beat reset failed')
    assert(JSON.stringify(state('lumiere'))===prior.after,'reset overwrote another style')
    await open('lumiere')
    assert(JSON.stringify(state('lumiere'))===prior.after,'Revisit lost saved value')
    await reset()
    assert(JSON.stringify(state('lumiere'))===prior.before,'Lumiere did not reset')
  }
  await window.fixture.frame('settings-edited',{issues:keys.filter(k=>edits[k]==='unchanged'),edits,beatEdits})
}
