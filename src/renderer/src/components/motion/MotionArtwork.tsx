import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { liveAudioPlaying, liveAudioTime, seekRevision, usePlayer } from '../../store'
import { readAudioBands, readStageSpectrum, stageBinHz } from '../../analyser'
import { coverUrl } from '../../utils'
import { useStagePalette } from '../LyricStage'
import { createFeedback, type Feedback } from './feedback'
import { paintArtwork } from './paint'
import { Spectrum, type MotionKind } from './signals'
import './motionArtwork.css'

interface Props {
  kind:MotionKind
  cover:string|null
  preview:boolean
  demonstrate:boolean
  children:ReactNode
}
const silent={bass:0,power:0,vocal:0,treble:0}

export function MotionArtwork({kind,cover,preview,demonstrate,children}:Props) {
  const port=usePlayer(s=>s.proxyPort)
  const track=usePlayer(s=>s.queue[s.index]?.guid)
  const url=coverUrl(port,cover,400)
  const palette=useStagePalette(url)
  const ref=useRef<HTMLDivElement>(null)
  const pen=useRef<HTMLCanvasElement>(null)
  const surface=useRef<HTMLCanvasElement>(null)
  const mini=preview && !demonstrate
  const shader=kind==='fluid'||kind==='echo'
  const vars={'--motion-ink':palette.c1,'--motion-silk':palette.c2,'--motion-shade':palette.c3} as CSSProperties

  useLayoutEffect(()=>{
    const host=ref.current!,canvas=pen.current!,gpu=surface.current
    const ctx=canvas.getContext('2d',{alpha:true})
    if(!ctx)return
    const response=new Spectrum()
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
    const conserve=()=>document.body.classList.contains('perf-low')||reduce.matches
    let visible=true,frame=0,last=0,clock=-1,serial=seekRevision(),demo=0
    let fx:Feedback|null=null,failed=false,disposed=false
    const disable=()=>{
      fx?.dispose()
      fx=null
      if(gpu)gpu.hidden=true
      canvas.hidden=false
      host.dataset.engine='canvas'
    }
    const setSurface=()=>{
      if(!gpu||!shader||mini||!track||conserve()||failed){
        disable()
        return
      }
      if(!fx)fx=createFeedback(gpu,kind,palette)
      if(!fx) { failed=true;disable();return }
      gpu.hidden=false
      canvas.hidden=true
      host.dataset.engine='webgl'
    }
    const size=()=>{
      const n=Math.max(1,Math.round(Math.min(mini?195:preview?492:kind==='fluid'?704:960,
        host.clientWidth*1.46*Math.min(1.8,window.devicePixelRatio||1))))
      if(n===canvas.width && n===canvas.height && (!gpu||gpu.width===n))return
      canvas.width=canvas.height=n
      if(gpu)gpu.width=gpu.height=n
    }
    const animating=()=>!mini&&!!track&&visible&&!document.hidden&&!conserve()&&(usePlayer.getState().playing||demonstrate)
    function draw(now:number,force:boolean){
      if(disposed||!visible||document.hidden)return
      const state=usePlayer.getState()
      const real=state.playing && liveAudioPlaying()
      const dt=last?Math.max(.001,Math.min(.09,(now-last)/1000)):1/30
      const playhead=real?liveAudioTime():state.currentTime
      const current=Number.isFinite(playhead)?Math.max(0,playhead):0
      const jumped=serial!==seekRevision()||clock<0||current<clock-.06||current>clock+.75
      if(jumped){
        response.reset()
        demo=0
        serial=seekRevision()
      }
      if(!force&&!demonstrate&&!jumped&&current===clock)return
      last=now
      clock=current
      const illustrate=mini || (demonstrate&&!real)
      if(illustrate){
        if(!mini&&!force)demo+=dt
        response.preview(1.125+demo)
      } else if(real&&(!preview||readStageSpectrum())){
        // readAudioBands refreshes a cached FFT, shared by the EQ and the other visualizers.
        const energy=readAudioBands()
        response.read(readStageSpectrum(),stageBinHz(),energy,dt)
      } else if(jumped)response.read(null,0,silent,dt)
      const time=mini?1.125:current+demo
      if(fx){
        try {fx.draw(time,dt,response,jumped||force)}
        catch {failed=true;disable()}
      }
      if(!fx)paintArtwork(ctx!,kind,palette,time,response,mini)
      const pulse=conserve()?0:response.transient*.014+response.bass*.008
      host.style.setProperty('--motion-pulse',(1+pulse).toFixed(4))
      host.style.setProperty('--motion-spin',(time*10%360).toFixed(2)+'deg')
    }
    function tick(now:number){
      if(!animating())return
      frame=requestAnimationFrame(tick)
      if(now-last>=1000/(preview?24:kind==='fluid'?30:48)-1)draw(now,false)
    }
    function sync(){
      cancelAnimationFrame(frame)
      if(disposed||!visible||document.hidden)return
      size()
      setSurface()
      draw(performance.now(),true)
      if(animating())frame=requestAnimationFrame(tick)
    }
    function lost(event:Event){
      event.preventDefault()
      failed=true
      disable()
      sync()
    }
    function restored(){failed=false;sync()}
    function observePlayback(){
      cancelAnimationFrame(frame)
      if(animating())frame=requestAnimationFrame(tick)
    }
    const off=mini?null:usePlayer.subscribe((s,prev)=>{
      if(s.queue[s.index]?.guid!==track)return
      if(s.playing!==prev.playing)observePlayback()
      if(s.currentTime!==prev.currentTime && (!animating()||serial!==seekRevision()))draw(performance.now(),false)
    })
    const resize=new ResizeObserver(sync)
    const inView=new IntersectionObserver(entries=>{
      const next=entries[0].isIntersecting
      if(visible!==next){visible=next;sync()}
    })
    const perf=new MutationObserver(sync)
    resize.observe(host)
    inView.observe(host)
    if(!mini)perf.observe(document.body,{attributes:true,attributeFilter:['class']})
    document.addEventListener('visibilitychange',sync)
    reduce.addEventListener('change',sync)
    gpu?.addEventListener('webglcontextlost',lost)
    gpu?.addEventListener('webglcontextrestored',restored)
    sync()
    return ()=>{
      disposed=true
      cancelAnimationFrame(frame)
      resize.disconnect()
      inView.disconnect()
      perf.disconnect()
      off?.()
      document.removeEventListener('visibilitychange',sync)
      reduce.removeEventListener('change',sync)
      gpu?.removeEventListener('webglcontextlost',lost)
      gpu?.removeEventListener('webglcontextrestored',restored)
      fx?.dispose()
      // Release a detached WebGL canvas immediately during rapid style changes.
      if(gpu && fx)queueMicrotask(()=>{
        if(!gpu.isConnected)gpu.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext()
      })
    }
  },[kind,track,preview,demonstrate,mini,shader,palette])

  return <div ref={ref} className="motion-art" style={vars} data-missing={!url||undefined}>
    <i className="motion-haze" />
    <canvas ref={pen} aria-hidden="true" />
    {shader&&!mini&&<canvas key={kind} ref={surface} hidden aria-hidden="true" />}
    <div className="motion-disc">
      {children}
    </div>
  </div>
}
