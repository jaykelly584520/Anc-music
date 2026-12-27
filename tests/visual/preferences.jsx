import React from 'react'
import {version as appVersion} from '../../package.json'
import {usePlayer} from '../../src/renderer/src/store'
import Favorites from '../../src/renderer/src/pages/Favorites'
import ApplePlayerPanel from '../../src/renderer/src/components/ApplePlayerPanel'
import AppleHeartDialog from '../../src/renderer/src/components/AppleHeartDialog'
import NowPlaying from '../../src/renderer/src/components/NowPlaying'
import Settings from '../../src/renderer/src/pages/Settings'
import Sidebar from '../../src/renderer/src/components/Sidebar'
import PlayerBar from '../../src/renderer/src/components/PlayerBar'
import TitleBar from '../../src/renderer/src/components/TitleBar'
import Detail from '../../src/renderer/src/pages/Detail'
import Playlists from '../../src/renderer/src/pages/Playlists'
import Home from '../../src/renderer/src/pages/Home'
import Songs from '../../src/renderer/src/pages/Songs'
import Albums from '../../src/renderer/src/pages/Albums'
import Search from '../../src/renderer/src/pages/Search'
import TrackContextMenu from '../../src/renderer/src/components/TrackContextMenu'
import {useOnlineUpdates} from '../../src/renderer/src/updates'
import {api} from '../../src/renderer/src/api'

function Preview({radio}) {
  useOnlineUpdates()
  const route = usePlayer(s=>s.route.name)
  const guid = usePlayer(s=>s.route.guid)
  const showLikes = usePlayer(s=>s.route.name==='favorites')
  const lyrics = usePlayer(s=>s.showLyrics)
  return <div className="app">
    <TitleBar />
    <div className="workspace">
      <Sidebar />
      <div className="content"><div className="content-scroll">
        {radio || route==='playlists' ? <Playlists /> :
          route==='playlist' ? <Detail kind="playlist" guid={guid}/> : showLikes ? <Favorites /> : route === 'home' ? <Home /> :
          route === 'songs' ? <Songs title="歌曲" /> : route === 'search' ? <Search /> :
          route === 'albums' ? <Albums /> : <Settings />}
      </div></div>
    </div>
    <PlayerBar />
    {lyrics && <NowPlaying />}
    <TrackContextMenu />
    <AppleHeartDialog />
    <ApplePlayerPanel />
  </div>
}

export async function testPreferences({root, settle, frame}) {
  const success = data => async () => ({ok:true,data})
  const off = () => () => {}
  const user = {username:'山间月色'}
  const initial = {current:appVersion,auto:false,status:'idle'}
  let notify
  Object.assign(window.fn,{
    platforms:{...window.fn.platforms,
      list: success(['qishui','apple','kugou','netease','qq','spotify','jellyfin','emby','navidrome'].map(id => ({id,linked:false}))),
      serverGet:success({}),onChanged:off},
    app:{gpuInfo:async()=>({accelerated:true,fails:0})},
    coverCache:{stats:success({count:2043,bytes:350586975})},
    lyrics:{...window.fn.lyrics,cacheStats:success({count:112,hitCount:99,bytes:700133})},
    local:{list:success({tracks:[{}],folders:['E:/音乐/收藏']}),onLocalChanged:off},
    update:{ state: async()=>initial, onChanged:cb=>{notify=cb;return ()=>{}},
      action:async action=>notify(action === 'apply' ?
        {...initial,status:'latest',revision:2,style:{lyricFocus:.53,accent:'#4466ee'},canRestore:true} :
        action==='restore' ? initial : {...initial,status:'available',visualOnly:true,notes:'测试'}),
      auto:async enabled=>notify({...initial,auto:enabled}) },
    patchConfig:async patch=>({ok:true,data:{...usePlayer.getState().config,...patch}})
  })
  usePlayer.setState({immersive:false,authed:true,user,source:'fnos',route:{name:'settings'},
    ready:true,baseUrl:'http://room.local:5666',config:{...usePlayer.getState().config,minimizeToTray:true}})
  const $ = selector => document.querySelector(selector)
  const $$ = selector => [...document.querySelectorAll(selector)]
  const click = async el => { if(!el)throw Error('missing button'); el.click(); await settle(130) }
  const press = name => click($$('.pref-pages .section button').find(b=>b.textContent.trim()===name && b.offsetWidth))
  const snap = async name => {
    await settle(170)
    const issues = []
    for (const x of $$('.preferences, .pref-pages, .preferences nav, .setting-row, .workspace, .sidebar, .sidebar nav,.pref-head, .content-scroll,.ac-pane, .ac-body, .ac-profile, .ac-profile-main, .pref-about, .pref-about-row, .pref-about-licenses')) {
      if(x.offsetWidth && x.scrollWidth > x.clientWidth+3) issues.push(x.className + ' overflow ' + (x.scrollWidth-x.clientWidth))
    }
    const settings = $('.sidebar-foot .nav-item').getBoundingClientRect()
    const sidebar = $('.sidebar').getBoundingClientRect()
    if (settings.bottom > sidebar.bottom || settings.left < sidebar.left || settings.right > sidebar.right) issues.push('settings not accessible')
    if ($('.sidebar.collapsed')) {
      const box = $('.brand-mark').getBoundingClientRect()
      if(Math.abs(box.left + box.width/2 - sidebar.left - sidebar.width/2) > 1) issues.push('brand not centered')
    }
    if($('.preferences')?.innerText.match(/关于接口|本地更新包|共享目录|签名常量|cookie/i)) issues.push('technical labels')
    if ($('.brand')?.innerText.trim() || !$('.brand-period') || $('.brand-sign')?.alt !== 'Anc') issues.push('brand')
    await window.fixture.frame(name,{frame,issues})
  }
  const tabs=['account','play','lyrics','appearance','storage','system']
  const openAccount = name => click($$('.ac-row').find(x=>x.querySelector('.ac-row-name')?.textContent===name))
  const check=(ok,message)=>{if(!ok)throw Error(message)}
  const actions=[]
  window.fn.app.openLicenses=async (...args)=>{check(!args.length,'fixed license directory');actions.push('licenses');return {ok:true}}
  window.fn.platforms.openApple=async url=>{actions.push('app '+url);return {ok:true}}
  window.fn.app.openExternal=async url=>{actions.push('browser '+url);return {ok:true}}
  if(new URLSearchParams(location.search).get('samples')==='stations') {
    const {testStations}=await import('./sodaHome.jsx')
    return testStations({root,Preview,usePlayer,settle,snap,check,click,$,$$})
  }
  if(new URLSearchParams(location.search).get('samples')==='soda') {
    const {testSodaHome}=await import('./sodaHome.jsx')
    return testSodaHome({root,Preview,usePlayer,settle,snap,check,click,$,$$})
  }
  if(new URLSearchParams(location.search).get('samples')==='applecatalog') {
    const {testAppleCatalog}=await import('./appleCatalog.jsx')
    return testAppleCatalog({root,Preview,usePlayer,settle,check,click,$,$$,openAccount,snap,actions})
  }
  if(new URLSearchParams(location.search).get('samples')==='applepanel') {
    const {testApplePanel}=await import('./applePlayer.jsx')
    return testApplePanel({root,Preview,settle,check,click,$,$$,openAccount,snap})
  }
  if(new URLSearchParams(location.search).get('samples')==='favorites') {
    const {testFavorites}=await import('./favoriteActions.jsx')
    return testFavorites({root,Preview,usePlayer,settle,snap,check,click,$,$$,actions})
  }
  for(const theme of ['dark','light']) {
    document.documentElement.dataset.theme=theme
    document.documentElement.dataset.uiSize=theme==='dark'?'small':'large'
    root.render(<Preview />)
    await settle(350)
    if ($$('.preferences nav button').length!==6) throw Error('Settings categories')
    usePlayer.setState({user})
    await click($$('.preferences nav button')[0])
    check($$('.ac-category').map(x=>x.textContent).join() === '个人曲库,在线音乐', 'source categories')
    check($$('.ac-row-name').map(x=>x.textContent).join() === '飞牛,Navidrome,Emby,Jellyfin,汽水音乐,Apple Music,网易云,酷狗,QQ音乐,Spotify', 'source order')
    await click($('.ac-row'))
    await snap('account-'+theme)
    usePlayer.setState({user:{username:'StudioDesignTeamInTheCity'.repeat(4)}})
    await snap('identity-'+theme)
    usePlayer.setState({user})
    const option = $$('.ac-row').find(x=>x.textContent.includes('汽水'))
    option?.scrollIntoView({block:'nearest'})
    await click(option)
    check(!$('.preferences').innerText.includes('实验'),'soda badge')
    await snap('soda-'+theme)
    await openAccount('Apple Music')
    await click($('.apple-options button'))
    await snap('apple-'+theme)
    await click($('.ac-apple .btn-primary'))
    check(actions.pop()==='app https://music.apple.com/cn/login','Apple login route')
    await click($$('.ac-apple .ac-profile-acts button')[1])
    check(actions.pop()==='app https://music.apple.com/cn/library/songs','Apple library route')
    await click($$('.apple-options button')[1])
    await click($('.ac-apple .btn-primary'))
    check(actions.pop()==='browser https://music.apple.com/cn/','Apple browser route')
    await click($('.apple-options button'))
    const server = $$('.ac-row').find(x=>x.textContent.includes('Jellyfin'))
    server?.scrollIntoView({block:'nearest'})
    await click(server)
    await snap('server-'+theme)
    for(let i=1;i<tabs.length;i++){
      await click($$('.preferences nav button')[i])
      await snap(tabs[i]+'-'+theme)
    }
    await press('检查更新')
    await press('应用外观')
    if (document.documentElement.style.getPropertyValue('--accent')!=='#4466ee') throw Error('hot update did not apply')
    await press('恢复内置外观')
    if (document.documentElement.style.getPropertyValue('--accent')) throw Error('hot update did not revert')
    const about = $('.pref-pages > .section:last-child.pref-about')
    check(about?.innerText.includes('有朝｜設計事務所') && about.innerText.includes(initial.current),'About identity')
    const repo = 'https://github.com/jaykelly584520/Anc-music'
    const buttons = [...about.querySelectorAll('.pref-action button')]
    check(buttons.length===2 && !about.textContent.includes('下载本版源码'), 'About actions')
    for (const [index, url] of [repo, repo+'/issues/new'].entries()) {
      await click(buttons[index])
      check(actions.pop()==='browser '+url, 'About external link '+index)
    }
    await click(about.querySelector('summary'))
    about.scrollIntoView({block:'end'})
    check(about.innerText.includes('AGPL v3') && about.innerText.includes('MIT'),'license credits')
    await press('打开许可文件夹')
    check(actions.pop()==='licenses','offline licenses')
    await snap('about-'+theme)
    const browser = window.fn.app.openExternal
    window.fn.app.openExternal = async () => ({ok:false})
    await click(buttons[1])
    check(about.querySelector('[role=status]')?.textContent.includes(repo+'/issues/new'), 'feedback link fallback')
    window.fn.app.openExternal = browser
    await click(about.querySelector('summary'))
    $('.content-scroll').scrollTop=0
  }
  document.documentElement.dataset.theme='dark'
  document.documentElement.dataset.uiSize='small'
  await click($$('.preferences nav button')[0])
  const {testSourceActions}=await import('./sourceActions.jsx')
  await testSourceActions({usePlayer,settle,snap,openAccount,check,click,$,api,user})
  const stations=['流行','摇滚','华语经典','纯音乐','电子','清晨','工作学习','夜晚','漫步','通勤','爵士','旅行']
    .map((name,i)=>({guid:'pl:qishui:p:scene-'+(i+128),name,creator:'汽水电台'}))
  api.playlists=async()=>({list:stations,total:stations.length})
  document.documentElement.dataset.theme='dark'
  document.documentElement.dataset.uiSize='small'
  usePlayer.setState({source:'qishui',route:{name:'playlists'}})
  root.render(<Preview radio />)
  await settle(450)
  await snap('stations-dark')
}
