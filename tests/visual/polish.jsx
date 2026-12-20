import React from 'react'
import PlayerBar from '../../src/renderer/src/components/PlayerBar'
import NowPlaying from '../../src/renderer/src/components/NowPlaying'
import Detail from '../../src/renderer/src/pages/Detail'

export async function testPolish({root,queue,usePlayer,settle}) {
  const $=selector=>document.querySelector(selector)
  const assert=(ok,reason)=>{if(!ok) throw Error(reason)}
  const song={...queue[0],title:'Dying In The Sun',artists:[{guid:'cranberries',name:'The Cranberries'}],
    album:{guid:'hatchet',name:'Bury the Hatchet'},audioSpec:{format:'FLAC',bitDepth:16,sampleRate:44100}}
  const list=[song,...queue.slice(1)]
  const words=['海风穿过山谷','月光在窗前停留','微光沿着指尖慢慢流动','Across the evening sky','From the quiet coastline to the gardens in the morning light','你听见了什么','花落满地，夏天刚刚醒来。']
  const lines=words.map((text,i)=>({text,time:i*5,endTime:i*5+4.5}))
  lines[3].words=[{text:'Across',start:15,end:15.7},{text:'the',start:15.7,end:16},
    {text:'eve',start:16,end:16.4},{text:'ning',start:16.4,end:17.4},{text:'sky',start:18.1,end:19.2}]
  const change=(key,v)=>{
    localStorage.setItem(key,v)
    window.dispatchEvent(new StorageEvent('storage',{key,newValue:v}))
  }
  const screen=async (name,info={})=>window.fixture.frame('polish-'+name,{issues:[],...info})
  const state=usePlayer.getState
  const set=usePlayer.setState
  const pointer=async sel=>{
    const link=$(sel)
    assert(link,'Missing '+sel)
    const box=link.getBoundingClientRect()
    const x=box.x+box.width/2,y=box.y+box.height/2
    assert(document.elementFromPoint(x,y)===link,'Hit area '+sel+' '+document.elementFromPoint(x,y)?.className)
    for(const type of ['mouseMove','mouseDown','mouseUp'])await window.fixture.pointer(type,x,y)
    await settle(120)
  }
  document.documentElement.dataset.theme='dark'
  document.documentElement.dataset.uiSize='small'
  set({queue:list,index:0,source:'fnos',authed:true,currentTime:12.03,playing:false,duration:35,lyrics:lines,
    immersive:false,showLyrics:true,route:{name:'home'},history:[]})
  change('anc.lyric.light','soft')
  root.render(<div className="app"><NowPlaying/></div>)
  await settle(720)
  const lit='.np-lyrics .lrc-unit[data-lit]'
  const litText=()=>[...document.querySelectorAll(lit)].map(el=>el.textContent).join('')
  const check=(time,expected)=>{
    const actual=litText()
    assert(actual===expected, 'Unexpected light at '+time+': '+actual+' wanted '+expected)
    const node=$(lit)
    if(node){
      const layer=getComputedStyle(node,'::after')
      assert(layer.content!=='none' && layer.textShadow!=='none' && +layer.opacity>0,'Light not painted')
    }
  }
  check(12.03,'指')
  await screen('han')
  const rect=$('.lrc-line.active').getBoundingClientRect()
  for(const mode of ['off','bright','soft']) {
    change('anc.lyric.light',mode)
    await settle(150)
    const b=$('.lrc-line.active').getBoundingClientRect()
    assert(Math.abs(b.top-rect.top)<1&&Math.abs(b.height-rect.height)<1,'Shifted on light change')
    if(mode==='off')assert(!$(lit) || getComputedStyle($(lit),'::after').content==='none','Disabled light visible')
    else check(12.03,'指')
    await screen(mode)
  }
  for(const [t,text] of [[16.84,'ning'],[17.48,'ning'],[17.94,''],[16.21,'eve'],[11.1,'沿']]){
    set({currentTime:t});await settle(550);check(t,text)
    if(t===16.84){
      assert($(lit).closest('.lrc-word')?.textContent==='evening','Timed syllables separated')
      await screen('english')
    }
  }
  change('anc.lyric.mode','line');await settle(160)
  assert(!$('.np-lyrics .lrc-unit'),'Whole-line mode lit individual glyphs')
  await screen('line')
  change('anc.lyric.mode','sweep');await settle(160)
  await pointer('.np-bigmeta .pb-album')
  assert(!state().showLyrics&&state().route.guid==='hatchet','Large view album')
  const history=[]
  for(const effect of [false,true])for(const [sel,kind,id] of [['.np-bar-link','artist','cranberries'],['.pb-album','album','hatchet']]){
    set({queue:list,route:{name:'home'},history:[],playing:true,currentTime:21.32,immersive:effect?'window':false,
      showQueue:!effect,immQueueOpen:effect, showLyrics:false})
    const component=<PlayerBar effect={effect}/>
    root.render(<div className="app"><div style={{flex:1}}/>{effect?<div className="imm">{component}</div>:component}</div>)
    await settle(310)
    await pointer(sel)
    const s=state()
    assert(s.route.name===kind&&s.route.guid===id&&!s.immersive&&!s.showQueue&&!s.immQueueOpen&&!s.showLyrics,'Bad navigation '+kind)
    assert(s.queue===list&&s.currentTime===21.32&&s.playing&&s.index===0,'Interrupted audio')
    s.back()
    assert(state().route.name==='home','Broken history')
    history.push((effect?'effect':'main')+'-'+kind)
  }
  set({queue:[{...song,artists:[...song.artists,{guid:'second',name:'合唱嘉宾'}]}],immersive:false})
  root.render(<div className="app"><div style={{flex:1}}/><PlayerBar/></div>)
  await settle(230)
  await pointer('.np-bar-link')
  assert($('.credit-picker:popover-open'),'No artist choice')
  await screen('duo',{history})
  await pointer('.credit-picker button:nth-child(2)')
  assert(state().route.guid==='second'&&!$('.credit-picker:popover-open'),'Second artist')
  const calls=[]
  window.fn.call=async ({path,query})=>{
    calls.push([path,query])
    const album=path.startsWith('/album/')
    const data=path.includes('/list')?{list:[song],total:1}:album?
      {...song.album,artists:song.artists}:{...song.artists[0]}
    return {ok:true,data}
  }
  for (const [kind,id,label] of [['artist','cranberries',song.artists[0].name],['album','hatchet',song.album.name]]){
    root.render(<div className="app"><Detail key={kind} kind={kind} guid={id}/></div>)
    await settle(280)
    assert($('.detail-title')?.textContent===label&&document.body.textContent.includes(song.title),'No details '+kind)
  }
  assert(calls.some(([path,q])=>path.includes('artist-detail')&&q.artistGUID==='cranberries') &&
    calls.some(([path,q])=>path.includes('album-detail')&&q.albumGUID==='hatchet'),'Unexpected track filters')
}
