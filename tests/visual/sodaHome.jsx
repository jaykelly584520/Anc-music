import React from 'react'
import {toTrack} from '../../src/renderer/src/platformLibrary'
import {setSource} from '../../src/renderer/src/source'
import {resetLibraryCache} from '../../src/renderer/src/api'

// Exercise the same platform conversions on the station grid and in the detail view.
export async function testStations({root,Preview,usePlayer,settle,snap,check,click,$,$$}) {
  const sample=await fetch('http://127.0.0.1:27890/sample').then(r=>r.ok?r.json():[])
  const rows=sample.length ? sample : ['深夜 EMO','助眠模式','驾车','通勤必听'].map((name,i)=>({id:i+1,name}))
  const platform='qishui'
  const ok=data=>({ok:true,data})
  const playlists=rows.map(({name,id},i)=>({platform,id:'scene-'+id,name,cover:'art-'+i}))
  const songs=[{platform,id:'1357',title:'夜色',artist:'山间',duration:196000,cover:'art-1'}]
  window.fn.platforms.libHome=async()=>ok({songs,playlists,albums:[]})
  window.fn.platforms.libPlaylistMeta=async(_,id)=>ok(playlists.find(p=>p.id===id))
  window.fn.platforms.libPlaylistTracks=async()=>ok({tracks:songs})
  window.fn.platforms.sodaRadio=async()=>ok([])
  setSource(platform)
  document.documentElement.dataset.theme='dark'
  usePlayer.setState({source:platform,proxyPort:27890,route:{name:'playlists'}})
  root.render(<Preview/>)
  await settle(1100)
  const images=$$('.card .station-art img')
  check(images.length===rows.length,'station grid missing artwork')
  for (const img of images) {
    if(!img.naturalWidth) {
      img.scrollIntoView({block:'nearest'})
      await settle(200)
    }
    check(img.naturalWidth && img.width>0 && img.width<img.parentElement.clientWidth/2,'station icon sizing')
  }
  $('.content-scroll').scrollTop=0
  await snap('stations-grid')
  const artId=img=>new URL(img.src).searchParams.get('coverId')
  const icon=artId(images[1])
  await click(images[1])
  await settle(280)
  await snap('stations-detail')
  const hero=$('.detail-art .station-art img')
  check(hero?.naturalWidth && icon && artId(hero)===icon && hero.width<hero.parentElement.clientWidth/2,'station detail artwork')
  document.documentElement.dataset.theme='light'
  usePlayer.setState({route:{name:'home'}})
  await settle(600)
  $('.soda-stations')?.scrollIntoView()
  await settle(300)
  check($('.soda-frequency img')?.naturalWidth,'home station artwork')
  await snap('stations-home')
  playlists.splice(0,playlists.length,
    {platform,id:'scene-401',name:'缺图',cover:''},
    {platform,id:'scene-402',name:'图片加载失败',cover:'broken-art'},
    {platform,id:'404',name:'普通歌单',cover:'art-0'})
  resetLibraryCache()
  usePlayer.setState({route:{name:'playlists'}})
  await settle(950)
  const cards=$$('.card .art')
  check(cards[0].querySelector('img')?.src.startsWith('data:image/svg+xml'),'local station fallback')
  check(cards[1].querySelector('.station-art svg')?.getBoundingClientRect().width>0,'failed icon fallback')
  check(!cards[2].querySelector('.station-art') && cards[2].querySelector('img')?.naturalWidth,'regular playlist')
  await snap('stations-fallback')
}

// Test the actual library conversion and queue but never request a media stream.
export async function testSodaHome({root,Preview,usePlayer,settle,snap,check,click,$,$$}) {
  const state=usePlayer.getState
  const ok=data=>({ok:true,data})
  const platform='qishui'
  const sample=await fetch('http://127.0.0.1:27890/sample').then(r=>r.ok?r.json():[]).catch(()=>[])
  const titles=['橘色晚风','回到那个夏天','信笺','低空飞行','雪停以后','沿海公路','A Little Closer','雨夜街灯','远航','南方的云','借月光','Moonlight']
  const songs=Array.from({length:20},(_,i)=>({
    id:String(100+i),platform,title:titles[i%titles.length],artist:'歌手 '+(i+1),duration:196000,cover:'art-'+i,...sample[i]
  }))
  const names=['动感健身','Chill 放松','快乐时光','夜晚','治愈','小酒馆','驾车','通勤必听','深夜 EMO','DJ模式','助眠模式','抖音漫游','雨天','轻音乐','海边']
  const stations=names.map((name,i)=>({platform,id:'scene-'+(i+1),name,cover:'',radioGroup:['场景','心情','曲风'][i%3]}))
  const mine=['汽水最近播放','我喜欢的音乐','抖音收藏的音乐'].map((name,i)=>({
    platform,id:String(20+i),name,cover:'art-'+(16+i),isLiked:i===1,count:[0,78,84][i]
  }))
  const calls=[]
  let page=0
  const batch=mode=>{
    const n=calls.push(mode)
    const offset=++page*20
    return ok(songs.map((s,i)=>({...s,id:String(200+n*20+i),title:mode+' '+i,
      ...(mode==='DEFAULT' && sample[offset+i] && {...sample[offset+i],cover:'art-'+(offset+i)})})))
  }
  window.fn.platforms.libHome=async()=>ok({songs,playlists:[...mine,...stations],albums:[]})
  window.fn.platforms.sodaRadio=async mode=>batch(mode)
  window.fn.platforms.libStream=()=>new Promise(()=>{})
  setSource(platform)
  usePlayer.setState({source:platform,route:{name:'home'},playing:false,index:-1,queue:[],playOrder:[],lyrics:[]})
  root.render(<Preview/>)
  await settle(730)
  const layout=()=>{
    for (const node of $$('.soda-home,.soda-station-grid,.soda-song,.soda-my-lists,.soda-feeds')){
      check(node.scrollWidth<=node.clientWidth+2,'horizontal overflow '+node.className)
    }
    const cols=getComputedStyle($('.soda-songs')).gridTemplateColumns.split(' ').length
    const count=$$('.soda-song').length
    check(count>=cols*3 && count%cols===0 && $$('.soda-station').length===12,'responsive batches '+count+'/'+cols)
    const view=$('.content-scroll')
    const gap=view.getBoundingClientRect().bottom-$('.soda-stations').getBoundingClientRect().bottom
    check(gap<parseFloat(getComputedStyle(view).paddingBottom)+$('.soda-song').offsetHeight+7,'unused song row '+gap)
    if(innerWidth>=2200 && innerHeight>=1280) check(cols>=6 && count>20 && gap>=0,'large pane '+count+'/'+gap)
    console.log('Soda grid',innerWidth,innerHeight,cols,count,Math.round(gap))
    check($$('.hero-collage img').filter(img=>img.naturalWidth).length>=6,'missing cover wall')
    check($('.hero').clientWidth>=$('.soda-home').clientWidth-4,'banner must span content')
    check($('.hero-title').textContent==='为你推荐' && $('.hero .primary').textContent.trim()==='开始播放','original hero')
    check(!$('.hero .soda-feeds') && $('.soda-home .soda-feeds'),'feed controls below banner')
  }
  const loaded=async()=>{
    const visible=()=>$$('.soda-home img,.hero-collage img').filter(img=>{
      const b=img.getBoundingClientRect()
      return b.width>0 && b.top<innerHeight-70 && b.left<innerWidth && b.right>0
    })
    for(let i=0;i<80;i++){
      const list=visible()
      if(list.length>=6 && list.every(img=>img.naturalWidth)) {
        await Promise.all(list.map(img=>img.decode().catch(()=>{})))
        await settle(1050)
        return
      }
      await settle(110)
    }
    throw Error('visible album art failed '+visible().filter(img=>!img.naturalWidth).length)
  }
  await loaded()
  await snap('soda-library')
  layout()
  check($('.soda-list-open').textContent.includes('我喜欢的音乐'),'favorite first')
  const beforeExpand=$$('.soda-song').length
  await click($('.soda-stations [aria-expanded]'))
  check($$('.soda-song').length===beforeExpand,'station expansion moved recommendations')
  check($$('.soda-station').length===15,'complete catalog')
  await click($$('.soda-stations .soda-groups button')[2])
  check($$('.soda-station').length===5,'category')
  await settle(740)
  const startSize=parseInt($('.hero-sub').textContent)
  const startCalls=calls.length
  await click($('.soda-shuffle'))
  await state().ensureShufflePool()
  const expected=startSize<=41?140:startSize
  check(state().mode==='shuffle' && state().queue.length===expected && calls.length-startCalls===(expected-startSize)/20,'random radio growth '+startSize+'/'+state().queue.length+' '+calls.length)
  const first=state().queue[state().index]
  const slow=Promise.withResolvers()
  window.fn.platforms.sodaRadio=mode=>mode==='FAMILIAR'?slow.promise:Promise.resolve(batch(mode))
  await click($$('.soda-feeds button')[1])
  await click($$('.soda-feeds button')[2])
  slow.resolve(batch('FAMILIAR'))
  await settle(120)
  check($('.soda-song-play b').textContent==='EXPLORE 0' && $('.hero-title').textContent==='探索推荐','latest feed')
  await click($('.soda-refresh'))
  check(state().queue[state().index]===first && state().sodaQueue.station==='DEFAULT','refresh changed playback')
  const cover=$$('.collage-cell')[2]
  await click(cover)
  check(cover.title.includes(state().queue[state().index].title),'cover played wrong song')
  await click($('.soda-song-play'))
  check(state().sodaQueue.station==='EXPLORE','chosen mode not used')
  await click($('.soda-station-play'))
  check(state().sodaQueue.station==='scene-2' && calls.at(-1)==='scene-2','station lost')
  const waiting=Promise.withResolvers()
  window.fn.platforms.sodaRadio=()=>waiting.promise
  await click($('.soda-shuffle'))
  state().playQueue(state().queue.slice(0,3))
  waiting.resolve(batch('EXPLORE'))
  await settle(180)
  check(!state().sodaQueue && state().queue.length===3,'late radio polluted finite list')
  page=0
  window.fn.platforms.sodaRadio=async mode=>batch(mode)
  window.fn.platforms.libHome=async()=>ok({songs,playlists:stations,albums:[]})
  resetLibraryCache()
  usePlayer.setState(s=>({nasRev:s.nasRev+1,queue:[],index:-1,pendingPlay:false,playOrder:[]}))
  await settle(1380)
  layout()
  check(!$('.soda-mine'),'guest personal data')
  await loaded()
  await snap('soda-guest')
  const queue=songs.map(toTrack)
  const index=Math.min(2,$$('.soda-song').length-1)
  usePlayer.setState({queue,index,playOrder:queue.map((_,i)=>i),playing:true})
  await settle(330)
  const current=$$('.soda-song')[index]
  const bars=current.querySelector('.soda-song-play[aria-current=true] .soda-song-title .eq-bars')
  check(bars && $$('.soda-song .eq-bars').length===1 && bars.classList.contains('on'),'playing song indicator')
  const bounds=bars.getBoundingClientRect()
  check(bounds.width>12 && bounds.left>current.querySelector('b').getBoundingClientRect().right &&
    bounds.right<=current.querySelector('.soda-song-play').getBoundingClientRect().right+1,'playing indicator clipped')
  check(getComputedStyle(bars.firstChild).animationPlayState==='running','indicator animation')
  const {x,y,width,height}=current.getBoundingClientRect()
  await window.fixture.frame('soda-playing',{bar:[x,y,width,height],issues:[]})
  usePlayer.setState({playing:false})
  await settle(70)
  check(bars.isConnected && getComputedStyle(bars.firstChild).animationPlayState==='paused','paused indicator')
  usePlayer.setState({index:0,playing:true})
  await settle(70)
  check(!bars.isConnected && $('.soda-song').querySelector('.eq-bars.on'),'indicator followed playback')
  usePlayer.setState({index:-1,queue:[],playing:false,playOrder:[]})
  await settle(70)
  check(!$('.soda-song .eq-bars'),'indicator cleared')

  const view=$('.content-scroll')
  const large=$$('.soda-song').length, callsBefore=calls.length
  if(innerWidth>=2100 && innerHeight>=1250) {
    view.style.flex='none'
    view.style.height='730px'
    await settle(250)
    const short=$$('.soda-song').length
    check(short<large,'fewer rows in a short pane')
    view.style.width='700px'
    await settle(250)
    const small=$$('.soda-song').length
    check(small<short,'fewer columns after narrowing')
    await click($('.soda-home [aria-busy] [aria-expanded]'))
    check($$('.soda-song').length===parseInt($('.hero-sub').textContent),'expand recommendations')
    view.style.width=''
    view.style.height=''
    view.style.flex=''
    await settle(230)
    check($('.soda-home [aria-busy] [aria-expanded=true]'),'expansion lost on resize')
    await click($('.soda-home [aria-busy] [aria-expanded]'))
    await settle(350)
    check($$('.soda-song').length===large && calls.length===callsBefore,'restore without refetch')
  }
  window.fn.platforms.sodaRadio=async()=>ok([])
  await click($('.soda-refresh'))
  check(!!$('.soda-warning') && $('.soda-song-play').title.includes(songs[0].title),'empty refresh kept prior batch')
  if(large>20) {
    let repeated=0
    window.fn.platforms.sodaRadio=async()=>{ repeated++; return ok(songs) }
    await click($('.soda-refresh'))
    await settle(1050)
    check(repeated===3 && $$('.soda-song').length===songs.length,'duplicate pages must stop without repeating rows')
    const delayed=Promise.withResolvers()
    let old=0
    window.fn.platforms.sodaRadio=async mode=>{
      if(mode==='FAMILIAR' && ++old>1)return delayed.promise
      return batch(mode)
    }
    await click($$('.soda-feeds button')[1])
    await settle(420)
    check(old===2,'expected a pending supplement')
    await click($$('.soda-feeds button')[2])
    delayed.resolve(batch('FAMILIAR'))
    await settle(1200)
    check($$('.soda-song-play b').every(n=>n.textContent.startsWith('EXPLORE')),'stale song supplement')
  }
}
