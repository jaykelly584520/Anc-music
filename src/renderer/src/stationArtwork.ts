export function stationHue(station: string): number {
  // 从青色过渡到暖橙，避开白色图标难以辨认的亮黄和黄绿。
  const id = Number(station.slice(6).slice(-5))
  return 150 + (id * 71) % 240
}

/** 汽水未提供有效图标时，按电台编号生成本地备用封面。 */
const pairs = [
  ['#18223c', '#a8b9f4', '#f7dbc3'], ['#452637','#eb9482','#ffe1aa'],
  ['#183a42','#65c5b7','#eee6bd'], ['#332445','#cf98c8','#ffcf9e'],
  ['#222e2d','#a7ad75','#ffe3a7'], ['#2d2256','#9182ee','#f2d4ff'],
  ['#173142','#6aabc9','#ddf5ee'], ['#402b2c','#d78b4a','#f9e6b6']
]
const memo = new Map<string,string>()

export function stationArtwork(id:string): string | null {
  if (!/^pl:qishui:p:scene-\d{1,30}$/.test(id)) return null
  const cached = memo.get(id)
  if (cached) return cached
  let seed = 2166136261
  for (const ch of id) seed = Math.imul(seed ^ ch.charCodeAt(0),16777619) >>> 0
  const [ink,sky,sun] = pairs[seed % pairs.length]
  const cx = 74 + ((seed >>> 4) % 170)
  const cy = 82 + ((seed >>> 9) % 80)
  const r = 25 + ((seed >>> 7) % 19)
  const rise = 55 + ((seed >>> 14) % 95)
  const fall = (seed >>> 8) % 160
  const tilt = ((seed >>> 5) % 23) - 11
  const line = (i:number): string => {
    const y = 168 + i * 4.9
    const t = Math.round(rise * Math.cos(i * .07))
    const b = Math.round(fall * Math.sin(.05 * i + .8))
    return 'M-50 ' + y + 'C101 ' + (y-t) + ' 195 ' + (y+b) + ' 370 ' + (y-25)
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320" width="512" height="512">
    <defs><radialGradient id="sky" cx="${cx/320}" cy="${cy/320}" r=".86">
      <stop stop-color="${sky}"/><stop offset=".99" stop-color="${ink}"/></radialGradient></defs>
    <path d="M0 0H320V320H0Z" fill="url(#sky)"/>
    <circle fill="${sun}" cx="${cx}" cy="${cy}" r="${r}"/>
    <g fill="none" stroke="${sun}" stroke-width=".8">${[1,2,3,4].map(i =>
      `<circle cx="${cx}" cy="${cy}" r="${r + i*12}" opacity="${.35-.065*i}"/>`).join('')}</g>
    <g transform="rotate(${tilt} 160 160)"><path d="${line(0)}V400H-50Z" fill="${ink}" opacity=".7"/>
      ${Array.from({length:44},(_,i)=>`<path d="${line(i)}" fill="none" stroke="${sun}" opacity="${.78-i*.015}" stroke-width=".85"/>`).join('')}
    </g></svg>`
  const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  if (memo.size >= 80) memo.clear()
  memo.set(id,uri)
  return uri
}
