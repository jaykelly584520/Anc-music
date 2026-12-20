import { BANDS, type Colors, type MotionKind, type Spectrum } from './signals'

type Pen=CanvasRenderingContext2D
const tau=Math.PI*2
const {sin,cos}=Math
function hash(seed:number):number{
  const x=sin(107.43*seed+831.9)*10911.2
  return x-Math.floor(x)
}
function disk(p:Pen,x:number,y:number,r:number,fill:string|CanvasGradient,alpha:number) {
  p.globalAlpha=alpha
  p.fillStyle=fill
  p.beginPath()
  p.arc(x,y,r,0,tau)
  p.fill()
}
function halo(p:Pen,x:number,y:number,r:number,color:string,alpha:number){
  const g=p.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,color)
  g.addColorStop(1,'transparent')
  disk(p,x,y,r,g,alpha)
}

// All sizes refer to the same 1,000-unit artwork square as the cover in CSS.
// The extra 230 units on each side leave room for softer edges.
function wisps(p:Pen,colors:Colors,t:number,signal:Spectrum,mini:boolean){
  const {c1,c2,c3}=colors
  const wide=signal.bass*35+signal.transient*26
  const rows=mini?8:29
  for(let k=0;k<3;k++){
    p.save()
    p.rotate([-.33,.21,-.64][k]+sin(t*.28+2*k)*.155)
    const band=p.createLinearGradient(-700,0,700,0)
    band.addColorStop(0,'transparent')
    band.addColorStop(.21,k===0?c3:c1)
    band.addColorStop(.44,c2)
    band.addColorStop(.59,'#fff6ea')
    band.addColorStop(.79,k===0?c1:c3)
    band.addColorStop(1,'transparent')
    p.strokeStyle=band
    const a=t*.48+k*2.5,sign=k===1?1:-1
    for(let i=0;i<rows;i++){
      const u=i/rows
      const y=sign*(267+u*180+wide*.65)+sin(a)*69
      const bend=sin(a+u*1.6)*(190+wide)+cos(t*.22)*54
      p.beginPath()
      p.moveTo(-748,y-bend*.9)
      p.bezierCurveTo(-551,y-235+336*u,-388,y+bend*1.78,-128,y+33+53*sin(a))
      p.bezierCurveTo(81,y-bend*.97,185,y+251-242*u,363,y+bend*.64)
      p.bezierCurveTo(500,y+bend*.26,545,y-150+u*213,750,y+bend*1.1)
      p.lineWidth=mini?11:i===0?3.1:1.38+u*.94
      p.globalAlpha=(mini?.22:.104)+(1-u)**6*.36
      p.stroke()
    }
    p.restore()
  }
  for(let i=0;i<(mini?15:84);i++){
    const angle=tau*hash(i+11)+t*(.019+.054*hash(i+16))
    const length=389+hash(i+55)*266+signal.transient*18
    const opacity=(.38+.36*sin(t*1.15+i*3.42)**2+signal.air*.23)*(1-(length-360)/403)
    disk(p,cos(angle)*length,sin(angle)*length,(mini?6:1.15)+hash(i+88)*1.95,i%3===0?c2:'#fff',opacity)
  }
}

function ring(p:Pen,colors:Colors,audio:Spectrum,mini:boolean){
  const {c1,c2,c3}=colors
  const g=p.createLinearGradient(-270,-355,255,360)
  g.addColorStop(0,c2)
  g.addColorStop(.28,c1)
  g.addColorStop(.64,c3)
  g.addColorStop(1,c2)
  p.strokeStyle=g
  p.lineCap='round'
  const step=mini?3:1
  p.lineWidth=mini?23:9.6
  for(let i=0;i<BANDS;i+=step){
    const n=(i+step*.5)/BANDS
    const a=n*Math.PI
    const v=audio.bars[i]
    const x=sin(a),y=-cos(a)
    const start=350+audio.bass*5
    const end=start+(mini?20:7)+112*v
    const peak=start+20+112*audio.peaks[i]
    p.globalAlpha=.54+v*.43
    p.beginPath()
    for(const side of [-1,1]){
      p.moveTo(side*x*start,y*start)
      p.lineTo(side*x*end,y*end)
    }
    p.stroke()
    if(!mini && audio.peaks[i]>.045) {
      const alpha=.32+audio.peaks[i]*.55
      disk(p,x*peak,y*peak,2.8,g,alpha)
      disk(p,-x*peak,y*peak,2.8,g,alpha)
    }
  }
  p.lineWidth=1.75
  p.globalAlpha=.65
  p.beginPath(); p.arc(0,0,329,0,tau); p.stroke()
}

function ink(p:Pen,colors:Colors,t:number,signal:Spectrum,mini:boolean){
  const palette=[colors.c1,colors.c2,colors.c3]
  for(let i=0;i<3;i++){
    const angle=t*.19+i*tau/3
    const color=palette[i]
    halo(p,cos(angle)*366,sin(angle)*366,309,color,.66)
    p.strokeStyle=color
    p.lineCap='round'
    const rows=mini?5:17
    for(let j=0;j<rows;j++){
      const u=j/rows
      p.globalAlpha=(1-u)*(mini?.64:.23)
      p.lineWidth=(mini?22:5)+u*9
      p.beginPath()
      for(let k=0;k<=65;k++){
        const a=angle+k*.042
        const r=364+u*117+61*sin(5*a+t*.66+u*1.3)+25*cos(9*a-t*.5)+32*signal.bass
        p.lineTo(cos(a)*r,sin(a)*r)
      }
      p.stroke()
    }
  }
}

function petals(p:Pen,colors:Colors,t:number,signal:Spectrum,mini:boolean){
  const mix=.5+.5*cos(t*.31)
  for(let j=0;j<(mini?5:14);j++){
    const d=j/(mini?5:14)
    p.strokeStyle=[colors.c1,colors.c3,colors.c2][j%3]
    p.lineWidth=mini?12:2.7
    p.globalAlpha=.74-.61*d
    p.beginPath()
    const steps=mini?132:384
    for(let k=0;k<=steps;k++){
      const a=tau*k/steps
      const u=a+t*.092+d*.42
      const r=372+99*d+69*mix*cos(u*7)+63*(1-mix)*sin(u*12)+28*sin(5*u-t*.42)+signal.transient*44
      p.lineTo(cos(a)*r,sin(a)*r)
    }
    p.closePath()
    p.stroke()
  }
}

export function paintArtwork(ctx:Pen,kind:MotionKind,colors:Colors,time:number,audio:Spectrum,mini:boolean) {
  const side=ctx.canvas.width
  ctx.setTransform(1,0,0,1,0,0)
  ctx.clearRect(0,0,side,side)
  ctx.setTransform(side/1460,0,0,side/1460,side/2,side/2)
  ctx.globalCompositeOperation='lighter'
  const angle=.24*time
  halo(ctx,cos(angle)*193,sin(angle)*186,498,colors.c1,.39+audio.bass*.31)
  halo(ctx,-cos(angle)*194,-sin(angle)*180,503,colors.c3,.36+audio.voice*.22)
  if(kind==='mist') wisps(ctx,colors,time,audio,mini)
  if(kind==='spectrum') ring(ctx,colors,audio,mini)
  if(kind==='fluid') ink(ctx,colors,time,audio,mini)
  if(kind==='echo') petals(ctx,colors,time,audio,mini)
  ctx.globalAlpha=1
  ctx.globalCompositeOperation='source-over'
}
