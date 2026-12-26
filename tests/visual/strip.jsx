import React from 'react'
import PlayerBar from '../../src/renderer/src/components/PlayerBar'

// 用真实的播放条、滑块和系统字体。只读布局，不覆盖生产组件的样式。
export async function testStrip({root, queue, usePlayer, settle}) {
  const song = {...queue[0], coverId:'art-3', artists: [{guid:'artist',name:'Anc Studio'}]}
  const long = {...song, title:'直到海风吹过城市的另一端 · When the Last Light Disappears Beyond the Horizon',
    audioSpec:{format:'M4A',codec:'AAC',preview:true,bitRate:271000,sampleRate:44100}}
  const apple = {...long,sourcePlatform:'apple',guid:'pl:apple:track:123',artistName:'Anc Studio and the Chamber Orchestra',
    artists:undefined,album:{name:'Deluxe Anniversary Edition'}}
  const hour = {...song,title:'仲夏夜的交响乐 · Live in Vienna', artistName:'夜航与室内乐团的第一个夏天',artists:undefined,
    album:{name:'二十周年纪念版原声大碟'},audioSpec:{format:'flac',sampleRate:192000,bitDepth:24,bitRate:4419000,estimatedBitRate:true}}
  const datum = [
    ['japan',{...song,title:'夢見るドリー（原題：DOLLY SONG）', artists:[{name:'歌ってみた'}],
      album:{name:'ニコニコ動画 せれくちょん'},audioSpec:{format:'MP3',bitRate:320000}}],
    ['long',long], ['short',song], ['apple',apple], ['hour',hour], ['empty',null],
    ['light',song],['bright',long],['plain',{...song,album:undefined,audioSpec:undefined}],
    ['fallback',hour],['codec',{...long,audioSpec:{format:'audio/x-flac',codec:'Free Lossless Audio Codec'}}],
    ['cranberries',{...song,title:'Dying In The Sun',artists:[{guid:'cranberries',name:'The Cranberries'}],
      album:{guid:'hatchet',name:'Bury the Hatchet'},audioSpec:{format:'FLAC',bitDepth:16,sampleRate:44100}}],
    ['duo',{...song, title:'This Girl', artists:[{name:'Kungs'}, {name:"Cookin’ On 3 Burners"}],
      album:{name:'Layers'},audioSpec:{format:'FLAC',bitDepth:24,sampleRate:44100}}],
    ['solo',{...song, title:'雨虹',artists:[{name:'曹方'}],album:{name:'Wanderlust'},
      audioSpec:{format:'FLAC',bitDepth:16,sampleRate:44100}}]
  ]
  let first
  for (const effect of [false,true]) for(const [variant,track] of datum) {
    const light = variant==='light' || variant==='bright' || variant==='fallback'
    document.body.classList.toggle('perf-low',variant==='fallback')
    document.documentElement.dataset.theme = light?'light':'dark'
    document.documentElement.dataset.uiSize = variant==='hour'?'large':'small'
    usePlayer.setState({queue:track?[track]:[],index:track?0:-1,source:track?.sourcePlatform || 'fnos',
      playing:!!track && track!==long, volume:.45, mode:track===song?'shuffle':'order',muted:false,
      currentTime:variant==='japan'?3:!track?0:track===hour?4421:13.6, duration:variant==='japan'?178:!track?0:track===hour?8157:70})
    const player=<PlayerBar effect={effect}/>
    root.render(<div className="app"><div style={{flex:1}} />{effect?<div className="imm">{player}</div>:player}</div>)
    await settle(variant==='long'?380:145)
    const dock = document.querySelector('.player')
    const find = s=>dock.querySelector(s)
    const box = s => find(s)?.getBoundingClientRect()
    const b=dock.getBoundingClientRect(), issues=[]
    const title=find('.np-title-text'), format=find('.np-format'), key=box('.play-btn')
    const font = selector => parseFloat(getComputedStyle(find(selector)).fontSize)
    const text = [font('.np-title-text'),font('.np-meta'),format && font('.np-format')]
    const songSize = variant==='hour' ? 12.5 : 12
    if (text[0]!==songSize || text[1]!==songSize-1 || text[2]>8.5 || parseInt(getComputedStyle(title).fontWeight)>450)
      issues.push('typography '+text.join('/'))
    const center=Math.round(key.x+key.width/2)
    if(!first)first=center
    if(Math.abs(center-first)>1 || Math.abs(center-innerWidth/2)>2)issues.push('moving play key '+center)
    const prev=box('[title="上一首"]'), next=box('[title="下一首"]'), list=box('[data-queue-toggle]')
    const counter=box('.progress-row'), more=box('[title="更多操作"]')
    const gaps=[key.left-prev.right,next.left-key.right,list.left-next.right]
    const air=more ? [counter.left-list.right,more.left-counter.right] : []
    if (Math.min(...gaps)<(innerWidth>=700?10:5) || Math.max(...gaps)-Math.min(...gaps)>1)
      issues.push('transport gaps '+gaps)
    if (variant==='japan' && innerWidth>=700 && (Math.max(...air)>15 || Math.min(...air)<4))
      issues.push('unbalanced counter '+air)
    if ((variant==='japan' || variant==='hour') && innerWidth>530) {
      const toggle=find('.time-toggle')
      toggle.click()
      await settle(65)
      const rest=box('.progress-row')
      if (!toggle.textContent.startsWith('-') || rest.left<list.right || rest.right>more.left ||
          Math.abs(box('.play-btn').left-key.left)>.5 || Math.abs(box('[data-queue-toggle]').left-list.left)>.5)
        issues.push('unstable remaining time')
      toggle.click()
      await settle(65)
    }
    if(b.width!==Math.min(760,innerWidth-20) || b.height!==60 || key.width!==34 || key.height!==34 ||
        dock.scrollWidth>dock.clientWidth || dock.scrollHeight>dock.clientHeight+1) issues.push('bar overflow')
    if(!title.clientWidth || (track===long && (title.scrollWidth<=title.clientWidth || title.title!==track.title ||
      getComputedStyle(title).textOverflow!=='ellipsis' || title.clientHeight>16))) issues.push('title')
    if (track===long && innerWidth>=700 && (!format?.closest('.np-meta') ||
        title.clientWidth<find('.np-text').clientWidth-1)) issues.push('unused title space')
    if(variant==='fallback') {
      const style=getComputedStyle(dock)
      const red=parseFloat(style.backgroundColor.split('(')[1])
      const ink=parseFloat(getComputedStyle(title).color.split('(')[1])
      if (Math.abs(red-ink)<140) issues.push('contrast')
    }
    const press = box('.progress-row .slider'),volume=box('.vol-slider .slider')
    if (press.width<b.width-36 || press.height<11 || volume.width<37 || volume.bottom>press.y || volume.right>b.right-7) issues.push('slider area')
    if (format && (+parseFloat(getComputedStyle(format).fontSize)>9 || format.scrollWidth>format.clientWidth+1 ||
        /kbps|kHz|bit/.test(format.textContent))) issues.push('prominent quality')
    if (track?.audioSpec?.preview && format?.textContent!=='AAC 试听') issues.push('preview')
    const byline=find('.pb-byline'), artist=find('.np-bar-link,.np-artist'), album=find('.pb-album')
    if (track?.album?.name) {
      if (!album || album.textContent!==track.album.name || album.title!==track.album.name ||
          album.clientWidth<Math.min(20,album.scrollWidth) || !artist.clientWidth ||
          artist.getBoundingClientRect().right>=album.getBoundingClientRect().left ||
          byline.scrollWidth>byline.clientWidth+1 || getComputedStyle(album).textOverflow!=='ellipsis') issues.push('byline')
      if (['duo','solo','cranberries'].includes(variant) && innerWidth>=640) {
        if (album.scrollWidth>album.clientWidth+1) issues.push('short album cut')
        if (variant==='cranberries' && innerWidth>=700 &&
            (artist.scrollWidth>artist.clientWidth+1 || title.scrollWidth>title.clientWidth+1)) issues.push('short artist or title cut')
        if (getComputedStyle(format).color!=='rgb(227, 194, 137)') issues.push('codec tone')
      }
    } else if (album || find('.pb-separator')) issues.push('orphan album')
    const rects=[]
    for(const el of dock.querySelectorAll('button,.time:not(button),[role="slider"]')) {
      const r=el.getBoundingClientRect()
      if(!r.width)continue
      if(r.x<b.left-1 || r.right>b.right+1 || r.y<b.y-1 || r.bottom>b.bottom+1) issues.push('outside '+el.className)
      for(const [id,prev] of rects) if (Math.min(prev.right,r.right)>Math.max(prev.x,r.x)+1 &&
        Math.min(prev.bottom,r.bottom)>Math.max(prev.y,r.y)+1) issues.push('overlap '+id+' '+el.className)
      rects.push([el.className,r])
    }
    await window.fixture.frame((effect?'effect':'main')+'-'+variant,{issues,bar:[b.x,b.y,b.width,b.height],
      center,gaps,air,song:title.clientWidth,artist:artist.clientWidth,album:album?.clientWidth,format:format?.textContent,volume:volume.width,text})
  }
}
