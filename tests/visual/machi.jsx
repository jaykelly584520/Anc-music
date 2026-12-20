import { MachiLyricScreen } from '../../vendor/folia-0.8.4/src/components/visualizer/machi/engine/lyricScreen'
import { resolveMachiBoardTarget } from '../../vendor/folia-0.8.4/src/components/visualizer/machi/engine/director'
import { createMachiMeasure } from '../../vendor/folia-0.8.4/src/components/visualizer/machi/engine/signRaster'
import { originalLines } from '../../src/renderer/stage/adapt'

export function testSign() {
  const screen = new MachiLyricScreen({track: material=>material},{}, 3, 1.5)
  const font = { stack:'system-ui', weight:550 }
  const content = {
    font, measure:createMachiMeasure(font), palette:{boardLit:'#fff',boardUnlit:'#bcd'},
    matchers:[],cardTitle:'灯火',cardSubtitle:'夜色'
  }
  const lines = originalLines([
    {time:1,text:'风来'}, {time:1.35,text:'云去'}, {time:1.58,text:'水清'}, {time:2.1,text:'灯火'}
  ],3)
  const check = (condition, msg) => { if(!condition) throw Error('町景 ' + msg) }
  try {
    screen.setContent(content)
    const show = (time, expected, paused = false) => {
      const target = resolveMachiBoardTarget(lines,time)
      check((target.index ?? -1) === expected, '提早换句 ' + time)
      screen.show(target, lines, paused)
      check(screen.slot.key === (expected<0 ? 'card' : 'line:'+expected), '旧句滞留 ' + time)
      if(expected>=0) {
        const glyphs = screen.slot.layout.rows.flatMap(r=>r.glyphs).map(g=>g.text).join('')
        check(glyphs===lines[expected].fullText,'贴图和歌词不符 '+glyphs)
      }
      return screen.material.uniforms.uMap.value
    }
    show(.999,-1)
    const a=show(1,0)
    screen.preheat({kind:'line',index:1},lines,true)
    check(show(1.349,0,true)===a,'暂停后首句丢失')
    const b=show(1.35,1)
    check(a!==b,'未换纹理')
    show(1.58,2)
    show(1.41,1,true)
    show(1.08,0)
    show(2.15,3)
    show(.848,-1,true)
    show(1.4,1)
    const fresh=originalLines([{time:0,text:'春'}, {time:1,text:'花开'}],3)
    screen.preheat({kind:'line',index:1},fresh,true)
    screen.show({kind:'line',index:1},fresh,true)
    check(screen.slot.layout.rows[0].glyphs.map(g=>g.text).join('')==='花开','同序号换歌沿用旧贴图')
    screen.show({kind:'line',index:1},fresh,true,false)
    screen.setContent({...content,cardTitle:'灯光'})
    check(screen.slot.key==='card','更换主题后重现旧歌词')
  } finally {
    screen.dispose()
    screen.material.dispose()
  }
}
