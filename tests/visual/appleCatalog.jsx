import React from 'react'
import { resetLibraryCache } from '../../src/renderer/src/api'
import { setSource } from '../../src/renderer/src/source'

export async function testAppleCatalog({root,Preview,usePlayer,settle,check,click,$,$$,openAccount,snap,actions}) {
  const state = usePlayer.getState
  const ok = data => ({ ok: true, data })
  const titles = ['雨过天晴','海风的方向','吹过长街的风','落日航线','一封信','白日梦','潮声','蓝色山谷','向北','清晨的光','度过今晚','漫游']
  const artists = ['南川','Blue Night','二月山','乔安','风铃计划','青空乐团','半夏','Serene','林雨','南风','小野','夏日列车']
  const songs = Array.from({length:50},(_,i)=>({
    id:String(i+10),platform:'apple',title:titles[i%12]+(i>11?' · '+(i+1):''),artist:artists[i%12],duration:30000,cover:'art-'+i
  }))
  const albums = songs.map(({platform,id,title,artist,cover})=>({platform,id,name:title,artist,cover}))
  const waitForArtwork = async () => {
    const viewport = $('.content-scroll').getBoundingClientRect()
    // 封面只在滚动区域内加载，小窗口的专辑区在首屏以下。
    const covers = $$('.am-lead img, .am-shelf img').filter(img => {
      const box = img.getBoundingClientRect()
      return box.top < viewport.bottom && box.bottom > viewport.top
    })
    check(covers.length >= 2, 'missing artwork')
    for (let i=0; i<60 && covers.some(img=>!img.naturalWidth); i++) await settle(70)
    check(covers.every(img=>img.naturalWidth), 'visible artwork not loaded: '+covers.filter(img=>!img.naturalWidth).map(img=>img.parentElement.className).join(','))
    await Promise.all(covers.map(img=>img.decode()))
  }
  const lists = section=>albums.slice(0,section==='personal'?3:20).map((a,i)=>({...a,
    id:(section==='personal'?'p.':'pl.')+(100+i),name:(section==='personal'?'收藏 · ':'精选 · ')+a.name}))
  let emit
  const playCalls = [], commands = [], listCalls = []
  Object.assign(window.fn.platforms,{
    onAppleState:callback=>{emit=callback;return()=>{emit=undefined}},
    appleLists:async (region, section, id)=>{
      listCalls.push({region,section,id})
      if(!id) return ok({playlists:lists(section)})
      return ok({...lists(section).find(list=>list.id===id),tracks:songs.slice(0,5)})
    },
    playApple:async (region,id,request,volume)=>{playCalls.push({region,id,request,volume});return ok(true)},
    appleBounds:()=>{},
    appleCommand:action=>commands.push(action),
    stopApplePlayback:async()=>{emit('closed');return ok(true)}
  })
  localStorage.setItem('anc.apple.playback','window')
  let scenario = 'partial'
  const calls = []
  const slow = Promise.withResolvers()
  window.fn.platforms.libHome = async (id,region,part) => {
    if (part==='albums') return slow.promise
    calls.push(id+'-'+region)
    if(scenario==='partial') return ok({songs:[],albums,playlists:[],trackError:'歌曲榜暂时不可用'})
    if(scenario==='offline') return {ok:false,msg:'榜单连接中断'}
    return ok({songs,albums:[],playlists:[]})
  }
  window.fn.platforms.libSearch = async (id,kw,region) => {
    calls.push(id+'-'+kw+'-'+region)
    if(scenario==='partial') return ok({tracks:[],albums,playlists:[],trackError:'歌曲请求失败'})
    return ok({tracks:songs.slice(0,25),albums,playlists:[],catalogNote:'含台湾公开目录结果，播放地区仍为中国大陆'})
  }
  window.fn.platforms.libStream = () => { throw Error('unexpected playback') }
  localStorage.setItem('anc.apple.region','cn')
  setSource('fnos')
  root.render(<Preview />)
  await settle(400)
  await click($('.preferences nav button'))
  await openAccount('Apple Music')
  const platforms = $$('.ac-row-name').map(x=>x.textContent)
  check(!platforms.includes('Audio Station') && !platforms.includes('Subsonic') &&
    platforms.join().includes('飞牛,Navidrome,Emby,Jellyfin,汽水音乐,Apple Music'),'wrong sources '+platforms)
  await snap('apple-accounts')
  const queue = state().queue
  await click($('.ac-switch'))
  check(state().source==='fnos' && state().queue===queue && $('.ac-switch-note')?.innerText.includes('歌曲榜暂时不可用'),'partial switch lost queue')
  scenario='ok'
  await click($('.ac-switch'))
  await settle(550)
  check(state().source==='apple' && state().route.name==='home','source switch failed')
  check(calls.join(',')==='apple-cn,apple-cn','wrong region or duplicate chart request '+calls.join(','))
  check($('.am-feature h2')?.textContent===songs[0].title &&
    $('.am-top .am-all')?.textContent.includes('50') && $('.am-market')?.textContent.includes('中国大陆'),'missing home tracks')
  check(!$('.hero-collage') && !$('.am-album') && $('[data-nav="playlists"]'),'waited for albums or missing playlist tab')
  check($$('.am-track').length===49 && $('.am-track b').textContent === songs[1].title,'chart ranks incomplete')
  const first = $('.am-open b')
  check(!first,'albums should still be pending')
  slow.resolve(ok({songs:[],albums,playlists:[]}))
  await settle(450)
  check($('.am-open b')?.textContent===albums[0].name, 'album shelf missing')
  await waitForArtwork()
  check(parseFloat(getComputedStyle($('.am-header h1')).fontSize)<=18,'oversize heading')
  check($('.am-personal b')?.textContent===lists('personal')[0].name &&
    $('.am-editorial b')?.textContent===lists('editorial')[0].name,'missing playlists')
  await snap('apple-home')
  for (const el of $$('.am-home,.am-header,.am-feature,.am-row,.am-actions,.am-lead,.am-albums,.am-ranks,.am-list-grid,.am-list-open,.am-lists')) {
    check(el.scrollWidth <= el.clientWidth+2 || el.classList.contains('am-feature'), 'overflow '+el.className+' '+el.scrollWidth+' vs '+el.clientWidth)
  }
  if ($('.am-shelf').getBoundingClientRect().top >= $('.content-scroll').getBoundingClientRect().bottom) {
    $('.am-shelf').scrollIntoView({block:'center',behavior:'instant'})
    await settle(120)
    await waitForArtwork()
    await snap('apple-shelf')
    $('.content-scroll').scrollTop = 0
  }
  await click($('.am-track'))
  const firstPlay = playCalls.at(-1)
  check(firstPlay?.id===songs[1].id && state().pendingPlay && !$('.apple-panel'),'failed to queue Apple track '+JSON.stringify(firstPlay))
  emit({request:firstPlay.request,state:'playing',position:22,duration:199})
  await settle(160)
  check($('.play-btn')?.title==='暂停' && state().currentTime===22 && state().duration===199 &&
    $('.am-row[data-current="true"] b')?.textContent===songs[1].title,'no playback sync')
  await click($('.play-btn'))
  check(commands.at(-1)==='pause','missing pause')
  emit({request:firstPlay.request,state:'paused',position:22,duration:199})
  await settle(120)
  check(!state().playing && !$('.am-row[data-current="true"]'),'paused track still marked playing')
  await click($('.am-art'))
  emit({request:firstPlay.request,state:'playing',position:12,duration:88})
  check(!state().playing,'obsolete playback report accepted')
  emit({request:playCalls.at(-1).request,state:'signin'})
  await settle(120)
  check($('.apple-track-error')?.innerText.includes('登录') && !state().pendingPlay && !$('.apple-panel'),'missing login prompt')
  const open = window.fn.platforms.openApple
  window.fn.platforms.openApple=async url=>{emit('open');return open(url)}
  await click($$('.apple-track-error button').find(b=>b.innerText==='登录并继续'))
  check($('.apple-panel[open]') && actions.at(-1).endsWith('/cn/login'),'missing embedded login')
  emit('loaded')
  emit('signed-in')
  await settle(120)
  check(playCalls.length===3 && playCalls.at(-1).id===songs[0].id && state().pendingPlay && !$('.apple-panel'),'selected track lost after login')
  emit('signed-in')
  check(playCalls.length===3,'duplicate sign-in restarted playback')
  emit({request:playCalls.at(-1).request,state:'restricted'})
  await settle(120)
  await click($('.apple-track-error button:last-child'))
  window.fn.platforms.openApple=open
  await click($('.am-personal .am-list-open'))
  check($('.detail-title')?.textContent===lists('personal')[0].name && $$('.tr-row').length===5 &&
    listCalls.filter(c=>c.id==='p.100').length===1,'playlist detail failed '+$('.empty')?.textContent)
  await click($('.detail-actions .btn-primary'))
  check(playCalls.at(-1).id===songs[0].id && state().queue.length===5,'playlist did not start')
  await click($('[data-nav="playlists"]'))
  check($$('.am-editorial .am-list').length===20 && $$('.am-personal .am-list').length===3,'incomplete playlist page')
  await click($('.am-editorial .am-list-play'))
  check(listCalls.at(-1)?.id==='pl.100' && playCalls.length===5,'editorial play failed')
  state().navigate({name:'home'})
  await settle(350)
  await click($('.am-library'))
  check(actions.at(-1)?.includes('music.apple.com/cn/library/songs'),'library entry not linked')
  await click($('[aria-label="下一组专辑"]'))
  check($('.am-open b').textContent!==albums[0].name, 'albums did not advance')
  await click($('[aria-label="上一组专辑"]'))
  check($('.am-open b').textContent===albums[0].name, 'albums did not go back')
  await click($('.am-top .am-all'))
  check($$('.tr-row').length===50 && $('.page-title')?.textContent==='热门歌曲榜','chart is empty')
  await snap('apple-charts')
  scenario='offline'
  await click($('.page-refresh'))
  check($('.empty')?.textContent.includes('榜单连接中断'),'missing retry state')
  scenario='ok'
  await click($('.empty button'))
  check($$('.tr-row').length===50,'retry failed')
  await click($('[data-nav="albums"]'))
  check($('.page-title')?.textContent==='热门专辑榜' && $('.card'),'no albums')
  scenario='partial'
  state().navigate({name:'search',q:'星光'})
  await settle(450)
  check($('.section-head[role="status"]')?.textContent.includes('歌曲请求失败'),'partial search hidden')
  scenario='ok'
  await click($('.section-head[role="status"] button'))
  await settle(260)
  check($$('.tr-row').length===25 && $('.page-desc')?.textContent.includes('台湾公开目录'),'search retry failed')
  check(calls.slice(-2).every(call=>call==='apple-星光-cn'),'search ignored region')
  await snap('apple-search')
  state().navigate({name:'home'})
  await settle(300)
  const select = $('.am-market select')
  select.value = 'tw'
  select.dispatchEvent(new Event('change',{bubbles:true}))
  await settle(400)
  check($('.am-market select')?.value==='tw' && calls.at(-1)==='apple-tw','stale chart after region switch')
  const count = calls.length
  await click($('[aria-label="更新榜单"]'))
  await settle(400)
  check(calls.length===count+1 && calls.at(-1)==='apple-tw','refresh failed or requested charts twice')
  await waitForArtwork()
  document.documentElement.dataset.theme='light'
  await snap('apple-light')
  resetLibraryCache()
  console.log('Apple catalog',calls.join(','))
}
