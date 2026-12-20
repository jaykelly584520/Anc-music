import type { Colors, Spectrum } from './signals'
import { vertex, echo, fluid } from './shaders'

export interface Feedback {
  draw(time:number, dt:number, audio:Spectrum, clear:boolean): void
  dispose():void
}

// Resolve CSS colors once, including HSL values from the artwork palette.
function samples(colors: Colors): Float32Array[] {
  const canvas=document.createElement('canvas')
  canvas.width=3
  canvas.height=1
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  return [colors.c1,colors.c2,colors.c3].map((color,i)=>{
    ctx.fillStyle=color
    ctx.fillRect(i,0,1,1)
    return Float32Array.from(ctx.getImageData(i,0,1,1).data.subarray(0,3),n=>n/255)
  })
}

/** Two bounded RGBA8 targets, no float texture extension and no readback on
 * the hot path. The resources belong to the visible scene, not the playlist. */
export function createFeedback(canvas:HTMLCanvasElement, kind:'fluid'|'echo', colors:Colors): Feedback | null {
  const gl=canvas.getContext('webgl2',{
    alpha:true,depth:false,stencil:false,antialias:false,preserveDrawingBuffer:true,
    premultipliedAlpha:true,powerPreference:'low-power',failIfMajorPerformanceCaveat:true
  })
  if(!gl||gl.isContextLost())return null
  const program=gl.createProgram()
  if(!program)return null
  const textures:WebGLTexture[]=[]
  const buffers:WebGLFramebuffer[]=[]
  const dispose=()=>{
    for(const tex of textures)gl.deleteTexture(tex)
    for(const fb of buffers)gl.deleteFramebuffer(fb)
    gl.useProgram(null)
    gl.deleteProgram(program)
  }
  const add=(type:number,source:string)=>{
    const shader=gl.createShader(type)
    if(!shader)throw Error('创建着色器失败')
    try {
      gl.shaderSource(shader,source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader)||'编译失败')
      gl.attachShader(program,shader)
    } finally { gl.deleteShader(shader) }
  }
  try {
    add(gl.VERTEX_SHADER,vertex)
    add(gl.FRAGMENT_SHADER,kind==='fluid'?fluid:echo)
    gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'链接失败')
    gl.useProgram(program)
    const at=(key:string)=>gl.getUniformLocation(program,key)
    const beat=at('beat'), time=at('clockTime'), step=at('dt'), warm=at('warm')
    const [ink,silk,shade]=samples(colors)
    gl.uniform3fv(at('ink'),ink)
    gl.uniform3fv(at('silk'),silk)
    gl.uniform3fv(at('shade'),shade)
    gl.uniform1i(at('history'),0)
    for(let i=0;i<2;i++){
      const tex=gl.createTexture()
      if(!tex)throw Error('创建纹理失败')
      textures.push(tex)
      gl.bindTexture(gl.TEXTURE_2D,tex)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      const fb=gl.createFramebuffer()
      if(!fb)throw Error('创建帧缓冲失败')
      buffers.push(fb)
      gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0)
    }
    let size=0, previous=0
    const draw=(seconds:number,dt:number,audio:Spectrum,reset:boolean)=>{
      const n=canvas.width
      if(n!==size){
        for(let i=0;i<2;i++){
          gl.bindTexture(gl.TEXTURE_2D,textures[i])
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,n,n,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
          gl.bindFramebuffer(gl.FRAMEBUFFER,buffers[i])
          if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('帧缓冲不可用')
        }
        gl.viewport(0,0,n,n)
        size=n
        reset=true
      }
      if(reset){
        gl.bindFramebuffer(gl.FRAMEBUFFER,buffers[previous])
        gl.clearColor(0,0,0,0)
        gl.clear(gl.COLOR_BUFFER_BIT)
      }
      gl.uniform1f(time,seconds)
      gl.uniform1f(step,Math.min(.075,dt))
      gl.uniform1f(warm,reset?1:0)
      gl.uniform4f(beat,audio.bass,audio.voice,audio.air,audio.transient)
      gl.bindTexture(gl.TEXTURE_2D,textures[previous])
      previous=1-previous
      gl.bindFramebuffer(gl.FRAMEBUFFER,buffers[previous])
      gl.drawArrays(gl.TRIANGLES,0,3)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,null)
      gl.blitFramebuffer(0,0,n,n,0,0,n,n,gl.COLOR_BUFFER_BIT,gl.NEAREST)
    }
    return {draw,dispose}
  } catch(error){
    dispose()
    console.warn('播放页已使用轻量绘制',error)
    return null
  }
}
