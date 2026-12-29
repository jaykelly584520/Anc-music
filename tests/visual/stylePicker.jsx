import {recordStyle} from '../../src/shared/recordStyles'
import {overlayTop} from '../../src/renderer/src/hooks/overlayStack'

const $=s=>document.querySelector(s)
const rect=s=>$(s).getBoundingClientRect()
const check=(ok,label)=>{if(!ok)throw Error('Picker '+label)}
const {pointer}=window.fixture
async function waitFor(fn,label) {
  const deadline=performance.now()+18000
  while(!fn()){
    check(performance.now()<deadline,label)
    await new Promise(r=>setTimeout(r,36))
  }
}

export async function testPicker({usePlayer,settle,frame,keys}) {
  const state=usePlayer.getState
  const pages=['vinyl','aurora','prism','sleeve','mist','spectrum','fluid','echo']
  const original=state().config
  const queue=state().queue
  let saved={...original}
  window.fn.patchConfig=async patch=>{
    saved={...saved,...patch}
    return {ok:true,data:saved}
  }
  const hit=async (x,y)=>{
    await pointer('mouseDown',x,y)
    await pointer('mouseUp',x,y)
    await settle(55)
  }
  const click=async s=>{
    const b=rect(s)
    await hit(b.x+b.width/2,b.y+b.height/2)
  }
  const checkCredit=()=>{
    check(!$('.style-use') && !/应用特效歌词|应用普通歌词|完成/.test($('.imm-pn-head').textContent),'unexpected confirmation')
    const s='.imm-panel > .copyright'
    check($(s)?.textContent==='© 有朝｜設計事務所','studio credit')
    const panel=rect('.imm-panel'),credit=rect(s)
    check(credit.height>0 && credit.top>=rect('.imm-pn-style').bottom-1 &&
      credit.bottom<=panel.bottom && credit.left-panel.left<24,'credit below controls')
  }
  const open=async()=>{
    await waitFor(()=>$('.np-fx-btn'),'missing player entry')
    await click('.np-fx-btn')
    await waitFor(()=>$('.imm-panel-scrim:modal .imm-pn-grid'),'missing modal')
    await settle(175)
    const b=rect('.imm-panel')
    check(b.width>Math.min(1500,innerWidth*.7) && Math.abs(b.left+b.right-innerWidth)<4 && b.height<=innerHeight,'size and centering')
    check(state().immersive==='editor' && overlayTop()==='imm-panel','editor layer')
    checkCredit()
  }
  const pagesTab=async()=>{
    await click('.style-modes button:last-child')
    await waitFor(()=>$('.record-choices-list'),'page tab')
    checkCredit()
  }
  const painted = async (key, isPreview) => {
    const host=(isPreview?'.imm-pn-pv ':'.anc-stage-viewport ')+'.anc-original-stage[data-mode="'+key+'"]'
    const started=performance.now()
    await waitFor(()=>{
      const stage=$(host)
      const layer=stage?.shadowRoot?.querySelector('[data-visualizer-style="'+key+'"]:not([inert])')
      if ($('.anc-stage-error')) throw Error('stage failed '+key)
      return !!layer && !$('.anc-stage-arriving') && getComputedStyle(layer).opacity>.97 &&
        [...layer.querySelectorAll('canvas')].some(canvas=>canvas.width>120 && canvas.getBoundingClientRect().width>120)
    },'paint '+host)
    await settle(370)
    await window.fixture.frame((isPreview?'preview-':'applied-')+key,{issues:[],ms:Math.round(performance.now()-started)})
  }
  await open()
  check([...document.querySelectorAll('.style-modes button')].map(b=>b.textContent).join()==='特效歌词,普通歌词','style names')
  check(!!$('.imm-pn-style-right') && !!$('.imm-pn-pv'),'parameter panel and preview')
  check($('.imm-panel-scrim').contains(document.activeElement),'modal focus')
  const extension={bravais:'.imm-brava',rings:'.imm-52hz',aurora:'.imm-aurora'}
  const activeLayer=key=>{
    const preview=$('.imm-pn-pv')
    if (preview.querySelector('.anc-stage-error')) throw Error('stage failed '+key)
    if (extension[key]) return preview.querySelector(extension[key])
    const stage=preview.querySelector('.anc-original-stage[data-mode="'+key+'"]')
    return stage?.shadowRoot?.querySelector('[data-visualizer-style="'+key+'"]:not([inert])')
  }
  const select=async key=>{
    const selector='.imm-pn-grid [data-key="'+key+'"]'
    const card=$(selector)
    check(!!card,'missing '+key)
    card.scrollIntoView({block:'nearest',behavior:'instant'})
    await click(selector+' .imm-pn-tile-art')
    const placeholder=$('.imm-pn-pv [data-loading-style]')
    check(placeholder ? placeholder.dataset.loadingStyle===key : activeLayer(key),'stale effect after click '+key)
    check(state().immersiveStyle===key && state().immersive==='window' && card.matches('[aria-pressed=true]'),'single click '+key)
    check(saved.lyricsView==='effect' && saved.immersiveStyle===key,'not saved on click '+key)
  }
  // Keep the playback store ticking while clicking the thumbnails, as it does with a live track.
  usePlayer.setState({playing:true})
  const timer=setInterval(()=>usePlayer.setState(s=>({currentTime:s.currentTime+.04})),40)
  try {
    for (const key of keys) {
      const start=performance.now()
      await select(key)
      await waitFor(()=>{
        const layer=activeLayer(key)
        return layer && layer.getBoundingClientRect().width>100 && getComputedStyle(layer).opacity>.97 &&
          !$('.imm-pn-pv .anc-stage-arriving') && !layer.querySelector('[data-picture-arriving]')
      },'visible preview '+key)
      console.log('visible preview',key,Math.round(performance.now()-start))
      if (key==='nebbia') {
        const canvas=activeLayer(key).querySelector('canvas')
        const width=canvas.clientWidth*Math.min(devicePixelRatio,2)
        const ratio=canvas.getBoundingClientRect().width/canvas.clientWidth
        const expected=ratio<=.5 ? .5 : ratio<=.75 ? .75 : 1
        check(Math.abs(canvas.width-width*expected)<2,'wrong shader size '+[canvas.width,width,expected])
        console.log('visible preview pixels',canvas.width,canvas.height,expected)
      }
    }
  } finally {
    clearInterval(timer)
    usePlayer.setState({playing:false,currentTime:13.6})
  }
  // Successive choices, including crossing between renderers, must leave the last one visible.
  for (const key of ['sonnet','lumiere','rings','metaphor','aurora']) await select(key)
  await waitFor(()=>activeLayer('aurora') && !$('.anc-stage-arriving'),'last click wins')
  check(!!$('.imm-pn-tile-rand'),'random')
  await click('.style-step [aria-label="下一档"]')
  check(state().immersiveStyle===keys[0],'wrap forward')
  await click('.style-step [aria-label="上一档"]')
  check(state().immersiveStyle===keys.at(-1),'wrap backward')
  $('.imm-pn-grid [data-key="'+keys[7]+'"]').click()
  await settle(1200)
  await window.fixture.frame('editor-lyrics',{issues:[],frame})
  await pagesTab()
  const pictures=()=>[...document.querySelectorAll('.record-choices-list [data-player-cover] img')]
  await waitFor(()=>pictures().filter(img=>img.naturalWidth).length===pages.length,'cover')
  const mainCover=$('.record-large-preview [data-player-cover] img')
  await Promise.all([mainCover,...pictures()].map(img=>img.decode()))
  check([mainCover,...pictures()].every(img=>!img.hidden && img.getBoundingClientRect().width>0),'decoded cover visible')
  check(new Set([...document.querySelectorAll('.record-choices-list .record-stage')].map(s=>s.dataset.stage)).size===pages.length,'shared scenes')
  await settle(1000)
  await window.fixture.frame('editor-records',{issues:[],frame})
  check($('.imm-panel-scrim').getAttribute('aria-label')==='普通歌词','regular title')
  await click('.style-modes button:first-child')
  usePlayer.setState({playing:true})
  await click('.imm-pn-pv-tools .imm-pn-seg button:first-child')
  await select('sonnet')
  await waitFor(()=>activeLayer('sonnet') && $('.imm-pn-pv [data-preview-source="sample"]') && !$('.anc-stage-arriving'),'sample switch')
  await select('lumiere')
  await waitFor(()=>activeLayer('lumiere') && !$('.anc-stage-arriving'),'sample second switch')
  await click('.imm-pn-pv-tools .imm-pn-seg button:last-child')
  await waitFor(()=>$('.imm-pn-pv [data-preview-source="live"]'),'restore live preview')
  await select('sonnet')
  await painted('sonnet',true)
  await click('.imm-pn-grid [data-key="metaphor"]')
  await painted('metaphor',true)
  await click('.imm-pn-grid [data-key="sonnet"]')
  await painted('sonnet',true)
  const live=$('.imm-pn-pv .anc-original-stage')
  const canvas=live.shadowRoot.querySelector('[data-visualizer-style="sonnet"] canvas')
  await click('.imm-pn-back')
  check(live===$('.anc-stage-viewport .anc-original-stage') && !$('.anc-stage-arriving'),'live renderer was restarted on apply')
  check(canvas.isConnected,'live canvas was discarded')
  check(state().immersive==='window' && !state().showLyrics && !$('.imm-panel-scrim'),'enter')
  await painted('sonnet',false)
  // Applying the already selected style must also exit the scrolling overlay.
  await click('.imm-chip[aria-keyshortcuts="Control+L"]')
  check(!!$('.cine-lines'),'scrolling lyrics')
  await click('.imm-gear')
  await waitFor(()=>$('.imm-panel-scrim:modal .imm-pn-grid'),'reopen from scrolling lyrics')
  await settle(210)
  await select('sonnet')
  await click('.imm-pn-back')
  await waitFor(()=>$('.anc-stage-viewport .anc-original-stage[data-mode="sonnet"]') && !$('.anc-stage-arriving'),'apply from scrolling lyrics')
  check(!$('.cine-lines') && !$('.imm-panel-scrim'),'scrolling layer blocked the effect')
  const escapeToHome=async label=>{
    const {queue,index,playing,currentTime}=state()
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))
    await settle(180)
    check(!state().showLyrics && !state().immersive && state().route.name==='home' &&
      $('[data-home]') && !$('.imm-panel-scrim,.nowplaying,.imm') && !overlayTop(),'Esc to home '+label)
    check(state().queue===queue && state().index===index && state().playing===playing &&
      state().currentTime===currentTime,'Esc interrupted playback '+label)
  }
  const expand=async()=>{
    const cover='.np-art[aria-label="放大播放页"]'
    await waitFor(()=>$(cover),'home cover')
    await settle(160)
    await click(cover)
    await settle(300)
    check(!$('.imm-panel-scrim'),'reopened the picker instead of the player')
  }
  const regular=async()=>{
    await expand()
    await waitFor(()=>$('.np-fx-btn'),'regular player')
    check(!state().immersive && state().showLyrics && $('.nowplaying.np-'+recordStyle(saved.nowPlayingStyle)),'reopen regular style')
  }
  const effect=async key=>{
    await expand()
    check(state().immersive==='window' && !state().showLyrics &&
      state().immersiveStyle===key && $('.imm-gear'),'reopen effect '+key)
  }
  await escapeToHome('effect')
  await effect('sonnet')
  await click('.imm-gear')
  await waitFor(()=>$('.imm-panel-scrim:modal .imm-pn-grid'),'settings from effect')
  await settle(220)
  await pagesTab()
  check(saved.lyricsView==='effect','browsing regular tab changed selection')
  await click('.record-choices-list [data-key="aurora"]')
  check(saved.lyricsView==='regular' && saved.nowPlayingStyle==='aurora' && state().immersive==='editor','switch to regular')
  await escapeToHome('regular settings')
  await regular()
  usePlayer.setState({playing:false,route:{name:'settings'}})
  await escapeToHome('regular')
  await regular()
  await open()
  check(saved.lyricsView==='regular','browsing effects changed selection')
  await select('sonnet')
  await escapeToHome('effect settings')
  await effect('sonnet')
  const beforeBack = {index:state().index, playing:state().playing, time:state().currentTime}
  await click('.imm-winbtn[aria-label="返回首页"]')
  await waitFor(()=>!state().immersive && !state().showLyrics && state().route.name==='home','effect back to home')
  check(saved.lyricsView==='effect','player back changed saved effect mode')
  check(state().queue===queue && state().index===beforeBack.index && state().playing===beforeBack.playing &&
    state().currentTime===beforeBack.time,'player back interrupted playback')
  await effect('sonnet')
  await click('.imm-gear')
  await waitFor(()=>$('.imm-panel-scrim:modal .imm-pn-grid'),'settings after return')
  await pagesTab()
  await click('.record-choices-list [data-key="aurora"]')
  await escapeToHome('regular after effect back')
  await regular()
  for (const style of pages) {
    await open()
    await pagesTab()
    const s='.record-choices-list [data-key="'+style+'"]'
    $(s).scrollIntoView({block:'nearest'})
    await settle(50)
    const b=rect(s)
    await pointer('hover',b.x+b.width/2,b.y+b.height/2)
    await settle(170)
    check(rect(s).width===b.width && getComputedStyle($(s+' .imm-pn-tile-art')).transform==='none','no zoom')
    await click(s)
    check($('.record-large-preview .record-stage').dataset.stage===style && !!$('.imm-panel-scrim'),'preview '+style)
    check(state().config.nowPlayingStyle===style && saved.nowPlayingStyle===style && saved.lyricsView==='regular','saved before leaving '+style)
    await click('.imm-pn-back')
    await settle(350)
    check(!$('.imm-panel-scrim')&&!state().immersive&&recordStyle(state().config.nowPlayingStyle)===style &&
      $('.nowplaying.np-'+style),'pick '+style)
    await waitFor(()=>$('.np-visual [data-player-cover] img')?.naturalWidth,'player artwork '+style)
    if (style==='sleeve') {
      const {jumpTo,toggle,mode,playOrder,index}=state()
      const chosen=[]
      const order=queue.map((_,i)=>(i*5)%queue.length)
      usePlayer.setState({index:order[3],mode:'shuffle',playOrder:order,
        jumpTo:i=>chosen.push(i),toggle:()=>chosen.push('toggle')})
      await settle(850)
      const b=rect('.np-visual .record-wall')
      const y=b.y+b.height*.5,points=new Map()
      for(let x=Math.ceil(b.x);x<b.right;x++){
        const target=document.elementFromPoint(x,y)?.closest('button.record-sleeve')
        if(!target)continue
        const offset=Number(target.dataset.offset)
        if(!points.has(offset))points.set(offset,[])
        points.get(offset).push(x)
      }
      for(let o=-3;o<=3;o++){
        const xs=points.get(o)
        check(xs?.length>3,'sleeve not clickable '+o)
        await hit(xs[Math.floor(xs.length/2)],y)
        check(chosen.pop()===(o===0?'toggle':order[o+3]),'wrong sleeve '+o)
      }
      await pointer('hover',9,15)
      await settle(350)
      await window.fixture.frame('stage-sleeve',{issues:[],widths:[...points.values()].map(p=>p.length)})
      usePlayer.setState({jumpTo,toggle,mode,playOrder,index})
      continue
    }
    await settle(340)
    await window.fixture.frame('stage-'+style,{issues:[],style})
  }
  await open()
  await pagesTab()
  usePlayer.setState({index:1})
  await waitFor(()=>pictures().filter(img=>img.naturalWidth&&img.src.includes('art-1')).length===pages.length,'song change')
  usePlayer.setState({index:-1,queue:[]})
  await settle(145)
  check(!pictures().length && document.querySelectorAll('.record-choices-list [data-player-cover]').length===pages.length,'missing cover')
  await click('.imm-pn-back')
  usePlayer.setState({index:0,queue,config:original})
  await settle(370)
}
