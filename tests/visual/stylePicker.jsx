import {overlayTop} from '../../src/renderer/src/hooks/overlayStack'

const $=s=>document.querySelector(s)
const rect=s=>$(s).getBoundingClientRect()
const check=(ok,label)=>{if(!ok)throw Error('Picker '+label)}
const {pointer}=window.fixture
const panel=()=>rect('.np-fx-pop')
async function waitFor(fn,label) {
  const deadline=performance.now()+9000
  while(!fn()){
    check(performance.now()<deadline,label)
    await new Promise(r=>setTimeout(r,36))
  }
}
const isOpen=()=>!!$('.np-fx-pop')
const bounded=()=>{
  const b=panel()
  return b.left>=7 && b.top>=7 && b.right<=innerWidth-7 && b.bottom<=innerHeight-7
}

export async function testPicker({usePlayer,settle,frame,keys}) {
  const state=usePlayer.getState
  const pages=['vinyl','aurora','prism','sleeve','mist','spectrum','fluid','echo']
  const original=state().config
  const queue=state().queue
  window.fn.patchConfig=async patch=>({ok:true,data:{...state().config,...patch}})
  const hit=async (x,y)=>{
    await pointer('mouseDown',x,y)
    await pointer('mouseUp',x,y)
    await settle(55)
  }
  const click=async s=>{
    const b=rect(s)
    await hit(b.x+b.width/2,b.y+b.height/2)
  }
  const drag=async(x,y)=>{
    const b=rect('.np-fx-handle')
    const x0=b.x+b.width/2,y0=b.y+b.height/2
    await pointer('mouseDown',x0,y0)
    await pointer('mouseMove',(x0+x)/2,(y0+y)/2)
    await pointer('mouseMove',x,y)
    await pointer('mouseUp',x,y)
    await settle(95)
    check(isOpen() && bounded() && !state().immersive,'drag boundary')
  }
  const shot=async name=>{
    const b=panel(), scroller=$('.np-fx-scroll')
    check(bounded() && scroller.scrollWidth<=scroller.clientWidth+1,'clipped '+name)
    await window.fixture.frame('menu-'+name,{issues:[],width:innerWidth,height:innerHeight,
      panel:[b.x,b.y,b.width,b.height],scroll:scroller.scrollHeight-scroller.clientHeight,
      cards:document.querySelectorAll('.np-fx-chip').length,art:document.querySelectorAll('.np-fx-chip [data-player-cover] img').length})
  }
  const key=k=>$('.np-fx-handle').dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}))
  const open=async()=>{
    await click('.np-fx-btn')
    await waitFor(isOpen,'open')
    await settle(190)
    check(overlayTop()==='fx-menu','overlay order')
    const b=panel()
    check(Math.abs(b.left+b.width/2-innerWidth/2)<1 && Math.abs(b.top+b.height/2-innerHeight/2)<1,'open centered')
  }
  await open()
  const cards=[...document.querySelectorAll('.np-fx-chip')]
  check(cards.length===keys.length+pages.length,'card total')
  const lyrics=$('.np-fx-group[data-group=imm]'), page=$('.np-fx-group[data-group=page]')
  check($('.np-fx-head .np-fx-label').textContent==='沉浸式歌词' &&
    page.querySelector('.np-fx-label').textContent==='播放页样式' && lyrics.nextElementSibling===page,'lyrics first')
  check(document.querySelectorAll('.np-fx-head .np-fx-step button').length===2,'lyric navigation')
  if(innerWidth>=672) {
    check(lyrics.querySelector('button').offsetWidth>page.querySelector('button').offsetWidth,'lyrics prominence')
    const last=lyrics.querySelector('button:last-child')
    const first=[...lyrics.querySelectorAll('button')].find(e=>e.offsetTop===last.offsetTop)
    check(Math.abs(first.getBoundingClientRect().left+last.getBoundingClientRect().right-innerWidth)<2,'center last row')
    check(page.querySelector('button').offsetTop===page.querySelector('button:last-child').offsetTop,'compact page row')
  }
  const handle=$('.np-fx-handle')
  check(document.activeElement===handle,'opening focus')
  const tab=(node,shiftKey)=>node.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey,bubbles:true,cancelable:true}))
  tab(handle,true)
  check(document.activeElement===cards.at(-1),'reverse focus')
  tab(cards.at(-1),false)
  check(document.activeElement===handle,'forward focus')
  $('.np-fx-scroll').scrollTop=0
  const pictures=()=>[...document.querySelectorAll('.np-fx-chip [data-player-cover] img')]
  await waitFor(()=>pictures().filter(img=>img.naturalWidth).length===pages.length,'cover')
  check([...document.querySelectorAll('.np-fx-chip .record-lines strong')].every(line=>
    line.textContent.trim()===$('.np-right .lrc-line.active .lrc-original').textContent.trim()),'active lyric')
  check(new Set([...document.querySelectorAll('.np-fx-chip .record-stage')].map(s=>s.dataset.stage)).size===pages.length,'shared scenes')
  for(const card of cards){
    const title=card.querySelector('.np-fx-chip-label')
    const art=card.querySelector('.np-fx-swatch').getBoundingClientRect()
    const range=document.createRange()
    range.selectNodeContents(title)
    const t=range.getBoundingClientRect()
    check(Math.abs(t.left+t.width/2-art.left-art.width/2)<=1 &&
      t.width<=art.width+1 && art.height>40 && t.top>=art.bottom-1,'label '+title.textContent)
  }
  check(panel().width <= 641 && rect('.np-fx-group[data-group=page] .np-fx-chip').width <= 153,'compact previews')
  await shot('styles')
  for(const card of cards){
    card.scrollIntoView({block:'nearest'})
    await settle(28)
    const kind=card.dataset.key
    const box=card.getBoundingClientRect()
    await pointer('hover',box.x+box.width/2,box.y+box.height/2)
    const stage=card.querySelector('.record-stage')
    if(stage) await waitFor(()=>stage.dataset.running==='1','inline preview '+kind)
    await settle(stage?420:70)
    const after=card.getBoundingClientRect()
    check(!$('.np-fx-zoom') && after.width===box.width && after.height===box.height && after.x===box.x && after.y===box.y,'hover resized '+kind)
    check(!state().playing && !state().immersive && state().config===original,'hover changed playback '+kind)
    if(stage) await shot('inline'+kind)
  }
  $('.np-fx-scroll').scrollTop=0
  await pointer('hover',9,15)
  await settle(100)
  check(!$('.np-fx-zoom') && !$('.np-fx-chip .record-stage[data-running="1"]'),'hover recovery')
  const at=panel()
  await window.fixture.resize(2448,1240)
  await waitFor(()=>Math.abs(innerWidth-2448)<2 && bounded(),'wide resize')
  await settle(180)
  const wide=panel()
  check(Math.abs(wide.left+wide.width/2-innerWidth/2)<1 && Math.abs(wide.top+wide.height/2-innerHeight/2)<1 &&
    wide.width===640 && wide.height<innerHeight-32,'wide centered')
  await shot('wide')
  await window.fixture.resize(...frame)
  await waitFor(()=>Math.abs(innerWidth-frame[0])<=1 && bounded(),'restore before dragging')
  await settle(110)
  await drag(innerWidth-2,innerHeight-2)
  check(panel().x>at.x+5 || panel().y>at.y+5,'position changed')
  await shot('dragged')
  await drag(1,1)
  check(panel().left<12 && panel().top<12,'top left')
  key('ArrowRight')
  check(panel().left>=18,'keyboard')
  key('Home')
  check(Math.abs(panel().x-at.x)<1 && Math.abs(panel().y-at.y)<1,'position reset')
  await drag(8,8)
  handle.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,detail:2}))
  check(Math.abs(panel().x-at.x)<1 && Math.abs(panel().y-at.y)<1,'double click reset')
  await drag(innerWidth-1,innerHeight-1)
  await window.fixture.resize(612,493)
  await waitFor(()=>Math.abs(innerWidth-612)<2 && bounded(),'resize')
  await settle(170)
  $('.np-fx-scroll').scrollTop=1e4
  await settle(70)
  check(rect('.np-fx-handle').top>=0,'handle scroll')
  const last=cards.at(-1).getBoundingClientRect()
  check(last.bottom<panel().bottom+1,'last style')
  await shot('small')
  await click('.np-fx-exit')
  check(!isOpen(),'close')
  await window.fixture.resize(...frame)
  await waitFor(()=>Math.abs(innerWidth-frame[0])<=1,'restore')
  await open()
  key('Home')
  await hit(innerWidth-6,innerHeight-8)
  check(!isOpen()&&!state().immersive,'outside')
  await open()
  key('Escape')
  await settle(60)
  check(!isOpen() && document.activeElement===$('.np-fx-btn'),'escape')
  for (const style of [...pages.slice(1),'vinyl']) {
    await open()
    const s='.np-fx-group[data-group="page"] [data-key="'+style+'"]'
    $(s).scrollIntoView({block:'nearest'})
    await settle(30)
    await click(s)
    check(!isOpen()&&!state().immersive&&state().config.nowPlayingStyle===style &&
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
  usePlayer.setState({index:1})
  await waitFor(()=>pictures().filter(img=>img.naturalWidth&&img.src.includes('art-1')).length===pages.length,'song change')
  usePlayer.setState({index:-1,queue:[]})
  await settle(145)
  check(!pictures().length && document.querySelectorAll('.np-fx-chip [data-player-cover]').length===pages.length,'missing cover')
  await shot('empty')
  $('.np-fx-exit').click()
  usePlayer.setState({index:0,queue,config:original})
  await settle(80)
  for (const [label, from, to] of [['上一档',0,keys.length-1],['下一档',keys.length-1,0]]) {
    usePlayer.setState({immersiveStyle:keys[from]})
    await settle(40)
    await open()
    await click('.np-fx-step [aria-label="'+label+'"]')
    check(!isOpen() && state().immersive==='window' && state().immersiveStyle===keys[to],label)
    state().setImmersive(false)
    await settle(65)
  }
}
