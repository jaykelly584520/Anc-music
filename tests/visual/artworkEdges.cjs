// Measure the four ink strips in final rendered PNGs. Texture coordinates alone missed
// Paper canvases which were larger than their ShadowRoot on scaled Windows displays.
const assert = require('node:assert/strict')
const rim = {
  top: (r,g,b)=>r>1.48*g && r>1.32*b && g<1.12*b,
  right: (r,g,b)=>g>r*1.27 && g>b*1.21,
  bottom:(r,g,b)=>b>r*1.58 && g>r*1.48 && b<1.26*g,
  left:(r,g,b)=>r>1.34*b && g>1.24*b && r<1.5*g
}
function assessSquare({width:w,height:h,data},label) {
  function band(side) {
    const across=side==='top'||side==='bottom'
    const sign=side==='top'||side==='left' ? -1 : 1
    const spread=across ? .22 : .26
    const bins=new Uint32Array(across?h:w)
    let top=0
    for(let p=0;p<bins.length;p+=2) {
      if((p-bins.length/2)*sign < .14*h)continue
      const mid=across?w/2:h/2
      for(let n=Math.floor(mid-spread*h);n<mid+spread*h;n+=2){
        const i=4*(across?p*w+n:n*w+p)
        const r=data[i],g=data[i+1],b=data[i+2]
        if(Math.max(r,g,b)-Math.min(r,g,b)>=7 && rim[side](r,g,b))bins[p]++
      }
      if(bins[p]>bins[top])top=p
    }
    assert(bins[top]>.035*h,label+' missing '+side+' band')
    let count=0,sum=0
    for(let n=0;n<bins.length;n++){
      if(Math.abs(n-top)<.03*h){count+=bins[n];sum+=bins[n]*n}
    }
    return sum/count
  }
  const x1=band('left'),x2=band('right'),y1=band('top'),y2=band('bottom')
  assert(Math.abs((x1+x2-w)/2)<.03*h && Math.abs((y1+y2-h)/2)<.03*h,label+' shifted')
  assert(x2-x1>h*.75 && y2-y1>h*.75,label+' too small')
}
module.exports=assessSquare
