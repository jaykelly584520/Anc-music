// Standalone test only. No changes to the upstream checkout or the installed reference player.
// node tests/visual/build.mjs --reference
// electron tests/visual/render.cjs reference-N all line 1060 640 markers nomand
import React from 'react'
import {createRoot} from 'react-dom/client'
import Upstream from '../../.tools/folia-major-0.8.4/src/components/visualizer/backgrounds/nomand/NomandBackgroundLayer'
import Anc from '../../vendor/folia-0.8.4/src/components/visualizer/backgrounds/nomand/NomandBackgroundLayer'

const root=createRoot(document.getElementById('root'))
const theme={backgroundColor:'#10111a',accentColor:'#efbf89',primaryColor:'#f8e8c3',secondaryColor:'#7c92df'}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const effects={dithering:'pixels','fluted-glass':'glass','paper-texture':'paper','halftone-dots':'dots',
  'lens-distortion':'lens',ascii:'glyphs'}
async function compare(){
  for(const [effect,name] of Object.entries(effects)){
    for(const [kind,Layer] of [['original',Upstream],['fill',Anc],['full',Anc]]){
      // Same texture, song, size, tint, hardware and shader package. Only the layer differs.
      const tuning={effect,originalColors:true,halftoneDotsOriginalColors:true,asciiOriginalColors:true,
        size:1.5,overlayEnabled:false}
      if(kind!=='original')tuning.coverFit=kind==='fill'?'cover':'contain'
      const key=name+'-'+kind
      root.render(<main key={key} data-pass={key} className="absolute inset-0">
        <Layer theme={theme} paused staticMode coverUrl="http://127.0.0.1:27890/cover?coverId=art-0" tuning={tuning} />
      </main>)
      const start=performance.now()
      let canvas
      while(performance.now()-start<16000) {
        canvas=document.querySelector('[data-pass="'+key+'"] canvas')
        if(canvas && canvas.width>=100 && canvas.height>=80 &&
           (effect!=='ascii' || canvas.parentElement.style.opacity==='1'))break
        await wait(50)
      }
      if(!canvas || (effect==='ascii' && canvas.parentElement.style.opacity!=='1'))throw Error('No paint '+key)
      await wait(650)
      const issues=[]
      if(kind==='original'&&document.querySelector('[data-nomand-fit]'))issues.push('unexpected wrapper')
      if(kind==='full'&&!document.querySelector('[data-artwork-rect]'))issues.push('no frame')
      await window.fixture.frame(key,{issues,size:[canvas.width,canvas.height]})
    }
  }
}
compare().then(()=>window.fixture.done(),e=>window.fixture.done(e.stack||String(e)))
