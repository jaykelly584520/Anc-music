import React from 'react'
import { toTrack } from '../../src/renderer/src/platformLibrary'
import { updateFavoriteAccounts } from '../../src/renderer/src/favoriteActions'
import { setSource } from '../../src/renderer/src/source'

/** 使用真实的收藏页、底栏、歌词和右键菜单，登录与修改均通过独立的离线替身。 */
export async function testFavorites({root,Preview,usePlayer,settle,snap,check,click,$,$$,actions}) {
  // 测试窗口独享目录。每次都从相同的访客和演示账号状态开始。
  for (const key of ['apple:device','qishui:device','qishui:demo']) localStorage.removeItem('anc:likes:v1:'+key)
  const ok = data => ({ok:true,data})
  const names = ['白昼航线','海的另一边','窗外的雨','向北的列车','薄荷色的夏天','天亮之前','十月','雾色','微光']
  const catalog = names.map((title,i)=>({id:String(24+i),platform:'qishui',title,duration:180000+i*17115,
    album:'海港 · 现场 '+(i+1),artist:'山间月色',cover:'art-'+i}))
  const liked = new Set(catalog.map(t=>t.id))
  const calls = []
  let reject=false
  const platform = window.fn.platforms
  platform.list=async()=>ok([{id:'qishui',linked:true,verified:true,favoriteScope:'demo',account:'测试账号'}])
  platform.favorites=async id=>{check(id==='qishui','source mismatch');return ok({tracks:catalog.filter(t=>liked.has(t.id))})}
  platform.setFavorite=async (src,id,value,scope)=>{
    calls.push({id,value})
    if(reject)return {ok:false,msg:'模拟平台拒绝'}
    check(scope==='demo'&&src==='qishui','account mismatch')
    if(value)liked.add(id);else liked.delete(id)
    return ok({id,liked:value})
  }
  const list = () => $$('.likes-page .tr-row')
  const heart = () => $('.player button.heart-button')
  const on = el => el?.getAttribute('aria-pressed')==='true'
  setSource('qishui')
  await updateFavoriteAccounts()
  usePlayer.setState({route:{name:'favorites'},source:'qishui',queue:catalog.map(toTrack),index:0,
    playOrder:catalog.map((_,i)=>i),currentTime:22,duration:180,playing:false,showLyrics:false})
  document.documentElement.dataset.theme='dark'
  document.documentElement.dataset.uiSize='small'
  root.render(<Preview />)
  await settle(620)
  check(list().length===catalog.length && on(heart()),'missing cloud likes')
  const heartStyle=getComputedStyle(list()[0].querySelector('button.heart-button'))
  check(Number(heartStyle.opacity)===1 && heartStyle.pointerEvents==='auto','liked heart not visible')
  await snap('liked-songs')
  await click(heart())
  check(!on(heart()) && calls.length===1 && list().length===catalog.length-1,'unlike did not propagate')
  await click($('.player button[title="更多操作"]'))
  const menu=$$('.ctx-item').find(b=>b.textContent.includes('加入本机喜欢'))
  check(menu && menu.textContent.includes('同步账号'),'missing sync label')
  const rect=$('.ctx-menu').getBoundingClientRect()
  check(rect.right<=innerWidth && rect.bottom<=innerHeight,'context clipped')
  await snap('liked-menu')
  await click(menu)
  check(on(heart()) && calls.length===2 && list().length===catalog.length,'re-add did not propagate')
  const first = list().find(row=>row.innerText.includes(names[0]))
  check(on(first.querySelector('button[title*="本机喜欢"]')),'song row did not receive heart')
  reject=true
  await click(heart())
  check(on(heart()) && list().length===catalog.length && usePlayer.getState().audioError==='模拟平台拒绝','failed write changed heart')
  reject=false
  usePlayer.setState({audioError:null,showLyrics:true,lyrics:[{time:0,text:'日光照进海面'},{time:18,text:'风从蓝色的窗前走过'}]})
  await settle(560)
  const big=()=>$('.np-taction[title*="本机喜欢"]')
  check(on(big()),'lyric heart differs')
  await click(big())
  check(!on(big()) && !on(heart()) && list().length===catalog.length-1,'lyrics did not update list and player')
  usePlayer.setState({showLyrics:false})
  await settle(260)
  liked.add(catalog[0].id)
  await click($('.likes-page .page-refresh'))
  check(on(heart()) && list().length===catalog.length,'remote changes not reloaded')
  platform.list=async()=>ok([])
  await updateFavoriteAccounts()
  await settle(450)
  check(!on(heart()) && !list().length && heart().title.includes('未登录'),'old account shown after logout')
  await snap('liked-guest')
  const apple=toTrack({...catalog[0],platform:'apple',id:'535824738',albumId:'535824731'})
  setSource('apple')
  usePlayer.setState({source:'apple',queue:[apple],index:0})
  await settle(240)
  check(heart() && !on(heart()),'unexpected initial Apple device mark')
  await click(heart())
  check($('.apple-heart[open]') && !on(heart()),'apple marker changed without confirmation')
  await click($('.apple-heart .web-primary'))
  check(actions.at(-1)?.includes('music.apple.com/cn/album/535824731?i=535824738'),'incorrect apple destination')
  check(!on(heart()),'only opening a link must not count as liking')
  await snap('liked-apple')
  await click($('.apple-heart footer button:first-child'))
  check(!on(heart()),'cancel changed apple state')
  await click(heart())
  await click($('.apple-heart footer button:last-child'))
  check(on(heart()) && list().length===1,'apple device flag not stored')
  document.documentElement.dataset.theme='light'
  document.documentElement.dataset.uiSize='large'
  await snap('liked-light')
}
