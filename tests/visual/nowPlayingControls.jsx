import React from 'react'
import Immersive from '../../src/renderer/src/components/Immersive'
import NowPlaying from '../../src/renderer/src/components/NowPlaying'
import PlayerBar from '../../src/renderer/src/components/PlayerBar'
import QueuePanel from '../../src/renderer/src/components/QueuePanel'
import TrackContextMenu from '../../src/renderer/src/components/TrackContextMenu'
import { useClickOutside } from '../../src/renderer/src/hooks/useClickOutside'
import { queueControls } from '../../src/renderer/src/playModes'
import { RECORD_STYLES } from '../../src/shared/recordStyles'

// 通过 Electron 的原生输入派发指针事件。直接调用 .click() 无法发现被遮住的按钮。
export async function testNowPlayingControls({root,usePlayer,settle,tick}) {
  const $ = selector => document.querySelector(selector)
  const state = usePlayer.getState
  const {pointer} = window.fixture
  const issues = []
  const calls = []
  const check = (ok,message) => { if (!ok) issues.push(state().config.nowPlayingStyle+' '+message) }
  // IPC 返回只代表输入已发送。等目标收到事件，避免高帧率下先读到旧状态。
  const send = async (target,event,type,x,y) => {
    let done,timer
    const received = new Promise(resolve => {
      done=()=>resolve(true)
      target.addEventListener(event,done,{once:true})
      // 4K 离屏渲染与入口动画同时进行时，输入可能排在慢帧之后。
      timer=setTimeout(()=>resolve(false),10000)
    })
    try {
      await pointer(type,x,y)
      check(await received,'missing '+event+' on '+(target.title || target.className))
    } finally {
      clearTimeout(timer)
      target.removeEventListener(event,done)
    }
    await tick()
  }
  const hit = async selector => {
    const button=$(selector)
    const b=button.getBoundingClientRect()
    const x=b.x+b.width/2, y=b.y+b.height/2
    check(button.contains(document.elementFromPoint(x,y)),'covered '+selector)
    await pointer('hover',x,y)
    await pointer('mouseDown',x,y)
    await send(button,'click','mouseUp',x,y)
  }
  const drag = async (selector,read,max,height=24) => {
    const slider=$(selector)
    const b=slider.querySelector('.slider-track').getBoundingClientRect()
    const y=b.y+b.height/2
    const at=f=>b.left+b.width*f
    check(slider.getBoundingClientRect().height>=height,selector+' hit height '+slider.getBoundingClientRect().height)
    await send(slider,'pointerdown','mouseDown',at(.25),y-Math.min(8,height/2-2))
    check(Math.abs(read()/max-.25)<.035,'click around '+selector)
    await send(slider,'pointermove','mouseMove',at(.78),y+22)
    await send(slider,'pointerup','mouseUp',at(.78),y+22)
    check(Math.abs(read()/max-.78)<.035,'drag '+selector)
    await pointer('mouseDown',at(.4),y)
    await send(slider,'pointerup','mouseUp',at(.4),y)
    check(Math.abs(read()/max-.4)<.035,'click on '+selector)
  }
  usePlayer.setState(s=>({immersive:false,showLyrics:true,playing:true,index:1,
    currentTime:13.6,duration:70,mode:'order',volume:.5,muted:false,
    config:{...s.config,nowPlayingStyle:'spectrum'},
    toggle:()=>{calls.push('toggle');usePlayer.setState(s=>({playing:!s.playing}))},
    prev:()=>calls.push('prev'),next:()=>calls.push('next'),jumpTo:i=>calls.push('jump'+i)}))
  function PlayerScreen() {
    const showQueue=usePlayer(s=>s.showQueue)
    const immersive=usePlayer(s=>s.immersive)
    const showLyrics=usePlayer(s=>s.showLyrics)
    const ref=React.useRef(null)
    useClickOutside(ref,showQueue,()=>state().setQueueVisible(false),queueControls)
    return <div className="app">
      <div className="titlebar" />
      <div className="workspace"><div className="content">设置</div></div>
      {immersive ? <Immersive /> : !showLyrics && <PlayerBar />}
      {showQueue && <QueuePanel ref={ref} />}
      {showLyrics && <NowPlaying />}
      <TrackContextMenu />
      {showQueue && <div className="queue-backdrop" />}
    </div>
  }
  root.render(<PlayerScreen />)
  await settle(660)
  for(const key of ['spectrum',...RECORD_STYLES.map(s=>s.key).filter(k=>k!=='spectrum')]) {
    usePlayer.setState(s=>({config:{...s.config,nowPlayingStyle:key}}))
    await settle(95)
    const page=$('.nowplaying')
    check(getComputedStyle(page).opacity==='1','background bleed')
    check(document.querySelectorAll('.player').length===0,'duplicate player')
    check($('.np-controls').getBoundingClientRect().bottom<=innerHeight-12,'controls outside view')
    for(const button of $('.np-controls').querySelectorAll('button:not(:disabled),[role=slider]')) {
      const b=button.getBoundingClientRect()
      if(b.width) check(button.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),'page control covered '+button.className)
    }
    calls.length=0
    await hit('.np-ctrl-play')
    check(!state().playing && $('.np-ctrl-play').title==='播放','pause')
    await hit('.np-ctrl-play')
    await hit('.np-controls [title="上一首"]')
    await hit('.np-controls [title="下一首"]')
    check(calls.join(',')==='toggle,toggle,prev,next' && state().playing,'play controls '+calls)
    if(key!=='spectrum') continue
    const mode=state().mode
    await hit('.np-controls .np-ctrl-side')
    check(state().mode!==mode,'play mode')
    await hit('.np-vol-btn')
    check(state().muted,'mute')
    await hit('.np-vol-btn')
    check(!state().muted,'unmute')
    await hit('.np-close')
    await settle(200)
    const bar=$('.app > .player')
    check(!$('.nowplaying') && !!bar,'collapse restores player')
    await drag('.player .progress-row .slider',()=>state().currentTime,70,12)
    await drag('.player .vol-slider .slider',()=>state().volume,1)
    await hit('.player [data-queue-toggle]')
    await settle(260)
    await hit('.queue .q-row')
    check(calls.at(-1).startsWith('jump'),'queue item')
    await hit('.player .play-btn')
    check(state().showQueue && !state().playing,'pause with queue open')
    await hit('.player [data-queue-toggle]')
    check(!state().showQueue,'close queue')
    await hit('.player .play-btn')
    check(state().playing,'resume from home controls')
    await hit('.player [title="更多操作"]')
    await settle(190)
    await hit('.ctx-menu > .ctx-item:last-child')
    check(state().infoTrack===state().queue[state().index],'track info')
    state().closeInfo()
    await hit('.player .sleep-wrap button')
    check(!!$('.player .sleep-pop'),'sleep menu')
    await hit('.player .sleep-wrap button')
    await hit('.player .np-art')
    await settle(390)
    check(!!$('.nowplaying') && !bar.isConnected && !$('.app > .player'),'reopen hides player')
    await hit('.np-fx-btn')
    await settle(200)
    check(!!$('.imm-panel-scrim:modal') && !bar.isConnected,'editor should be on top')
    await hit('.imm-pn-back')
    await settle(380)
    check(!$('.app > .player') && !!$('.nowplaying'),'editor return shows duplicate player')
    await drag('.np-progress .slider',()=>state().currentTime,70)
    const before=state().currentTime
    $('.np-progress .slider').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))
    check(state().currentTime>before,'keyboard seek')
    await drag('.np-vol-slider .slider',()=>state().volume,1)
    const size=Number($('.type-adjust output').textContent)
    await hit('.lyric-tools [title="放大歌词"]')
    check(Number($('.type-adjust output').textContent)===size+1,'lyric size')
    await hit('.lyric-tools [title="缩小歌词"]')
    await drag('.np-offset-slider',()=>state().lyricOffset+3,6)
    await hit('.np-offset-val')
    check(state().lyricOffset===0,'reset lyric offset')
    await window.fixture.frame('transport-spectrum',{issues:[...issues],width:innerWidth,height:innerHeight,dpr:devicePixelRatio})
  }
  await window.fixture.frame('transport-checked',{issues,styles:RECORD_STYLES.length})
}
