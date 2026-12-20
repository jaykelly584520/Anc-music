import React from 'react'
import { useApplePanel } from '../../src/renderer/src/applePanel'
import { openAppleMusic } from '../../src/renderer/src/applePlayback'

export async function testApplePanel({root,Preview,settle,check,click,$,$$,openAccount,snap}) {
  let emit
  const calls=[], layouts=[], commands=[]
  Object.assign(window.fn.platforms,{
    onAppleState:fn=>{emit=fn;return()=>{emit=null}},
    openApple: async url=>{calls.push(url);emit('open');return {ok:true}},
    appleBounds:b=>layouts.push(b),
    appleCommand:action=>commands.push(action),
    stopApplePlayback:async()=>{calls.push('stop');emit('closed')}
  })
  localStorage.setItem('anc.apple.playback','window')
  root.render(<Preview/>)
  await settle(450)
  await openAccount('Apple Music')
  await click($('.ac-apple .btn-primary'))
  check(calls.at(-1)==='https://music.apple.com/cn/login' && $('.apple-panel[open]'),'inline login')
  const slot=layouts.at(-1)
  check(slot?.top>0 && slot.top<.16 && slot.left===0 && slot.right===1 && slot.bottom===1,'Apple bounds')
  check($('.apple-panel').scrollWidth<=innerWidth && $('.apple-toolbar').getBoundingClientRect().right<
    $('.apple-panel .win-controls').getBoundingClientRect().left,'window controls overlap')
  emit('loaded')
  emit('signed-in')
  await settle(120)
  check(!useApplePanel.getState().playing,'login mistaken for playback')
  await click($('.apple-toolbar [title="我的资料库"]'))
  check(calls.at(-1)==='https://music.apple.com/cn/library/songs','library')
  emit('loaded')
  emit('playing')
  await click($('.apple-return'))
  check(layouts.at(-1)===null && !$('.apple-panel') && $('.apple-mini'),'collapse')
  await click($('.apple-mini [title="暂停 Apple Music"]'))
  check(commands.at(-1)==='pause' && useApplePanel.getState().playing,'pause must wait for player')
  emit('paused')
  await settle(120)
  await click($('.apple-mini [title="继续播放 Apple Music"]'))
  check(commands.at(-1)==='resume' && !useApplePanel.getState().playing,'resume must wait for player')
  emit('playing')
  await snap('player-mini')
  await click($('.apple-mini button'))
  check($('.apple-panel[open]') && layouts.at(-1)?.bottom===1 && calls.length===2,'restore without reload')
  emit('navigation-error')
  await settle(200)
  check(layouts.at(-1)===null && $('.apple-failure'),'failed view must not block controls')
  await snap('player-failure')
  await click($('.apple-failure button'))
  check(calls.at(-1)==='https://music.apple.com/cn/library/songs' && layouts.at(-1)?.top>0,'retry')
  await click($('.apple-toolbar [aria-label^="停止"]'))
  emit('playing')
  await settle(120)
  check(calls.at(-1)==='stop' && !useApplePanel.getState().active && !$('.apple-mini'),'late playback event')
  await openAppleMusic('home')
  await settle(140)
  emit('no-runtime')
  await settle(130)
  await click($$('.apple-failure button').at(-1))
  check(!$('.apple-panel') && !$('.apple-mini'),'runtime error recovery')
}
