import React from 'react'
import FrostGL from '../../src/renderer/src/components/immersive/gl/FrostGL'

export async function testFrost({root, settle}) {
  const gl = WebGL2RenderingContext.prototype
  let draws = 0, clears = 0
  const draw = gl.drawArrays, clear = gl.clear
  gl.drawArrays = function (...args) { draws++; return draw.apply(this, args) }
  gl.clear = function (...args) { clears++; return clear.apply(this, args) }
  const render = async props => {
    root.render(<FrostGL grain={0.45} vignette={0.3} veil={0} {...props} />)
    await settle(450)
  }
  const stable = async label => {
    const count = draws
    await settle(270)
    if (!count || draws !== count) throw Error(label + ' unexpectedly drew ' + (draws - count) + ' frames')
  }
  try {
    await render({playing:true})
    const deadline = performance.now() + 6000
    while (draws < 2 && performance.now() < deadline) await settle(100)
    if (draws < 2 || !document.querySelector('.imm-frost[data-ready="1"]')) throw Error('no animated grain')
    await render({playing:false})
    await stable('pause')
    const before = draws
    const canvas = document.querySelector('.imm-frost')
    canvas.style.width = '420px'
    await settle(200)
    if (draws <= before) throw Error('resize should repaint')
    await render({playing:true,grain:0})
    await stable('vignette')
    const last = clears
    await render({enabled:false})
    if (clears !== last+1) throw Error('disabled overlay must clear once')
    await stable('disabled')
    const paused = draws
    await render({playing:true})
    if (draws < paused+2) throw Error('did not resume')
    await window.fixture.frame('frost-resume',{issues:[],draws,clears})
  } finally {
    gl.drawArrays = draw
    gl.clear = clear
  }
}
