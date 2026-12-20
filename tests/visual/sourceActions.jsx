// Exercise the actual buttons and dialog. All transports, including file removal, are offline doubles.
export async function testSourceActions({usePlayer,settle,snap,openAccount,check,click,$,api,user}) {
  const state=usePlayer.getState
  const ok=data=>({ok:true,data})
  const row={guid:'old',title:'切换前的歌曲',artistName:'测试',duration:170,coverId:'art-1'}
  const old={queue:[row],index:0,playOrder:[0],playing:true,currentTime:13,duration:170}
  const songs=Array.from({length:7},(_,i)=>({id:String(i),platform:'qishui',title:'汽水曲目'+i,
    artist:'歌手',album:'专辑'+i,duration:146000,cover:'art-'+i}))
  const online=ok({songs,albums:[],playlists:[]})
  const verifyOld=()=>check(state().source==='fnos' && state().playing && state().queue[0]===row &&
    state().currentTime===13 && state().route.name==='settings','old source changed before activation')
  const empty=()=>check(!state().playing && !state().pendingPlay && !state().queue.length &&
    !state().playOrder.length && !state().lyrics.length && !state().currentTime && !state().duration &&
    state().index===-1 && state().route.name==='home' && !state().history.length &&
    $('.player[data-empty] .play-btn')?.disabled && getComputedStyle($('.player .np')).visibility==='hidden' &&
    getComputedStyle($('.player .progress-row')).visibility==='hidden','switch failed to empty player')
  const activate=()=>click($('button.ac-switch'))
  usePlayer.setState({...old,history:[{name:'albums'}]})
  window.fn.platforms.libHome=async()=>online
  await openAccount('汽水音乐')
  verifyOld()
  await click($('.ac-support button'))
  verifyOld()
  window.fn.platforms.libHome=async()=>({ok:false,msg:'连接中断'})
  await activate()
  verifyOld()
  check($('.ac-switch-note')?.innerText.includes('连接中断'),'no switch error')
  const pending=Promise.withResolvers()
  window.fn.platforms.libHome=()=>pending.promise
  await activate()
  check($('.ac-switch').disabled,'switch not locked')
  await openAccount('酷狗')
  pending.resolve(online)
  await settle(120)
  verifyOld()
  let requests=0
  window.fn.platforms.libHome=async id=>{check(id==='qishui','wrong library');requests++;return online}
  await openAccount('汽水音乐')
  await activate()
  await settle(900)
  empty()
  check((await api.tracks()).list[0].sourcePlatform==='qishui' && requests===1,'source data was not reused')
  check($('.content-scroll').innerText.includes('汽水曲目0'),'platform home not loaded')
  await snap('switch-online')
  const localData=new URLSearchParams(location.search).get('samples')==='libraryflow'
    ? await (await fetch('http://127.0.0.1:27890/sample')).json() : []
  const tracks=localData.map(({raw,...item},i)=>({...item,coverId:'art-'+i,guid:'test-'+i}))
  const albums=tracks.length?tracks.map((item,i)=>({...item.album,artistName:item.artistName,guid:'album-'+i,
    artists:[{guid:'artist-'+i,name:item.artistName}],coverId:item.coverId})):[{guid:'test-album',name:'飞牛专辑',coverId:'art-1'}]
  let firstPages=0
  window.fn.call=async ({path,query})=>{
    if(path==='/user/me')return ok(user)
    if(path==='/album/list') {
      if(query.size===12)firstPages++
      return ok({list:albums.slice(0,query.size),total:albums.length})
    }
    if(path==='/track/list')return ok({list:tracks,total:tracks.length})
    return ok({list:[],total:0})
  }
  const first=(await api.tracks()).list[0]
  usePlayer.setState({...old,queue:[first],route:{name:'settings'}})
  await settle(300)
  await openAccount('飞牛')
  check($('.ac-switch-hint')?.innerText.includes('清空队列'),'missing switch hint')
  await snap('switch-before')
  await activate()
  await settle(tracks.length ? 2300 : 900)
  empty()
  check(state().source==='fnos' && firstPages===1 && $('.content-scroll').innerText.includes(albums[0].name),
    'NAS home not loaded from checked source')
  await snap('switch-nas')
  const calls=[]
  window.fn.local.removeTrack=async (path,trash)=>{calls.push(['local',path,trash]);return ok({trashed:trash})}
  window.fn.nas={removeTrack:async guid=>{calls.push(['nas',guid]);return {ok:false,msg:'没有删除权限'}}}
  const dialog=async (track,kind)=>{
    usePlayer.setState({...old,playing:false,queue:[track]})
    await settle(120)
    await click($('.player button[title="更多操作"]'))
    const button=$('.ctx-danger')
    check(button.innerText.trim()==='删除' && button.dataset.removal===kind,'wrong action '+kind)
    await click(button)
    check($('dialog.remove-track[open]') && document.activeElement.innerText==='取消','unsafe focus')
    await snap('delete-'+kind)
  }
  const confirm=()=>click($('.remove-confirm'))
  await dialog(first,'queue')
  await confirm()
  check(!calls.length && state().index===-1,'online deletion touched files')
  const local={...row,guid:'local:abc',localPath:'E:/测试/本地歌曲.flac'}
  await dialog(local,'local')
  check(!$('.remove-track input').checked,'trash default')
  await confirm()
  check(calls.length===1 && calls[0][0]==='local' && calls[0][2]===false,'unexpected trash')
  await dialog(row,'nas')
  await confirm()
  check(calls.length===2 && calls[1][0]==='nas' && state().queue[0]===row &&
    $('.remove-track [role=alert]')?.innerText.includes('没有删除权限'),'NAS error not preserved')
  await click($('.remove-track footer button'))
  window.fn.nas.removeTrack=async guid=>{calls.push(['nas',guid]);return ok({})}
  await dialog(row,'nas')
  await confirm()
  check(calls.length===3 && calls[2][1]===row.guid && state().index===-1,'NAS success did not clear queue')
  await dialog(local,'local')
  await click($('.remove-track input'))
  await click($('.remove-track footer button'))
  check(calls.length===3 && state().queue[0]===local,'cancelled removal touched files')
  usePlayer.setState({queue:[],index:-1,playOrder:[],currentTime:0,duration:0})
}
