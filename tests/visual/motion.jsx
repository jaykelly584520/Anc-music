import React from 'react'
import { Spectrum, BANDS } from '../../src/renderer/src/components/motion/signals'
import { ensureAnalyser, readAudioBands, readStageSpectrum, stageBinHz } from '../../src/renderer/src/analyser'
import NowPlaying from '../../src/renderer/src/components/NowPlaying'

const check = (ok, issue) => { if(!ok) throw new Error(issue) }
const $ = selector => document.querySelector(selector)
const moves = () => $('.np-lyrics').getAnimations({subtree:true}).filter(a=>
  a.effect.getKeyframes().some(frame=>frame.translate))
const pref = (name,value) => {
  localStorage.setItem('anc.lyric.'+name,value)
  window.dispatchEvent(new Event('storage'))
}

// Exercise the same AnalyserNode as the player. Disconnect its output and
// route it through a zero-gain sink before starting any test oscillator.
async function spectrumTest(settle) {
  const a=ensureAnalyser()
  check(a,'audio context')
  const ctx=a.context
  a.disconnect()
  const silent=ctx.createGain()
  silent.gain.value=0
  a.connect(silent).connect(ctx.destination)
  await ctx.resume()
  a.smoothingTimeConstant=0
  const indices=[]
  for(const hz of [180,880,4200]) {
    const tone=ctx.createOscillator(), level=ctx.createGain()
    level.gain.value=.05
    tone.frequency.value=hz
    tone.connect(level).connect(a)
    tone.start()
    await settle(290)
    const energy=readAudioBands(), raw=readStageSpectrum()
    const model=new Spectrum()
    model.read(raw,stageBinHz(),energy,.085)
    const index=model.bars.indexOf(Math.max(...model.bars))
    indices.push(index)
    tone.stop()
    tone.disconnect()
    level.disconnect()
    check(raw?.length===1024 && Math.max(...raw)>150,'FFT is silent')
    check(Math.abs(index+.5-Math.log(hz/32)/Math.log(500)*BANDS)<2.5,'FFT bin '+hz+' / '+index)
  }
  await settle(200)
  readAudioBands()
  check(Math.max(...readStageSpectrum())===0,'silent FFT')
  return indices
}

export async function motionChecks({root,usePlayer,settle,lines,queue}) {
  const bins=await spectrumTest(settle)
  const lyric=lines.map(l=>({...l}))
  lyric[5]={time:16,endTime:17.4,text:'光落下',words:[
    {text:'光',start:16,end:16.84},{text:'落',start:16.96,end:17.14},{text:'下',start:17.14,end:17.4}]}
  lyric.splice(6,4)
  pref('mode','sweep')
  pref('follow','spring')
  pref('light','soft')
  pref('interlude','yes')
  const style=name=>usePlayer.setState(s=>({config:{...s.config,nowPlayingStyle:name}}))
  style('spectrum')
  usePlayer.setState({immersive:false,showLyrics:true,mode:'repeat-all',queue,index:0,
    currentTime:11.92,duration:70,playing:true,lyrics:lyric})
  root.render(<div className="app"><NowPlaying/></div>)
  await settle(440)
  const advance=async(t,ms=100)=>{usePlayer.setState({currentTime:t});await settle(ms)}
  const jump=async t=>{usePlayer.getState().seek(t);await settle(130)}
  const active = () => $('.np-lyrics .lrc-line.active .lrc-original')?.textContent
  check(active()===lyric[3].text,'initial line')
  await advance(12.06)
  check(active()===lyric[4].text && moves().length>1,'continuous spring')
  check(moves()[0].effect.getKeyframes().length===27,'spring easing')
  usePlayer.setState({playing:false})
  await settle(100)
  check(!moves().length,'pause cancels movement')
  await jump(15.93)
  usePlayer.setState({playing:true})
  await settle(100)
  await jump(16.05)
  check(active()===lyric[5].text && !moves().length,'adjacent seek snaps')
  await advance(16.38)
  const sung=$('.lrc-line.active [data-phase=sing]')
  check(sung?.textContent==='光' && Number(sung.style.getPropertyValue('--sung'))>.85,'timed long word')
  await window.fixture.frame('motion-word',{issues:[],bins})
  await advance(16.92)
  check(!$('.lrc-line.active [data-phase=sing]'),'silent gap')
  await jump(19)
  const cue=$('.lyric-cue')
  check(!cue.hidden && cue.querySelectorAll('i').length===3 && cue.textContent.includes('间奏'),'rest')
  const before=cue.style.getPropertyValue('--rest-progress')
  await advance(19.25)
  check(Number(cue.style.getPropertyValue('--rest-progress'))>Number(before),'rest progress')
  await window.fixture.frame('motion-rest',{issues:[]})
  pref('interlude','no')
  await settle(100)
  check(cue.hidden,'rest preference')
  pref('interlude','yes')
  await jump(24.5)
  check(cue.hidden && active()===lyric[6].text && !moves().length,'leaving interlude must snap to the new line')
  for(const [move,frames] of [['glide',2],['fixed',0],['spring',27]]) {
    $('.lyric-motion-choice').click()
    await settle(100)
    check($('.np-lyrics-wrap').dataset.follow===move,'follow setting '+move)
    await jump(11.95)
    await advance(12.06)
    check((moves()[0]?.effect.getKeyframes().length||0)===frames,'motion '+move)
  }
  $('.lyric-tools button').click()
  await settle(120)
  check(!$('.np-lyrics .lrc-unit') && active()===lyric[4].text,'sentence mode')
  $('.lyric-tools button').click()
  await settle(120)
  check($('.np-lyrics .lrc-unit'),'restore timed mode')
  for(const kind of ['fluid','echo']) {
    style(kind)
    await settle(360)
    const art=$('.np-visual .motion-art')
    check(art.dataset.engine==='webgl','GPU '+kind)
    const gpu=art.querySelector('canvas:not([hidden])').getContext('webgl2')
    await advance(13.3)
    check(gpu && gpu.getError()===gpu.NO_ERROR,'GL error '+kind)
    document.body.classList.add('perf-low')
    await settle(170)
    check(art.dataset.engine==='canvas' && art.querySelector('canvas:not([hidden])').getContext('2d'),'fallback '+kind)
    document.body.classList.remove('perf-low')
    await settle(300)
    check(art.dataset.engine==='webgl','restore '+kind)
  }
  usePlayer.setState({playing:false})
  await settle(120)
  await jump(3.4)
  check(!moves().length && active()===lyric[1].text,'paused seek')
  await window.fixture.frame('motion-done',{issues:[],checks:'wave,seek,rest,word,fallback',bins})
}
