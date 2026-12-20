import React from 'react'

const kinds = {dithering:'pixels','fluted-glass':'glass','paper-texture':'paper','halftone-dots':'dots','lens-distortion':'lens',ascii:'glyphs'}
const scene = () => document.querySelector('.anc-original-stage')?.shadowRoot || document
const waitUntil = async (predicate, description) => {
  const start=performance.now()
  while(!predicate()) {
    if(performance.now()-start>11000)throw Error('Timed out: '+description)
    await new Promise(r=>setTimeout(r,60))
  }
}
const find = selector => [...scene().querySelectorAll(selector)].at(-1)

// Backing store pixels are not display pixels at 125% / 150% / 200% Windows scaling.
// Check the final GPU surface in both the shadow stage and the settings preview.
function inspectSurface(root, issues) {
  for(const canvas of root.querySelectorAll('[data-nomand-effect] canvas,[data-paper-shader] > canvas')) {
    const owner=canvas.closest('[data-nomand-effect]') ?? canvas.parentElement
    const surface=canvas.getBoundingClientRect(), box=owner.getBoundingClientRect()
    if(!surface.width || !surface.height || ['left','top','width','height'].some(key=>Math.abs(surface[key]-box[key])>2))
      issues.push('shader canvas '+[surface.width,surface.height,box.width,box.height].join('/'))
  }
}

export async function testBackgrounds({root, usePlayer, settle, Immersive, config, queue, frame}) {
  const state=usePlayer.getState
  const reports=[]
  window.fn.patchConfig = async patch => { reports.push(patch); return {} }
  const patch=overrides => state().setImmersiveBgTuning(overrides)
  const local=config.get('keys')==='rings'
  usePlayer.setState({immersiveStyle:local?'rings':'tempera', currentTime:13.6, playing:false, immersiveBgMode:'nomand'})
  if(state().immersiveBgTuning.nomandFit!=='contain') throw Error('Default music art should be complete')
  if(config.get('samples')==='matrix')return exerciseMatrix({state,usePlayer,root,Immersive,frame,settle,patch,config})
  if(config.get('backdrops')==='1') return exerciseBackgrounds({state,usePlayer,root,Immersive,frame,settle,patch,reports,local})
  patch({nomandOriginalColors:true,nomandDotOriginalColors:true,nomandOverlayEnabled:false,nomandSize:1.5})
  root.render(<div className="app"><Immersive /></div>)
  await waitUntil(()=>find('[data-nomand-fit]'),'background mount')
  // Evaluate the full sleeve when the real controls have faded. Before the idle
  // timeout the floating dock legitimately covers the lowest color band.
  await waitUntil(()=>document.querySelector('.imm.idle') &&
    getComputedStyle(document.querySelector('.imm-dock')).opacity==='0','controls fade')
  const capture=async (effect,fit,tag,aspect=1) => {
    patch({nomandEffect:effect,nomandFit:fit})
    let node
    await waitUntil(()=>{
      node=find('[data-nomand-effect="'+effect+'"][data-nomand-fit="'+fit+'"]')
      if(!node?.querySelector('canvas')?.width)return false
      if(fit==='cover')return true
      const rect=node.querySelector('[data-artwork-rect]')?.dataset.artworkRect.split(',').map(Number)
      return rect && Math.abs(rect[2]/rect[3]-aspect)<.015
    },effect+' '+tag)
    await settle(440)
    if(effect==='ascii'){
      await waitUntil(()=>node.querySelector('[data-ascii-ready="1"]'),'glyphs first paint '+tag)
      await settle(80)
    }
    const issues=[]
    inspectSurface(node,issues)
    const rect=node.querySelector('[data-artwork-rect]')?.dataset.artworkRect.split(',').map(Number)
    if(fit==='contain') {
      const [x,y,w,h,a,b]=rect || []
      if(!(x>=0 && y>=0 && x+w<=a && y+h<=b && Math.abs(2*x+w-a)<=1 && Math.abs(2*y+h-b)<=1))
        issues.push('off center')
      if(Math.abs(a/b-frame[0]/frame[1])>.01)issues.push('viewport')
      if(Math.abs(w/h-aspect)>.015)issues.push('aspect')
    }
    if(node.clientWidth<frame[0]-4 || node.clientHeight<frame[1]-4)issues.push('incomplete stage')
    if(state().immersiveBgTuning.nomandFit!==fit || state().immersiveBgTuning.nomandEffect!==effect)issues.push('state')
    if(!reports.some(p=>p.immersiveBgTuning?.nomandFit===fit && p.immersiveBgTuning.nomandEffect===effect))issues.push('settings')
    await window.fixture.frame(kinds[effect]+'-'+tag,{issues,fit,rect,stage:[node.clientWidth,node.clientHeight]})
  }
  if(config.get('framing')==='1'){
    for(const effect of Object.keys(kinds)){
      if(!local)await capture(effect,'cover','fill')
      await capture(effect,'contain','full')
    }
    usePlayer.setState({index:1})
    await capture('dithering','contain','portrait',320/500)
    usePlayer.setState({index:0})
    await settle(25)
    usePlayer.setState({index:2})
    await capture('dithering','contain','landscape',800/300)
    usePlayer.setState({index:0})
    await capture('dithering','contain','return')
    // A viewport resize is independent of the song. No previous texture may remain cropped.
    for(const [w,h,tag] of [[824,870,'tall'],[1392,536,'wide'],[...frame,'restored']]){
      await window.fixture.resize(w,h)
      await waitUntil(()=>{
        const a=find('[data-artwork-rect]')?.dataset.artworkRect.split(',').map(Number)
        return a && Math.abs(innerWidth-w)<=1 && Math.abs(innerHeight-h)<=1 && Math.abs(a[4]/a[5]-w/h)<.01
      },'resize '+tag)
      await settle(340)
      const rect=find('[data-artwork-rect]').dataset.artworkRect.split(',').map(Number)
      const [x,y,iw,ih,a,b]=rect
      const issues=(iw===ih && x>=0 && y>=0 && x+iw<=a && y+ih<=b && !document.fullscreenElement)?[]:['resize']
      inspectSurface(scene(),issues)
      await window.fixture.frame('resize-'+tag,{issues,rect,stage:[innerWidth,innerHeight]})
    }
    usePlayer.setState({index:3,queue:queue.map((track,i)=>i===3?{...track,coverId:'broken-art'}:track)})
    for(const fit of ['contain','cover']){
      patch({nomandFit:fit})
      await waitUntil(()=>find('[data-nomand-fit="'+fit+'"] [data-framing=plain] img')?.hidden,'fallback '+fit)
      await settle(760)
      const issues=document.querySelector('.anc-stage-error,.anc-stage-arriving')||find('[data-artwork-rect]')?['stale cover']:[]
      await window.fixture.frame('missing-'+fit,{issues,fit})
    }
    usePlayer.setState({index:0,queue})
    await capture('dithering','contain','recovered')
    return
  }
}

async function exerciseBackgrounds({state,usePlayer,root,Immersive,frame,settle,patch,reports,local}) {
  const base='http://127.0.0.1:27890'
  const ref={web:0,scene:0}
  let scans=0, custom=null
  let notify=()=>{}
  let selectedFile='image'
  let videoUrl=''
  const effects=[]
  const source=(live,id)=>({id,title:id,live,kind:live || 'image',preview:'preview.png',file:'wallpaper.html'})
  const saved=await fetch(base+'/cover?coverId=art-1').then(r=>r.blob())
  const picture=URL.createObjectURL(saved)
  window.fn.monetImage={
    onChanged:f=>{notify=f;return()=>{}}, get:async()=>custom,
    choose:async()=>{custom=picture;notify();return picture},
    clear:async()=>{custom=null;notify();return true}
  }
  window.fn.wallpaper={
    library:async ({refresh}={})=>{
      scans++
      return {ok:true,base,currentId:'second',engineDir:'library',
        items:refresh?[source(null,'new')]:[source('web','first'),source(null,'second'),source('scene','third')]}
    },
    webFrame:async()=>{ref.web++;return {ok:true,url:base+'/stage/web'}},
    sceneFrame:async options=>{ref.scene++;effects.push(options);return {ok:true,url:base+'/stage/scene?fps='+options.fps}},
    releaseWebFrame:async()=>{ref.web--},releaseSceneFrame:async()=>{ref.scene--},
    customMedia:async id=>id==='missing'?{ok:false}:({ok:true,kind:selectedFile,url:videoUrl||picture,name:'晨间习作'}),
    pickCustom:async()=>({ok:true,path:'offline-test/多重光线与暗部倒影 · 海上日出与远方的群岛横幅高清壁纸.png'}),customClear:async()=>true
  }
  const get=query=>document.querySelector(query)
  const click=async(selector,label)=>{
    const node=[...document.querySelectorAll(selector)].find(n=>!label||n.textContent.trim()===label)
    if(!node)throw Error('Button missing '+selector+' '+label+' '+get('.imm-pn-tabbody')?.textContent?.slice(0,120))
    node.click();await settle(65)
  }
  const choose=async(label,value)=>{
    const el=get('select[aria-label="'+label+'"]')
    if(!el)throw Error('Select missing '+label)
    el.value=value
    el.dispatchEvent(new Event('change',{bubbles:true}))
    await settle(90)
  }
  const type=async(selector,text)=>{
    const el=get(selector)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,text)
    el.dispatchEvent(new Event('input',{bubbles:true}))
    await settle(50)
  }
  const check=(ok,label)=>{if(!ok)throw Error(label)}
  const snap=async(tag,extra={})=>{
    const issues=[]
    if(document.fullscreenElement || frame[0]!==innerWidth || frame[1]!==innerHeight)issues.push('window')
    const body=get('.imm-pn-tabbody')
    if(body && body.scrollWidth>body.clientWidth+3)issues.push('panel overflow')
    if(get('.imm-pn-bgm') && get('.imm-pn-bgm').querySelectorAll('[aria-pressed=true]').length!==1)issues.push('selection')
    await window.fixture.frame(tag,{issues,mode:state().immersiveBgMode,scans,...extra})
  }
  const setMode=async mode=>{state().setImmersiveBgMode(mode);await settle(780)}
  const title={common:'通用',monet:'莫奈',nomand:'漫游',latent:'隐现',url:'嵌入',sora:'空',wallpaper:'壁纸引擎'}
  root.render(<div className="app"><Immersive /></div>)
  await waitUntil(()=>find('[data-nomand-fit] canvas'),'initial')
  await click('.imm-gear')
  await waitUntil(()=>get('.imm-pn-tab'),'tabs')
  await click('.imm-pn-tab','背景')
  check(document.querySelectorAll('.imm-pn-bgm-card').length===7,'all seven background buttons')
  for(const [mode,label] of Object.entries(title)){
    await click('.imm-pn-bgm-card',label)
    check(state().immersiveBgMode===mode && reports.some(p=>p.immersiveBgMode===mode),'not saved '+mode)
    await settle(300)
    await snap('panel-'+mode)
    if(mode==='monet'||mode==='nomand'){
      if(mode==='nomand'){
        await choose('封面显示','cover')
        check(state().immersiveBgTuning.nomandFit==='cover','fill')
        await choose('封面显示','contain')
        const cards=[...document.querySelectorAll('.fol-pic')]
        check(cards.length===6,'all six effects in settings')
        for(const [index,effect] of Object.keys(kinds).entries()){
          await click('.fol-pic',cards[index].textContent.trim())
          check(state().immersiveBgTuning.nomandEffect===effect,'effect choice '+effect)
          check(document.querySelectorAll('.fol-pic[aria-checked=true]').length===1,'single selection')
          const preview=get('.anc-stage-preview .anc-original-stage')?.shadowRoot || get('.anc-stage-preview')
          await waitUntil(()=>preview.querySelector('[data-nomand-effect="'+effect+'"] [data-framing=ready] canvas'),'live effect '+effect)
          if(effect==='ascii')await waitUntil(()=>preview.querySelector('[data-ascii-ready="1"]'),'preview glyphs')
          const sizing=[]
          inspectSurface(preview,sizing)
          check(!sizing.length,effect+' preview '+sizing.join(', '))
        }
        await click('.fol-pic','像素画')
      }
      const field=mode==='nomand'?'图片来源':'背景来源'
      await choose(field,'uploaded-global')
      await click('.fol-row .imm-pn-btn','选择图片')
      await waitUntil(()=>[...document.querySelectorAll('.fol-row .imm-pn-btn')].some(n=>n.textContent==='更换图片'),'art selection')
      check(state().immersiveBgTuning[mode+'Source']==='uploaded-global','custom art')
      await settle(320)
      await snap('upload-'+mode)
      await click('.fol-row .imm-pn-btn','清除')
      check(state().immersiveBgTuning[mode+'Source']==='cover-derived' && !custom,'remove art')
    }
    if(mode==='url'){
      const url='.imm-pn-embed input[inputmode=url]'
      await type(url,'broken://invalid')
      await click('.imm-pn-embed button','添加并使用')
      check(!state().immersiveBgTuning.immBgUrls.length && get(url)?.getAttribute('aria-invalid')==='true','invalid input')
      await type(url,base+'/stage/one')
      await click('.imm-pn-embed button','添加并使用')
      await type(url,base+'/stage/two')
      await click('.imm-pn-embed button','添加并使用')
      check(get('.imm-bg-url')?.src===base+'/stage/two','iframe')
      await click('.imm-pn-urlrow button','编辑')
      await type(url,base+'/stage/changed')
      await click('.imm-pn-embed button','保存修改')
      await click('.imm-pn-urlpick')
      check(get('.imm-bg-url')?.src===base+'/stage/changed','edit')
      check(get('.anc-stage-preview .imm-bg-url')?.src===base+'/stage/changed','preview iframe')
      await snap('web-edited')
      await click('.imm-pn-urlrow button','移除')
      check(get('.imm-bg-url')?.src===base+'/stage/two','delete selection')
    }
    if(mode==='wallpaper'){
      await choose('取图来源','custom')
      await click('.imm-pn-mini','选择图片或视频')
      check(state().immersiveBgTuning.wpCustomId.endsWith('.png'),'custom file picker')
      await choose('填充方式','contain')
      await waitUntil(()=>get('.anc-stage-preview .imm-wp-still')?.src===picture,'preview custom image')
      await snap('personal-empty')
      await choose('取图来源','we')
      await choose('壁纸来源','fixed')
      await click('.imm-wp-cell')
    } else check(!scans,'wallpaper scanned outside its page')
  }
  const selectedWeb='.anc-stage-preview .imm-wp-slot[data-cur="1"] .imm-wp-frame'
  await waitUntil(()=>ref.web===1 && get(selectedWeb)?.src===base+'/stage/web','web wallpaper in preview')
  const previewFrame=get(selectedWeb)
  const content=previewFrame.contentWindow
  await click('.imm-pn-back')
  await waitUntil(()=>ref.web===1 && get('.imm-wp-frame'),'web wallpaper')
  await settle(490)
  check(!!get('.imm > .anc-backdrop-dock .imm-wp-frame'),'wallpaper not returned to dock')
  check(get('.imm-wp-frame')===previewFrame,'web frame replaced on close')
  if('moveBefore' in document.body)check(previewFrame.contentWindow===content,'iframe lost its state after closing settings')
  await snap('display-web')
  patch({wpPickId:'third',wpSceneFps:25})
  await waitUntil(()=>!ref.web && ref.scene===1 && get('.imm-wp-frame')?.src.includes('fps=25'),'scene release')
  patch({wpSceneFps:45,wpFit:'fill'})
  await waitUntil(()=>get('.imm-wp-frame')?.src.includes('fps=45'),'scene update')
  check(effects.at(-1).fit==='fill' && ref.scene===1,'scene configuration')
  await settle(1660)
  await snap('display-scene')
  patch({wpMode:'desktop',wpShowInfo:true})
  await waitUntil(()=>!ref.scene && get('.imm-wp-info')?.textContent==='second','desktop selection')
  await snap('display-desktop')
  await click('.imm-gear')
  await click('.imm-pn-tab','背景')
  await waitUntil(()=>get('.imm-pn-hint')?.textContent.includes('second'),'active desktop project name')
  await click('.imm-pn-back')
  patch({wpLibrary:'custom',wpFit:'contain'})
  await waitUntil(()=>get('.imm-wp-still')?.src===picture,'static picture')
  check(getComputedStyle(get('.imm-wp-still')).objectFit==='contain','contain')
  await snap('display-picture')
  selectedFile='video'
  videoUrl=URL.createObjectURL(await fetch(base+'/motion').then(r=>r.blob()))
  patch({wpCustomId:'moving-picture',wpSyncPause:true,wpRate:1.25})
  const movie=()=>get('.imm-wp-video')
  await waitUntil(()=>movie()?.readyState>=2,'video decoder')
  const clip=movie()
  check(clip.paused&&clip.playbackRate===1.25&&clip.muted,'muted and waiting for playback')
  usePlayer.setState({playing:true})
  await waitUntil(()=>!clip.paused&&clip.currentTime>.08,'video follows playback')
  await click('.imm-gear')
  await waitUntil(()=>get('.anc-stage-preview .imm-wp-video')===clip,'same preview video')
  const at=clip.currentTime
  await settle(250)
  check(!clip.paused&&clip.currentTime>at,'video continued while settings open')
  await click('.imm-pn-back')
  const last=clip.currentTime
  usePlayer.setState({playing:false})
  await settle(260)
  check(movie()===clip && clip.paused && clip.currentTime>=last-.02,'video follows pause')
  await snap('display-video',{previous:at,current:clip.currentTime})
  patch({wpSyncPause:false,wpRate:.75})
  await waitUntil(()=>!clip.paused&&clip.playbackRate===.75,'independent video speed')
  patch({wpCustomId:'missing'})
  await waitUntil(()=>get('.imm-wp-hint')?.textContent.includes('不可用'),'missing wallpaper')
  await snap('display-missing')
  URL.revokeObjectURL(videoUrl)
  await setMode('url')
  check(!get('.imm-wp') && get('.imm-bg-url')?.src===base+'/stage/two','embedded URL did not return')
  await snap('display-url')
  state().deleteImmBgUrl(state().immersiveBgTuning.immBgUrlSel)
  await settle(320)
  check(!get('.imm-bg-url'),'iframe retained')
  await snap('display-fallback')
  for(const mode of ['common','monet','nomand','latent','sora']){
    await setMode(mode)
    check(!get('.imm-bg-url') && !get('.imm-wp'),'external underlay')
    await snap('display-'+mode)
    if(mode==='common'){
      patch({bgCommonCoverColor:true,bgCommonDisableGeo:true,bgCommonCoverOpacity:.9})
      await settle(550)
      await snap('common-cover')
    }
    if(mode==='monet'){
      patch({monetLayout:'full-overlay',monetBlurPx:0,monetOverlayOpacity:.25,monetWash:0})
      await settle(700)
      await snap('monet-full')
    }
    if(mode==='latent'){
      for(const displayMode of ['mesh','dithering','both']){
        patch({displayMode})
        await settle(500)
        await snap('latent-'+displayMode)
      }
    }
    if(mode==='sora'){
      patch({soraBlank:true})
      await settle(460)
      await snap('sora-empty')
    }
  }
  patch({wpLibrary:'we',wpMode:'fixed',wpPickId:'first'})
  await setMode('wallpaper')
  await click('.imm-gear')
  await click('.imm-pn-tab','背景')
  await click('.imm-pn-mini','重新扫描')
  await waitUntil(()=>get('.imm-wp-info')?.textContent==='new','rescan updates live wallpaper')
  await snap('library-refreshed')
  await click('.imm-pn-back')
  await setMode('nomand')
  await waitUntil(()=>find('[data-framing="ready"]'),'nomand returned')
  check(ref.web===0 && ref.scene===0,'wallpaper service leak')
  await snap('display-return',{ref,effects})
  URL.revokeObjectURL(picture)
}

// Exercise the registered styles in their real stage, including both native and extension layers.
// The five styles below intentionally own their entire scene. Never start an invisible web player there.
async function exerciseMatrix({state, usePlayer, root, Immersive, frame, settle, patch, config}) {
  const { STYLE_ORDER }=await import('../../src/renderer/src/components/immersive/registry')
  const { setScopeValues }=await import('../../src/renderer/src/components/immersive/folium/paramStore')
  setScopeValues('anc.folia:nebbia',{value:JSON.stringify({behind:'backdrop'})})
  const base='http://127.0.0.1:27890'
  const image=base+'/cover?coverId=art-1'
  window.fn.wallpaper={customMedia:async()=>({ok:true,url:image,kind:'image',name:'竖幅'})}
  patch({wpLibrary:'custom',wpCustomId:'poster',wpFit:'contain',nomandOriginalColors:true})
  state().addImmBgUrl(base+'/stage/one')
  const modes=['common','monet','nomand','latent','sora','url','wallpaper']
  const subset=config.get('keys')?.split(',') ?? STYLE_ORDER
  const get=q=>document.querySelector(q)
  for(const style of subset) {
    const fixed=['tune','metaphor','machi','still','bravais'].includes(style)
    const native=!['bravais','rings','aurora'].includes(style)
    usePlayer.setState({immersiveStyle:style,currentTime:13.6,playing:false,immersiveBgMode:'common'})
    if(style===subset[0])root.render(<div className="app"><Immersive /></div>)
    const inside=()=>get('.anc-original-stage[data-mode="'+style+'"]')?.shadowRoot
    const current=()=>inside()?.querySelector('[data-visualizer-style="'+style+'"]:not([inert])')
    await waitUntil(()=>get('.imm[data-style="'+style+'"]') && !get('.anc-stage-arriving') &&
      (!native || (current() && getComputedStyle(current()).opacity>.97 && !inside().querySelector('[data-visualizer-style][inert]'))),style+' mount')
    await settle(410)
    for(const mode of modes) {
      const issues=[]
      state().setImmersiveBgMode(mode)
      const external=mode==='url'||mode==='wallpaper'
      const ready=()=>{
        if(fixed)return !get('.imm-wp,.imm-bg-url,.imm-bg')
        if(mode==='url')return get('.imm-bg-url')?.src===base+'/stage/one'
        if(mode==='wallpaper')return get('.imm-wp-still')?.naturalWidth>0
        const layer=native?inside()?.querySelector('[data-visualizer-background="'+mode+'"]:not([inert])')
                          :get('.imm-bg[data-bg="'+mode+'"]')
        return layer && getComputedStyle(layer).opacity>.97 && (mode!=='nomand'||find('[data-framing="ready"]'))
      }
      await settle(530)
      if(!ready())await settle(1150)
      if(!ready())issues.push('no background')
      if(document.fullscreenElement||frame[0]!==innerWidth||frame[1]!==innerHeight)issues.push('window')
      if(get('.anc-stage-error,.anc-stage-arriving')||(native&&!current()))issues.push('foreground')
      if(style==='bravais' && (!parseInt(get('.imm-brava')?.dataset.loaded) ||
          getComputedStyle(get('.imm'),'::before').content!=='none'))issues.push('occluded or missing tiles')
      if(state().immersiveBgMode!==mode || (native&&!fixed&&external&&getComputedStyle(inside().host).backgroundColor!=='rgba(0, 0, 0, 0)'))issues.push('selection')
      if((fixed||!external)&&get('.imm-wp,.imm-bg-url'))issues.push('unused external background')
      if(!fixed&&mode==='nomand'&&!find('[data-nomand-fit="contain"]'))issues.push('framing')
      if(!fixed && (mode==='nomand'||mode==='latent'))inspectSurface(inside()??document,issues)
      if(!fixed&&!native&&mode!=='common' && get('.imm-52hz-fog,.imm-aurora > img'))issues.push('duplicate fog')
      const layers=Array.from(inside()?.querySelectorAll('[data-visualizer-background]')||[],el=>el.dataset.visualizerBackground)
      await window.fixture.frame(style+'-'+mode,{issues,layers,kind:fixed?'fixed':native?'original':'extension'})
    }
  }
}
