import React from 'react'
import { checkLyricBounds } from './lyricBounds'
import { createRoot } from 'react-dom/client'
import '../../src/renderer/src/styles.css'
import '../../src/renderer/src/nowPlaying.css'
import '../../src/renderer/src/library.css'
import '../../src/renderer/src/effectLyrics.css'

const config = new URLSearchParams(location.search)
const fetchArt = async (url) => {
  const blob = await (await fetch(url)).blob()
  const reader = new FileReader()
  return new Promise((resolve) => {
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}
let windowChanges = 0
window.fn = {
  window: {
    isMaximized: async () => false,
    toggleMaximize: () => {windowChanges++; throw Error('Unrequested maximize')},
    setFullscreen: () => {windowChanges++; throw Error('Unrequested fullscreen')}
  },
  monetImage: {onChanged: () => () => {}, get: async () => null},
  wallpaper: {library: async () => ({ok:true, items:[], currentId:null, base:null})},
  imageDataUrl: fetchArt,
  patchConfig: async patch => ({ok:true,data:patch}),
  deskLyric: {
    isOpen: async () => false, onOpen: () => () => {}, toggle: async () => true
  },
  platforms: {onAudioSpec: () => {}},
  lyrics: {onWordLevel: () => {}},
  api: async () => ({ok: false})
}
const sample = [
  '窗帘收拢最后一束光', '安静的房间', '海的另一边', '远处的车灯一盏一盏',
  '在风里听见星星的回声', '风吹过', '光落下', '花开了', '你笑了',
  '白色的云沿着海岸缓缓升起，一直飘到遥远的山谷深处',
  'All the windows open slowly as the early morning sky turns blue',
  '海风与白昼 · Somewhere near the horizon 等着我',
  '没有尽头的蓝', '我们慢慢走远', '空旷的街，温柔的月光', '像一只纸船靠在岸边',
  '再一次相遇', 'Everywhere', '在夜色尽头', '清晨和你'
]
const starts = [0, 3, 6, 9, 12, 16, 16.65, 17.2, 17.85, 18.6, 24, 29, 35, 39, 42, 45, 48, 51, 54, 57]
const lines = sample.map((text, i) => {
  const time = starts[i]
  const step = (starts[i + 1] - time || 3) / text.length
  return {
    text, time,
    translation: i === 10 ? '清晨的天色转蓝，窗扇缓缓打开' : undefined,
    words: i === 4 ? Array.from(text, (ch, j) => ({ text: ch, start: time + j * step, end: time + (j+1)*step })) : undefined
  }
})
const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
// 只检查主歌词，避开刻意淡出的前后句、装饰文字及画外的背景预览。
function inspect(scene, key, expected) {
  const failures = []
  const bar = scene.querySelector('.imm-dock')?.getBoundingClientRect()
  if (!bar || scene.querySelectorAll('.imm-dock').length !== 1 || bar.width !== Math.min(760, innerWidth-20) || bar.height !== 60 ||
      Math.abs(bar.left + bar.width/2 - innerWidth/2) > 1 || bar.bottom > innerHeight) failures.push('control bar')
  if (scene.querySelector('.imm-cue,.imm-brava-ctl,.imm-chrome')) failures.push('duplicate text or controls')
  if (scene.textContent.includes('/*')) failures.push('comment rendered')
  if (scene.querySelectorAll('.imm-dock .pb-buttons button').length !== 3 ||
      scene.querySelectorAll('.imm-dock [data-play-mode]').length !== 1 ||
      !scene.querySelector('.imm-dock .vol-slider [role="slider"]') || !scene.querySelector('.imm-dock .pb-volume-mute') ||
      scene.querySelectorAll('.imm-dock [data-queue-toggle]').length !== 1 || !scene.querySelector('.imm-dock .np-format')) failures.push('missing controls')
  const activeSelectors = [
    '.reading-main', '.imm-brava-lc', '.imm-cue-ink p', '.lum-verse p', '.orbit-words', '.cad-wrapped', '.fume-verse',
    '.tilt-verse', '.classic-wrapped', '.imm-monet-row.active .imm-monet-row-text',
    '.imm-folia-cap-text .fx-sung', '.aurora-verse > div > div'
  ]
  const main = scene.querySelector(activeSelectors.join(','))
  if (main) {
    const clean = s => s.replace(/\s/g,'')
    if (!clean(main.textContent).includes(clean(expected))) failures.push('stale lyric')
    const cover = scene.querySelector('.imm-monet-cover-img')?.getBoundingClientRect()
    for (const node of [main, ...main.querySelectorAll('.lrc-unit')]) {
      const b = node.getBoundingClientRect()
      if (b.width < 1 || b.height < 1) failures.push('empty')
      if (b.left < -1 || b.right > innerWidth + 1 || b.top < -1 || b.bottom > innerHeight + 1) failures.push('clipped')
      if (bar && b.bottom > bar.top + 1) failures.push('controls')
      if (cover && cover.left < b.right && cover.right > b.left && cover.top < b.bottom && cover.bottom > b.top) failures.push('cover')
    }
  }
  if (key === 'partita' && !scene.querySelector('.anc-original-stage')) {
    const boxes = []
    const bottom = bar?.top ?? innerHeight
    for (const token of scene.querySelectorAll('.imm-folia-par-row:not([data-state="waiting"]) .imm-folia-par-tok')) {
      const rec = token.getBoundingClientRect()
      if (boxes.some(b => b.right > rec.left + 1 && rec.right > b.left + 1 &&
        b.bottom > rec.top + 1 && rec.bottom > b.top + 1)) failures.push('partita overlap')
      if (rec.left < 0 || rec.right > innerWidth || rec.top < 0 || rec.bottom > bottom) failures.push('partita bounds')
      boxes.push(rec)
    }
    if (!boxes.length) failures.push('partita empty')
  }
  if (scene.dataset.fullscreen !== '0' || document.fullscreenElement || windowChanges) failures.push('fullscreen')
  return [...new Set(failures)]
}
const settle = async (ms) => {
  const start = performance.now()
  let frames = 0
  do { await tick(); frames++ } while (performance.now() - start < ms || frames < 5)
  await tick()
}
async function run() {
  const { usePlayer } = await import('../../src/renderer/src/store')
  const { default: Immersive } = await import('../../src/renderer/src/components/Immersive')
  const { STYLE_ORDER } = await import('../../src/renderer/src/components/immersive/registry')
  const keys = config.get('keys')?.split(',').filter(Boolean) ?? STYLE_ORDER
  const sequence = config.get('sequence') === '1'
  const frame = [innerWidth,innerHeight]
  const root = createRoot(document.getElementById('root'))
  if (config.get('art') === '1') {
    const style = document.createElement('style')
    style.textContent = '.imm-top,.imm-dock,.imm-gear,.imm-float,.imm-info,.imm-hud,.imm-toolbar,.imm-bottom,.imm-top-actions,.imm-queue,.imm-quick,.imm-tune-wrap,.imm-foot {visibility:hidden!important}'
    document.head.appendChild(style)
  }
  const queue = Array.from({length: 42}, (_, i) => ({
    guid: 'fixture-' + i, coverId: 'art-' + i, title: '潮汐与光', artistName: 'Anc Studio',
    album: {name: '十二个清晨'}, duration: 70,
    audioSpec: {format:'flac', bitRate:962000, sampleRate:44100, bitDepth:16}
  }))
  usePlayer.setState({
    immersive: 'window', queue, index: 0, lyrics: lines, proxyPort: 27890, duration: 70,
    immersiveBgMode: config.get('bg') || 'common'
  })
  if (config.get('samples') === 'motion') {
    const {motionChecks}=await import('./motion.jsx')
    return motionChecks({root,usePlayer,settle,lines,queue})
  }
  if (config.get('samples') === 'frost') {
    const {testFrost} = await import('./frost.jsx')
    return testFrost({root, settle})
  }
  if (config.get('samples') === 'transport') {
    const {testNowPlayingControls}=await import('./nowPlayingControls.jsx')
    return testNowPlayingControls({root,usePlayer,settle,tick})
  }
  const {useLyricsEscape}=await import('../../src/renderer/src/hooks/useLyricsEscape')
  const { default: PlayerBar } = await import('../../src/renderer/src/components/PlayerBar')
  function PlayerWithEditor({Player}) {
    useLyricsEscape()
    const showLyrics=usePlayer(s=>s.showLyrics)
    const mode = usePlayer(s => s.immersive)
    return <div className="app">{mode ? <Immersive/> : showLyrics ? <Player/> : <><main data-home style={{flex:1}}/><PlayerBar/></>}</div>
  }
  if (config.get('samples') === 'decorations') {
    const {default:NowPlaying}=await import('../../src/renderer/src/components/NowPlaying')
    const {testLyricDecorations}=await import('./lyricDecorations.jsx')
    root.render(<PlayerWithEditor Player={NowPlaying} />)
    await settle(150)
    return testLyricDecorations({usePlayer,settle})
  }
  if (config.get('samples') === 'showcase') {
    const {default:NowPlaying} = await import('../../src/renderer/src/components/NowPlaying')
    const {parseLyricText} = await import('../../src/renderer/src/lyricParse')
    const sample = await (await fetch('http://127.0.0.1:27890/sample')).json()
    const index = sample.findIndex(t=>t.raw)
    if(index < 0) throw Error('Missing timed lyrics')
    const lyrics = parseLyricText(sample[index].raw).lines
    const list = sample.map(({raw,...t},i)=>({...t,guid:'test-'+i,coverId:'art-'+i}))
    const currentTime = lyrics[Math.min(lyrics.length-1,Math.floor(lyrics.length*.4))].time + .85
    usePlayer.setState({immersive:false,showLyrics:true,playing:true,mode:'repeat-all',queue:list,index,
      playOrder:list.map((_,i)=>i),lyrics,currentTime,duration:list[index].duration})
    root.render(<PlayerWithEditor Player={NowPlaying} />)
    for (const kind of ['vinyl','aurora','prism','sleeve','mist','spectrum','fluid','echo']) {
      usePlayer.setState(s=>({config:{...s.config,nowPlayingStyle:kind}}))
      await settle(1000)
      const ready=()=>{
        const images=[...document.querySelectorAll('.np-'+kind+' .np-visual .record-photo img')]
        return images.length===(kind==='sleeve'?Math.min(list.length,7):1) && images.every(img=>img.naturalWidth)
      }
      for(let i=0;i<60&&!ready();i++)await settle(90)
      if (!ready()) throw Error('Missing artwork on '+kind)
      if (!document.querySelector('.lrc-line.active')) throw Error('Missing lyric on '+kind)
      await window.fixture.frame('stage-'+kind,{issues:[],kind,engine:document.querySelector('.np-visual .motion-art')?.dataset.engine})
    }
    usePlayer.setState({playing:false})
    document.querySelector('.np-fx-btn').click()
    await settle(950)
    document.querySelector('.style-modes button:last-child').click()
    await settle(120)
    document.querySelector('.record-choices-list [data-key="mist"]').click()
    await settle(850)
    if(!document.querySelector('.record-large-preview .record-stage[data-running="1"]')) throw Error('Expected large preview')
    await window.fixture.frame('menu-showcase',{issues:[]})
    return
  }
  if (config.get('quick') === '1') {
    const {testQuickTuning} = await import('./quickTuning.jsx')
    return testQuickTuning({root, usePlayer, settle, Immersive, keys, config, frame, changes: () => windowChanges})
  }
  if (config.get('framing') === '1' || config.get('backdrops') === '1') {
    const {testBackgrounds} = await import('./backgrounds.jsx')
    return testBackgrounds({root, usePlayer, settle, Immersive, config, queue, frame})
  }
  if (config.get('polish') === '1') {
    const { testPolish } = await import('./polish.jsx')
    return testPolish({root, queue, usePlayer, settle, frame})
  }
  if (config.get('preferences') === '1') {
    const {testPreferences} = await import('./preferences.jsx')
    return testPreferences({root, queue, usePlayer, settle, frame})
  }
  if (config.get('covers') === '1') {
    const { testQueueCovers } = await import('./queueCovers.jsx')
    return testQueueCovers({ root, queue, usePlayer, settle })
  }
  if (config.get('strip') === '1') {
    const { testStrip } = await import('./strip.jsx')
    return testStrip({ root, queue, usePlayer, settle })
  }
  if (config.get('wall') === '1') {
    const picked = []
    usePlayer.setState({ immersiveStyle:'bravais', currentTime:13.6, playing:true,
      toggle: () => picked.push('toggle'), jumpTo: i => picked.push(i), playQueue: () => picked.push('queue') })
    root.render(<div className="app"><Immersive /></div>)
    const start = performance.now()
    let canvas
    while (performance.now()-start<20000) {
      canvas = document.querySelector('.imm-brava')
      if (canvas?.dataset.cur && parseInt(canvas.dataset.loaded) > 5) break
      await settle(100)
    }
    if (!canvas?.dataset.cur || !(parseInt(canvas.dataset.loaded) > 5)) throw Error('Missing tile blocked later covers')
    // Synthetic pointer events have no OS capture in an offscreen window.
    canvas.setPointerCapture = () => {}
    const send = (type,x,y) => canvas.dispatchEvent(new PointerEvent(type,{isPrimary:true,button:0,
      pointerId:1, clientX:x,clientY:y,bubbles:true}))
    const rect = canvas.getBoundingClientRect()
    const [x,y] = canvas.dataset.cur.split(',').map(Number)
    const cx = rect.left + x, cy = rect.top + y
    send('pointerdown',cx,cy)
    send('pointercancel',cx,cy)
    send('pointerdown',cx,cy)
    send('pointerup',cx,cy)
    send('pointerdown',cx,cy)
    send('pointermove',cx+84,cy)
    send('pointerup',cx+84,cy)
    if (picked.join() !== 'toggle') throw Error('Wrong action on current tile: '+picked)
    for (let j=80; j<rect.width-80 && picked.length===1; j+=40) {
      if (Math.abs(j-x)<145) continue
      send('pointerdown',j+rect.left,cy)
      send('pointerup',j+rect.left,cy)
    }
    if (!Number.isInteger(picked[1]) || picked[1]===0) throw Error('Neighbor did not select another track: '+picked)
    await window.fixture.frame('wall-pick',{picked,loaded:canvas.dataset.loaded,size:[canvas.width,canvas.height],issues:[]})
    return
  }
  if (config.get('budget') === '1') {
    usePlayer.setState({ immersiveStyle:keys[0], currentTime:13.6, playing:true })
    root.render(<div className="app"><Immersive /></div>)
    const {testBudget} = await import('./renderBudget.jsx')
    await testBudget({usePlayer, settle})
    return
  }
  if (config.get('actions') === '1') {
    const { testActions } = await import('./settingsActions.jsx')
    usePlayer.setState({ immersiveStyle:keys[0], currentTime:13.6, playing:false })
    root.render(<div className="app"><Immersive /></div>)
    await testActions({ keys, usePlayer, tick, settle, changes:() => windowChanges })
    return
  }
  if (config.get('panels') === '1') {
    const { testPanels } = await import('./panels.jsx')
    const longSample = config.get('samples') === 'metah'
    usePlayer.setState({ immersiveStyle:keys[0], currentTime:longSample ? 27.31 : 13.6, playing:false })
    root.render(<div className="app"><Immersive /></div>)
    await testPanels({ keys, usePlayer, tick, settle, frame, changes:() => windowChanges,
      expected: sample[longSample ? 10 : 4] })
    return
  }
  if (config.get('controls') === '1') {
    const { testControls } = await import('./controls.jsx')
    const { default: TrackInfoDialog } = await import('../../src/renderer/src/components/TrackInfoDialog')
    const { default: TrackContextMenu } = await import('../../src/renderer/src/components/TrackContextMenu')
    const { default: QueuePanel } = await import('../../src/renderer/src/components/QueuePanel')
    usePlayer.setState({ immersiveStyle:'tempera', currentTime:13.6, playing:false })
    root.render(<div className="app"><Immersive /><TrackContextMenu /><TrackInfoDialog /></div>)
    await testControls({ usePlayer, tick, settle, sample, changes: () => windowChanges })
    usePlayer.setState({ immersive:false })
    root.render(<div className="app"><div style={{flex:1}}/><PlayerBar /></div>)
    await settle(180)
    const main = document.querySelector('.player')
    const volume = main.querySelector('.vol-slider [role=slider]')
    const box=main.getBoundingClientRect()
    const issues=[]
    if (!volume.offsetWidth || volume.getAttribute('aria-valuetext')!=='45%') issues.push('Lost volume or level')
    if(main.scrollWidth>main.clientWidth || box.height!==60 || box.width!==Math.min(760,innerWidth-20)) issues.push('Height or overflow '+box.height)
    await window.fixture.frame('controls-main',{issues,bar:[box.x,box.y,box.width,box.height]})
    const source = queue.slice(0,5).map((item,i)=>({...item,title:'曲目 '+i}))
    usePlayer.setState({queue:source, mode:'shuffle', index:3, playOrder:[0,1,2,3,4], showQueue:true})
    root.render(<div className="app"><div style={{flex:1}} /><PlayerBar /><QueuePanel /><div className="queue-backdrop"/></div>)
    await settle(350)
    for(const selector of ['.play-btn','.pb-mode','[data-queue-toggle]','.vol-slider .slider','.progress-row .slider']) {
      const el=document.querySelector(selector), r=el.getBoundingClientRect()
      if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) throw Error('Queue blocks '+selector)
    }
    const ordered = () => Array.from(document.querySelectorAll('.q-title'),node=>node.textContent).join(',')
    const rows = () => document.querySelectorAll('.q-row')
    if(rows()[0].draggable || !rows()[1].draggable || ordered()!=='曲目 3,曲目 4,曲目 0,曲目 1,曲目 2') throw Error('Current song not pinned')
    const drag = async (at,type,dataTransfer) => {
      rows()[at].dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer}))
      await tick(); await tick()
    }
    const dt = new DataTransfer()
    await drag(2,'drop',dt)
    if(usePlayer.getState().playOrder.join()!=='0,1,2,3,4') throw Error('External drop moved track')
    await drag(3,'dragstart',dt)
    await drag(0,'dragover',dt)
    await drag(0,'drop',dt)
    if(ordered()!=='曲目 3,曲目 1,曲目 4,曲目 0,曲目 2') throw Error('Queue drag across wrap: '+ordered())
    return
  }
  if (config.get('menu') === '1') {
    const {scheduleShaderWarmup}=await import('../../src/renderer/stage/warmShaders')
    window.fn.app={...window.fn.app,gpuInfo: async()=>({accelerated:true})}
    const cancelWarmup=scheduleShaderWarmup()
    // Use the actual regular player's menu to exercise every button, including the
    // two distinct "aurora" entries on the page and effect style lists.
    const { default: NowPlaying } = await import('../../src/renderer/src/components/NowPlaying')
    usePlayer.setState({ immersive: false, showLyrics:true, playing:false, currentTime:13.6 })
    root.render(<PlayerWithEditor Player={NowPlaying} />)
    for (let i=0; i<25 && !document.querySelector('.np-fx-btn'); i++) await tick()
    const current = document.querySelector('.lrc-line.active')
    if (!current) throw Error('No active ordinary lyric')
    current.focus({ preventScroll:true })
    current.dispatchEvent(new MouseEvent('click',{bubbles:true, detail:1}))
    if (document.activeElement === current) throw Error('Pointer seek kept an obsolete lyric focused')
    current.focus({ preventScroll:true })
    current.click()
    if (document.activeElement !== current) throw Error('Keyboard seek lost its focus')
    current.blur()
    const {testPicker}=await import('./stylePicker.jsx')
    try {
      await testPicker({usePlayer,settle,frame,keys})
      const {testLyricPreferences}=await import('./lyricPreferences.jsx')
      await testLyricPreferences({usePlayer,settle})
    } finally { cancelWarmup() }
    if (windowChanges) throw Error('Editor changed fullscreen state')
    await window.fixture.frame('menu-checked',{ cards:keys, windowChanges, issues:[] })
    return
  }
  const samples = {
    station:[13.61,false,2650], konbini:[26.2,false,2650], kowloon:[13.6,false,2650],
    inkbegin: [24.88, false, 1170], inkhold: [25.31, false, 1040], inkend: [28.1, false, 900],
    hollow: [26.2, false, 1580], markerhan: [13.6, false, 1520], markerlatin: [26.2, false, 1480], outro: [67, false, 1350],
    sweep: [13.6, false, 820], read: [26.2, false, 700], again: [17.36, false, 580], verse: [21, false, 640],
    legacy: [44.7, false, 1150],
    beatone: [17.24, false, 670], beattwo: [17.53, false, 625], beatend: [17.78, false, 660],
    beatnext: [18.09, false, 670], beatlong: [18.94, false, 700],
    metaa: [24.3, false, 520], metab: [24.94, false, 520], metac: [25.52, false, 520],
    metad: [26.09, false, 520], metae: [26.27, false, 520], metaf: [26.48, false, 520],
    metag: [26.77, false, 520], metah: [27.31, false, 520], metai: [27.95, false, 520],
    beama: [30.2, false, 520], beamb: [30.95, false, 520], beamc: [31.6, false, 520],
    beamd: [32.13, false, 520], beame: [32.76, false, 520], beamf: [33.35, false, 520],
    hills: [13.35, true, 1100], snow: [13.35, true, 1060], room: [13.35,true,1100], flight:[13.35,true,1200],
    line: [13.6, true, 1400], long: [21, true, 910], fast: [17.36, true, 400],
    english: [26.2, true, 930], mixed: [31, true, 880], back: [13.6, false, 580],
    start: [0, false, 900], final: [58, false, 780], mirror: [26.2, true, 1950]
  }
  for (const key of keys) {
    if (!STYLE_ORDER.includes(key)) throw new Error('Invalid style ' + key)
    let first = true
    for (const test of (config.get('samples') || 'line,long').split(',')) {
      const [currentTime, playing, ms] = samples[test]
      const display = {sweep:'sweep',read:'line',again:'sweep',verse:'sweep',outro:'line'}[test] || 'motion'
      const focused = display !== 'motion'
      if (key === 'machi' && ['station','konbini','kowloon'].includes(test)) {
        const {setScopeValues} = await import('../../src/renderer/src/components/immersive/folium/paramStore')
        setScopeValues('anc.folia:machi',{value:JSON.stringify({scene:test, timeOfDay:test==='station'?'day':'night',
          weather:test==='kowloon'?'fog':test==='konbini'?'rain':'clear',focus:'lyrics'})})
      }
      if (key === 'nebbia' && test.startsWith('ink')) {
        const i = starts.findLastIndex(t => t <= currentTime)
        sample[i] = 'Hold the light'
        const lyric = {text: sample[i], time: starts[i], words: [
          {text:'Hold',start:24,end:24.6},{text:'the',start:24.6,end:24.9},{text:'light',start:24.9,end:28.8}
        ]}
        usePlayer.setState({lyrics: lines.map((line,n) => n === i ? lyric : line)})
      }
      if (key === 'classic' && test === 'legacy') {
        const {setScopeValues} = await import('../../src/renderer/src/components/immersive/folium/paramStore')
        setScopeValues('anc.folia:classic',{value:JSON.stringify({
          useLegacyLayout:true, enableWordRotation:true, avoidOverlap:true, wordSpacing:0.81
        })})
        const i = starts.findLastIndex(t => t <= currentTime)
        sample[i] = 'We go west'
        const lyric = {text:sample[i], time:starts[i], words:[
          {text:'We ',start:42,end:42.7},{text:'go ',start:42.7,end:43.4},{text:'west',start:43.4,end:45}
        ]}
        usePlayer.setState({lyrics: lines.map((line,n) => n === i ? lyric : line)})
      }
      if (key === 'tune' && ['hills','snow','room','flight'].includes(test)) {
        const {setScopeValues} = await import('../../src/renderer/src/components/immersive/folium/paramStore')
        setScopeValues('anc.folia:tune',{value:JSON.stringify({scene:test,character:'original'})})
      }
      if (key === 'monet' && test === 'mirror') {
        const {setScopeValues} = await import('../../src/renderer/src/components/immersive/folium/paramStore')
        setScopeValues('anc.folia:monet',{value:JSON.stringify({mirrorLayout:true,portraitOffsetX:-105})})
        usePlayer.setState({queue:[{...queue[0],title:sample[9]+' · '+sample[10],artistName:sample[10]},...queue.slice(1)]})
      }
      const tunings = usePlayer.getState().immersiveTuning
      const index = test === 'markerhan' || test === 'hollow' ? 12 : test === 'markerlatin' ? 1 : 0
      usePlayer.setState({ currentTime, playing, index, immersiveTuning: {
        ...tunings, [key]: {...tunings[key], presentation:display}
      } })
      if (first) {
        usePlayer.getState().selectLyricsStyle({ lyricsView:'effect', immersiveStyle:key })
        if (!sequence || keys[0] === key) root.render(<div className="app"><Immersive /></div>)
      }
      const native = !['rings','bravais','aurora'].includes(key)
      const host = () => document.querySelector('.anc-original-stage[data-mode="'+key+'"]')
      if (first && (native || key === 'rings')) {
        const start = performance.now()
        const painted = !focused && ['tune','sonnet','nebbia','rings','lumiere','machi','hanabi','tempera','metaphor'].includes(key)
        while (performance.now() - start < 32000) {
          const layer = native ? host()?.shadowRoot?.querySelector('[data-visualizer-style="'+key+'"]') : document
          if (document.querySelector('.anc-stage-error')) throw new Error('Failed stage: '+key)
          const canvas = layer?.querySelector('canvas[width]:not([width="0"])')
          const ready = layer && (!native || (getComputedStyle(layer).opacity > .97 &&
            !layer.hasAttribute('inert') && !layer.parentElement.querySelector('[data-visualizer-style][inert]')))
          if (ready && !document.querySelector('.anc-stage-arriving') && !layer.querySelector('[data-picture-arriving]') && (!painted || (canvas && canvas.width > 120))) break
          await tick()
        }
        console.log(key, 'initialization', Math.round(performance.now() - start), 'ms')
      }

      if (first && key === 'bravais') {
        const start = performance.now()
        while (performance.now()-start < 15000) {
          const [ready,total] = (document.querySelector('.imm-brava')?.dataset.loaded || '0/0').split('/').map(Number)
          if (ready && ready >= total*.8) break
          await settle(100)
        }
        if (!parseInt(document.querySelector('.imm-brava')?.dataset.loaded)) throw Error('No covers painted')
      }
      // Simulate recent interaction for layout measurements independently of shader startup speed.
      window.dispatchEvent(new PointerEvent('pointermove',{isPrimary:true}))
      await settle(first ? Math.max(1400, ms) : ms)
      await document.fonts.ready
      const scene = document.querySelector('.imm')
      if (scene?.dataset.style !== key) throw new Error('Failed to render ' + key)
      if (document.querySelector('.anc-stage-arriving')) throw new Error(key+' first frame remained hidden')
      if (frame[0] !== innerWidth || frame[1] !== innerHeight || usePlayer.getState().immersive !== 'window')
        throw new Error('Unexpected window change')
      if (document.querySelectorAll('.imm').length !== 1) throw new Error('Duplicate player')
      const stage = native ? host()?.shadowRoot : scene
      if (!stage || (native && !stage.querySelector('.folia-mount *'))) throw new Error(key+' first frame not ready')
      if (native && Number(host().dataset.line) !== starts.findLastIndex(t=>t<=currentTime)) throw new Error('Wrong line '+key)

      const drawn = stage.querySelector('[data-visualizer-style="'+key+'"]')
      if (stage.querySelector('[data-font-debug-target="visualizer-translation"]')) throw new Error('Unexpected second lyric '+key)
      if (drawn?.querySelector('[data-picture-arriving]')) throw new Error(key+' did not finish its first frame')
      if (native && (!drawn || getComputedStyle(drawn).opacity < .95 || drawn.hasAttribute('inert'))) {
        throw new Error('Selected scene not visible ' + key)
      }
      if (!focused && ['classic','partita'].includes(key)) {
        const shown = [...drawn.querySelectorAll('span.relative.z-10')].filter(s =>
          getComputedStyle(s).filter !== 'blur(10px)' && s.getBoundingClientRect().width > 0)
        if (!shown.length && !['start','final'].includes(test)) throw new Error(key+' word highlights missing '+test)
      }
      const expected = test === 'outro' ? queue[0].title : sample[starts.findLastIndex(t => t <= currentTime)]
      const details = {mode: drawn?.dataset.visualizerStyle, dpr: devicePixelRatio, scale:scene.dataset.qualityScale,
        level:scene.dataset.qualityLevel, fps:scene.dataset.qualityFps,
        active:expected, issues:inspect(scene, key, expected),
        canvas:[...stage.querySelectorAll('canvas')].map(c=>[c.width,c.height]),
        inView: stage.textContent.includes(sample[starts.findLastIndex(t => t <= currentTime)]),
        diagnostics: Object.entries(document.documentElement.dataset).filter(([k]) => /Err$/.test(k)),
        lines: [...scene.querySelectorAll('.imm-folia-cad-stage,.imm-folia-cad-word,.imm-folia-clad-char,.imm-folia-word,.lrc-unit')].slice(0,3).map(node => {
          const box = node.getBoundingClientRect()
          return [node.className, getComputedStyle(node).opacity, ...[box.x,box.y,box.width,box.height].map(Math.round)]
        })}
      if (focused) {
        const layer=scene.querySelector('.reading-stage')
        if (!layer || layer.dataset.display !== display || scene.querySelectorAll('.reading-main').length !== 1)
          throw new Error(key+' missing or duplicated reading stage')
        if (scene.querySelector('.imm-brava-lyric,.aurora-verse > *, .imm-52hz canvas'))
          details.issues.push('overlaid extensions')
        if ((native && host()?.dataset.focused !== 'true') || layer.querySelector('.reading-main')?.textContent !== details.active)
          details.issues.push('misaligned focus layer')
        const box=layer.querySelector('.reading-stack').getBoundingClientRect()
        const main=layer.querySelector('.reading-main').getBoundingClientRect()
        if (box.top<44 || box.bottom>scene.querySelector('.imm-dock').getBoundingClientRect().top ||
          Math.abs(main.left + main.width/2 - innerWidth/2)>1) details.issues.push('readability margins')
        const units=layer.querySelectorAll('.lrc-unit')
        if (test === 'outro') {
          if (layer.dataset.waiting !== 'true' || units.length || layer.querySelector('.reading-rest') || scene.querySelector('.imm-credits'))
            details.issues.push('outro collision')
        } else if (display==='sweep') {
          if (!units.length || [...units].some(u=>u.dataset.phase !==
            (currentTime <= +u.dataset.start && +u.dataset.start !== +u.dataset.end ? 'wait' : currentTime >= +u.dataset.end ? 'done' : 'sing')))
            details.issues.push('highlight clock')
        } else if (units.length || layer.querySelectorAll('.reading-context').length !== 2 ||
          !layer.querySelector('.reading-translation')) details.issues.push('context or translation missing')
        details.inView=true
      } else if (scene.querySelector('.reading-stage')) details.issues.push('leaked focus layer')
      if (!focused && !['start', 'final'].includes(test)) checkLyricBounds(drawn, key, scene.getBoundingClientRect(), details.issues)
      if (key === 'classic' && test === 'legacy') {
        const words = [...drawn.querySelectorAll('[data-overlap-fit-line] span.relative.z-10')]
          .filter(word=>word.textContent.trim())
        if (words.length < 3) details.issues.push('missing classic word')
        const rects = words.map(word=>word.getBoundingClientRect())
        if (rects.some(r => r.left < 8 || r.right > innerWidth-8)) details.issues.push('classic word clipped')
        for (let i=1; i<rects.length; i++) {
          const a=rects[i-1], b=rects[i]
          if (Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top) && a.right>b.left)
            details.issues.push('classic words '+i+' overlap by '+(a.right-b.left))
        }
        details.gaps = rects.slice(1).map((b,i)=>Math.round(b.left-rects[i].right))
      }
      if (!focused && key === 'monet') {
        const artist = drawn.querySelector('[data-monet-artist]').getBoundingClientRect()
        const title = drawn.querySelector('[data-monet-title]')
        if (title.offsetHeight > 2*parseFloat(getComputedStyle(title).lineHeight)+1 || title.offsetHeight<1)
          details.issues.push('song title exceeds two lines')
        const slot = drawn.querySelector('[data-monet-rail]')
        const rail = slot.getBoundingClientRect()
        const box = slot.firstElementChild
        const words = box.getBoundingClientRect()
        const margin = parseFloat(getComputedStyle(box).paddingLeft)
        const inset = words.width - 2*margin
        if (inset < Math.min(rail.width-2,300) || words.left+margin < rail.left-1 || words.right-margin > rail.right+1)
          details.issues.push('collapsed or shifted lyric text')
        const cover = drawn.querySelector('[data-monet-cover]')?.getBoundingClientRect()
        const toolbar = scene.querySelector('.imm-gear').getBoundingClientRect()
        const foot = scene.querySelector('.imm-dock').getBoundingClientRect()
        const mirrored = !!drawn.querySelector('[data-monet-mirrored]')
        const gap = !cover?.width ? null : mirrored ? rail.left - cover.right : cover.left - rail.right
        details.spacing = [artist.top-toolbar.bottom, gap, foot.top-rail.bottom, rail.height, inset]
        if (test==='mirror' && !mirrored) details.issues.push('mirror setting')
        if (artist.top < toolbar.bottom+6) details.issues.push('artist under controls')
        if (gap!=null && gap<14) details.issues.push('cover obscures lyrics')
        if (rail.bottom > foot.top-6 || rail.height < 118) details.issues.push('short lyric rail')
      }
      if (key === 'machi' && ['station','konbini','kowloon'].includes(test)) {
        const {testSign} = await import('./machi.jsx')
        testSign()
        details.grade = []
        for(let el=drawn.querySelector('canvas');el;el=el.parentElement||el.getRootNode().host) {
          const css=getComputedStyle(el)
          if(css.opacity!=='1'||css.filter!=='none')details.grade.push([el.tagName,css.opacity,css.filter])
        }
      }
      await window.fixture.frame(key + '-' + test, details)
      first = false
    }
    if (!sequence) {
      root.render(null)
      await tick()
      await tick()
    }
  }
}
run().then(() => window.fixture.done(), e => window.fixture.done(String(e.stack || e)))
