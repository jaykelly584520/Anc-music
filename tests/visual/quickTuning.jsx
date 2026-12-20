import React from 'react'
import {overlayTop} from '../../src/renderer/src/hooks/overlayStack'

const $=s=>document.querySelector(s)
const ensure=(value,what)=>{if(!value)throw Error(what)}
const pointer=window.fixture.pointer
const wake=()=>window.dispatchEvent(new PointerEvent('pointermove',{isPrimary:true}))
const key=(name,node=window)=>node.dispatchEvent(new KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true}))
const hit=async(x,y)=>{
  await pointer('mouseDown',x,y)
  await pointer('mouseUp',x,y)
}
const click=async(selector)=>{
  const el=typeof selector==='string'?$(selector):selector
  ensure(el,'Missing control '+String(selector))
  const r=el.getBoundingClientRect()
  await hit(r.x+r.width/2,r.y+r.height/2)
}
const intersects=(a,b)=>a.x<b.right && b.x<a.right && a.y<b.bottom && b.y<a.bottom

export async function testQuickTuning({root,usePlayer,settle,Immersive,keys,config,changes,frame}){
  const state=usePlayer.getState
  const saves=[]
  window.fn.patchConfig=async p=>{if(p.immersiveTuning)saves.push(p.immersiveTuning);return{}}
  state().setImmersiveBgTuning({nomandEffect:'paper-texture',nomandFit:'contain'})
  const sameFrame=()=>!changes()&&!document.fullscreenElement&&state().immersive==='window'&&innerWidth===frame[0]&&innerHeight===frame[1]
  const style=()=>state().immersiveStyle
  const value=()=>state().immersiveTuning[style()]
  const test=async(label)=>{
    await settle(260)
    const issues=[]
    const panel=$('.imm-tune')
    if(!sameFrame())issues.push('changed window')
    if($('.anc-stage-error,.anc-stage-arriving'))issues.push('failed visualizer')
    if(!!panel!==($('.imm-tune-btn').getAttribute('aria-expanded')==='true'))issues.push('expanded state')
    if(style()==='bravais' && !$('.cine-line')){
      if(!parseInt($('.imm-brava')?.dataset.loaded))issues.push('empty tile wall')
      if(getComputedStyle($('.imm'),'::before').content!=='none')issues.push('wall masked')
    }
    if(panel) {
      const bar=$('.imm-dock')
      const bounds=panel.getBoundingClientRect()
      const button=$('.imm-tune-btn').getBoundingClientRect()
      if(bounds.right>innerWidth || bounds.top<0 || bounds.x<0 || panel.scrollWidth>panel.clientWidth+1)issues.push('popover bounds')
      if(intersects(bar.getBoundingClientRect(),bounds)||intersects(bar.getBoundingClientRect(),button))issues.push('dock occlusion')
      if(getComputedStyle(bar).backgroundImage!==getComputedStyle(panel).backgroundImage)issues.push('surface')
      if(overlayTop()!=='imm-tune')issues.push('escape ordering')
      if(!$('.imm-tune-away'))issues.push('no click guard')
      for (const line of document.querySelectorAll('.reading-verse, .reading-context, .cine-line.on, .imm-brava-lyric')) {
        if (intersects(line.getBoundingClientRect(),bounds))issues.push('text behind controls: '+line.className)
      }
      for(const el of panel.querySelectorAll('button,[role=slider]')){
        const r=el.getBoundingClientRect()
        if(!el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))issues.push('occluded '+el.textContent)
      }
    }
    const focus=$('.reading-stage')
    if(focus){
      if(focus.dataset.align!==value().layout || focus.dataset.display!==value().presentation)issues.push('layout binding')
      const box=$('.reading-area').getBoundingClientRect()
      const text=$('.reading-main').getBoundingClientRect()
      if(text.top<box.top-1||text.bottom>box.bottom+1||text.x<box.x-1||text.right>box.right+1)issues.push('verse outside')
      if(document.querySelectorAll('.reading-main').length!==1)issues.push('duplicate verse')
    }
    await window.fixture.frame(label,{issues,style:style(),state:value(),panel:!!panel,saves:saves.length})
  }
  const pick=async s=>{
    const el=Array.from(document.querySelectorAll('.imm-tune button')).find(n=>n.textContent===s)
    ensure(el,'No choice '+s)
    await click(el)
    await settle(110)
  }
  const open=async()=>{
    wake()
    await settle(175)
    await click('.imm-tune-btn')
    await settle(210)
    ensure($('.imm-tune'),'Button did not open '+style())
  }
  const outside=async (x,y)=>{
    ensure(document.elementFromPoint(x,y)?.matches('.imm-tune-away'),'Outside guard '+x+'/'+y)
    const before=state().currentTime
    await hit(x,y)
    await settle(130)
    ensure(!$('.imm-tune,.imm-tune-away') && overlayTop()!=='imm-tune' && sameFrame() && state().currentTime===before,'Outside click')
  }
  const mount=async mode=>{
    usePlayer.setState({immersiveStyle:mode,currentTime:13.6,playing:false})
    if(mode===keys[0])root.render(<div className="app"><Immersive /></div>)
    await settle(980)
    const start=performance.now()
    while($('.anc-stage-arriving') && performance.now()-start<10000)await settle(150)
    await settle(240)
    ensure($('.imm')?.dataset.style===mode && value().presentation==='motion','Initial mode '+mode)
    await open()
  }
  if(config.get('samples')==='edges'){
    const base='http://127.0.0.1:27890'
    window.fn.wallpaper={customMedia:async()=>({ok:true,url:base+'/cover?coverId=art-1',kind:'image',name:'竖幅'})}
    state().setImmersiveBgTuning({wpLibrary:'custom',wpCustomId:'poster',wpFit:'contain'})
    state().addImmBgUrl(base+'/stage/one')
    await mount(keys[0])
    for (const mode of ['common','monet','nomand','latent','sora','url','wallpaper']){
      state().setImmersiveBgMode(mode)
      await settle(840)
      if(mode==='url')ensure($('.imm-bg-url')?.src===base+'/stage/one','Embedded backdrop')
      if(mode==='wallpaper'){
        const deadline=performance.now()+6000
        while(!$('.imm-wp-still')?.naturalWidth && performance.now()<deadline)await settle(60)
        ensure($('.imm-wp-still')?.naturalWidth,'Wallpaper')
      }
      await outside(innerWidth*.4,innerHeight*.55)
      await test('dismiss-'+mode)
      await open()
    }
    // The transparent border, underlying canvas, title strip and player are
    // separate hit targets. Native drags outside a slider must not count as taps.
    const b=$('.imm-tune').getBoundingClientRect()
    for(const [x,y] of [[b.left-3,b.y+b.height/2],[b.right+3,b.y+b.height/2],
      [b.left+30,b.y-3],[b.left+30,b.bottom+3],[4,innerHeight-6]]) {
      await outside(x,y)
      await open()
    }
    await hit(innerWidth*.5,25)
    await settle(180)
    ensure(!$('.imm-tune') && sameFrame(),'Title strip')
    await open()
    const bar='.imm-dock'
    const time=$(bar+' .time-toggle')
    const before=time.textContent
    await click(time)
    await settle(140)
    ensure(!$('.imm-tune') && time.textContent!==before && sameFrame(),'Dock action')
    await click(time)
    await open()
    await click(bar+' [data-queue-toggle]')
    await settle(180)
    ensure(!$('.imm-tune') && $('.imm-queue'),'Queue replaces popover')
    const close=$('.imm-queue-x')
    const x=close.getBoundingClientRect()
    ensure(close.contains(document.elementFromPoint(x.x+x.width/2,x.y+x.height/2)),'Close behind queue')
    await window.fixture.frame('dismiss-queue',{issues:[],panel:!!$('.imm-tune'),style:style()})
    await click('.imm-queue-x')
    await settle(220)
    ensure(!$('.imm-queue')&&$('.imm-tune-btn')&&sameFrame(),'Queue close')
    await open()
    await click('.imm-gear')
    await settle(470)
    ensure(!$('.imm-tune') && $('.imm-panel'),'Style panel replaces popover')
    await hit(10,innerHeight*.5)
    await settle(370)
    ensure(!$('.imm-panel') && !$('.imm-tune') && sameFrame(),'Exit style panel')
    await open()
    const thumb=$('.imm-tune [aria-label="字号"] .slider-track').getBoundingClientRect()
    await pointer('mouseDown',thumb.x+thumb.width*.5,thumb.y+1)
    await pointer('mouseMove',thumb.x-110,thumb.y-42)
    await pointer('mouseUp',thumb.x-110,thumb.y-42)
    await settle(270)
    ensure($('.imm-tune') && value().fontScale===.8,'Captured drag')
    await pick('恢复默认')
    await test('dismiss-drag')
    await settle(5450)
    ensure($('.imm.idle') && $('.imm-tune') && getComputedStyle($('.imm-tune-wrap')).opacity==='1','Open controls while idle')
    await outside(68,innerHeight*.45)
    await settle(270)
    ensure(!$('.imm.idle') && sameFrame(),'Wake on outside click')
    await test('dismiss-awake')
    await open()
    window.dispatchEvent(new Event('blur'))
    await settle(150)
    ensure(!$('.imm-tune') && sameFrame(),'Window blur')
    await open()
    const rows=state().lyrics
    usePlayer.setState({lyrics:[]})
    await settle(640)
    ensure(!$('.imm-tune-segs') && $('.imm-tune-btn[aria-expanded=true]'),'No lyrics')
    await test('dismiss-instrumental')
    usePlayer.setState({lyrics:rows})
    await settle(560)
    ensure($('.imm-tune-segs'),'Restore lyrics')
    await outside(120,innerHeight*.43)
    await test('dismiss-restored')
    return
  }
  if(config.get('samples')==='matrix'){
    for(const mode of keys){
      await mount(mode)
      await pick('左对齐')
      ensure($('.reading-stage')?.dataset.align==='left' && getComputedStyle($('.reading-main')).textAlign==='left',mode+' left')
      await pick('整句阅读')
      await pick('错落')
      ensure($('.reading-context')&&value().presentation==='line'&&value().layout==='stagger','stagger '+mode)
      await test(mode+'-stagger')
      await pick('恢复默认')
      // Pause must repaint at the same position, without a seek or a play event.
      await settle(620)
      ensure(!$('.reading-stage') && value().presentation==='motion' && value().layout==='center',mode+' reset')
      ensure(state().currentTime===13.6 && !state().playing,mode+' playback changed')
      await test(mode+'-motion')
      await outside(42,innerHeight*.48)
    }
    return
  }
  await mount(keys[0])
  await test('quick-default')
  const dial=async (n,to)=>{
    const track=$('.imm-tune [aria-label="'+n+'"] .slider-track')
    ensure(track,'Missing dial '+n)
    const r=track.getBoundingClientRect()
    const at=(type,v)=>pointer(type,r.x+r.width*v,r.y+r.height/2)
    await at('mouseDown',.22)
    for(const ratio of [.46,.52,.69,to])await at('mouseMove',ratio)
    await at('mouseUp',to)
    await settle(300)
    ensure($('.imm-tune') && saves.length>0,'Drag closed popover or lost save')
  }
  await dial('强度',.08)
  ensure(value().intensity<.56,'Low strength')
  await test('quick-low')
  await dial('强度',.92)
  ensure(value().intensity>1.82,'High strength')
  await test('quick-high')
  await dial('字号',.94)
  ensure(value().fontScale>1.34 && saves.at(-1)[style()].fontScale===value().fontScale,'Font scale persistence')
  await settle(640)
  await test('quick-large')
  await pick('居中')
  ensure($('.reading-stage[data-display="sweep"] .lrc-unit') && getComputedStyle($('.reading-main')).textAlign==='center','sweep')
  const initial=parseFloat(getComputedStyle($('.reading-main')).fontSize)
  await test('quick-center')
  await dial('字号',.08)
  ensure(parseFloat(getComputedStyle($('.reading-main')).fontSize)<initial*.8,'Font size ineffective')
  await pick('左对齐')
  ensure(getComputedStyle($('.reading-main')).textAlign==='left','left')
  await test('quick-left')
  await pick('错落')
  const before=getComputedStyle($('.reading-main')).textAlign
  await test('quick-stagger')
  usePlayer.setState({currentTime:16.25})
  await settle(310)
  ensure(before==='left' && getComputedStyle($('.reading-main')).textAlign==='right','Alternate edges')
  await test('quick-next')
  await pick('整句阅读')
  await dial('光感',.25)
  ensure($('.reading-context') && parseFloat(getComputedStyle($('.reading-main')).getPropertyValue('--imm-light'))<.85,'reader intensity')
  await test('quick-reading')
  for (const [x,y] of [[60,innerHeight*.5],[innerWidth-32,112],[innerWidth*.46,innerHeight-136]]) {
    await outside(x,y)
    await open()
    ensure($('.imm-tune [aria-pressed=true]')?.textContent==='整句阅读' && value().layout==='stagger','Reopen lost settings')
  }
  await click('.imm-tune-btn')
  await settle(160)
  ensure(!$('.imm-tune'),'second click')
  await open()
  const size=$('.imm-tune [aria-label="字号"]')
  size.focus()
  key('End',size)
  await settle(180)
  ensure(value().fontScale===1.4,'keyboard')
  key('Escape',size)
  await settle(250)
  ensure(!$('.imm-tune') && document.activeElement===$('.imm-tune-btn') && sameFrame(),'Esc')
  usePlayer.setState({currentTime:27.1})
  await open()
  await test('quick-long')
  await pick('原版动效')
  await settle(640)
  ensure(!$('.reading-stage') && value().presentation==='motion','Return to original')
  await pick('恢复默认')
  await settle(540)
  ensure(value().layout==='center'&&value().fontScale===1&&value().intensity===1,'reset')
  await test('quick-reset')
  await click('.imm-chip[aria-keyshortcuts]')
  await settle(360)
  ensure(!$('.imm-tune') && $('.cine-line.on'),'top click and scroll')
  await open()
  const px=()=>parseFloat(getComputedStyle($('.cine-line.on')).fontSize)
  const px0=px()
  await dial('字号',.97)
  ensure(px()>px0*1.3,'scroll size')
  await pick('左对齐')
  await test('quick-scroll')
  await pick('错落')
  await test('quick-alternate')
  await pick('恢复默认')
  await outside(56,innerHeight*.45)
  await test('quick-closed')
}
