import React from 'react'
import QueuePanel from '../../src/renderer/src/components/QueuePanel'
import Cover from '../../src/renderer/src/components/Cover'
import { poolStats } from '../../src/renderer/src/coverPool'

// Slow responses and a long jump put previously visible rows outside Chromium’s native lazy-load range.
// The browser must not park every reserved request there and starve the new rows or the player.
export async function testQueueCovers({ root, queue, usePlayer, settle }) {
  const list = Array.from({length:100},(_,i)=>({
    ...queue[0], guid: 'queue-'+i, coverId:'art-'+i, title: '夜色里的风 '+(i+1)
  }))
  usePlayer.setState({queue:list, index:0, playOrder:list.map((_,i)=>i)})
  const render = (key,panel=true,priority=true) => root.render(<div className="app">
    {panel && <QueuePanel />}
    <div className="q-cover" data-main="" style={{position:'fixed',top:130,left:70}}>
      <Cover coverId={key} size={120} priority={priority}/>
    </div>
  </div>)
  const main = () => document.querySelector('[data-main] img')
  const decoded = img => img && img.complete && img.naturalWidth > 0
  const ready = key => decoded(main()) && new URL(main().currentSrc).searchParams.get('coverId')===key
  const stats = () => ({ ...poolStats(), cover:main()?.getAttribute('src')?.split('coverId=')[1] })
  render('art-0')
  await settle(155)
  const scroller=document.querySelector('.queue-list')
  if(!scroller || scroller.scrollHeight < 3000) throw Error('Missing scroll range')
  scroller.scrollTop=1300
  await settle(90)
  scroller.scrollTop=scroller.scrollHeight
  await settle(180)
  render('art-95')
  await settle(2900)
  const rect=scroller.getBoundingClientRect()
  const visible=[...scroller.querySelectorAll('.q-row')].filter(element=>{
    const r=element.getBoundingClientRect()
    return r.bottom>rect.top+2 && r.top<rect.bottom-2
  })
  const missing=visible.filter(row=>!decoded(row.querySelector('img'))).length
  const issues=[]
  if(!ready('art-95')) issues.push('current artwork stalled')
  if(!visible.length || missing) issues.push('empty queue thumbnails')
  if(poolStats().active || poolStats().waiting) issues.push('image slots never settled')
  await window.fixture.frame('covers-jump',{...stats(),shown:visible.length,missing,issues})
  render('art-55',false)
  await settle(22)
  render('art-19',false)
  await settle(25)
  render('art-17',false)
  await settle(430)
  const race=[]
  if(!ready('art-17'))race.push('prior cover won the race')
  render('bad',false)
  await settle(310)
  if(!ready('art-17')) race.push('transition cleared decoded cover before retry finished')
  await settle(2200)
  if(main()?.getAttribute('src')) race.push('broken artwork or wrong song')
  render('art-20',false)
  await settle(450)
  if(!ready('art-20'))race.push('did not recover after a missing cover')

  // A terminal failure is quiet until a genuine recovery trigger. Keep the URL
  // unchanged so a rerender/track change cannot accidentally make this pass.
  render('recover',false)
  await settle(2500)
  if(main()?.getAttribute('src') || poolStats().active || poolStats().waiting) race.push('failed cover did not settle')
  window.dispatchEvent(new Event('online'))
  await settle(450)
  if(!ready('recover')) race.push('same cover did not recover after reconnect')

  render('reenter',false,false)
  await settle(2500)
  if(main()?.getAttribute('src')) race.push('failed list cover retained old artwork')
  const container=document.querySelector('[data-main]')
  container.style.top='-3000px'
  await settle(150)
  container.style.top='130px'
  await settle(450)
  if(!ready('reenter')) race.push('failed list cover did not retry on reentry')
  root.unmount()
  await settle(180)
  if(poolStats().active || poolStats().waiting) race.push('leaked after closing')
  await window.fixture.frame('covers-reuse',{...stats(),issues:race})
}
