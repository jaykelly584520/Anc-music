export type Follow = 'spring' | 'glide' | 'fixed'
export const FOLLOW_LABELS = {spring:'弹性',glide:'平滑',fixed:'即时'} as const
export const followMode = (value:string):Follow => value==='fixed'||value==='glide' ? value : 'spring'
export const nextFollow = (value:Follow):Follow => value==='spring'?'glide':value==='glide'?'fixed':'spring'

/** Damped, with near-zero velocity at release. End on the exact new baseline. */
export function springRemaining(fraction:number):number {
  if(fraction<=0)return 1
  if(fraction>=1)return 0
  const phase=fraction*6.8
  return Math.exp(-phase)*(Math.cos(phase)+Math.sin(phase))
}

export function followFrames(mode:Follow,delta:number):Keyframe[] {
  const translate=(dy:number)=>'0 '+dy.toFixed(3)+'px'
  if(mode!=='spring')return [{translate:translate(delta)},{translate:'0 0'}]
  return Array.from({length:27},(_,i)=>({offset:i/26,translate:translate(delta*springRemaining(i/26))}))
}

/** The wave should finish even if the next two lines are exceptionally short. */
export function followDuration(mode:Follow,gap:number):number {
  if(mode==='fixed'||!(gap>.16))return 0
  return Math.min(mode==='spring'?625:460,gap*665)
}

export function continuousLine(last:number|null,index:number,from:number,at:number,playing:boolean,sameSeek:boolean) {
  return playing && sameSeek && last!==null && index===last+1 && at>=from-.015 && at-from<=.46
}

/** The strongest movement belongs to a sustained vowel. Punctuation and
 * estimates shorter than a phoneme do not pop. CSS transforms preserve layout. */
export function sungEmphasis(fraction:number,duration:number):number {
  if(!(duration>.09&&fraction>0&&fraction<1))return 0
  const rise=Math.min(1,fraction/.36)
  const fall=Math.min(1,(1-fraction)/.46)
  const envelope=Math.min(rise,fall)
  return envelope*envelope*(3-2*envelope)*Math.min(1,(duration-.09)*1.58)
}

export function restDot(elapsed:number,remaining:number,index:number):number {
  if(elapsed<0||remaining<=0)return 0
  if(remaining<=1.18)return Math.min(1,Math.max(0,(remaining-.31*(2-index))/.42))
  const wave=.5+.5*Math.cos(elapsed*4.15-index*1.26)
  const join=Math.max(0,Math.min(1,(1.55-remaining)/.37))
  return (.16+.84*wave*wave)*(1-join)+join
}
