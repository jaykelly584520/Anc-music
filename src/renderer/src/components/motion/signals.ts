/** Spectrum bins come from the player's existing FFT. The value at a given
 * angle always represents the same frequency, including on 48/96 kHz devices. */
export const BANDS = 72
export type MotionKind = 'mist' | 'spectrum' | 'fluid' | 'echo'
export type Colors = { c1: string; c2: string; c3: string }
export type Energy = { bass: number; power: number; vocal: number; treble: number }
const unit = (value: number) => Math.max(0, Math.min(1, value))
export function binEdges(hz: number, count: number): Float32Array {
  const edges = new Float32Array(BANDS + 1)
  const stop = Math.min(16000, count * hz)
  if (!(hz > 0) || stop <= 32) return edges
  for (let n=0; n<=BANDS; n++) edges[n] = 32 * Math.pow(stop / 32, n / BANDS) / hz
  return edges
}

export class Spectrum {
  readonly bars = new Float32Array(BANDS)
  readonly peaks = new Float32Array(BANDS)
  private cuts = new Float32Array(0) as Float32Array
  private hz = 0
  private bins = 0
  bass = 0
  voice = 0
  air = 0
  transient = 0
  private average = 0

  reset() {
    this.bars.fill(0)
    this.peaks.fill(0)
    this.average = this.bass = this.voice = this.air = this.transient = 0
  }

  read(raw: Uint8Array | null, hz: number, energy: Energy, dt: number) {
    const n = raw?.length ?? 0
    if (hz !== this.hz || n !== this.bins) {
      this.hz = hz
      this.bins = n
      this.cuts = binEdges(hz,n)
    }
    const rise = 1 - Math.exp(-dt * 24)
    const fall = 1 - Math.exp(-dt * 7)
    const ease = (from:number,to:number) => from + (to-from) * (to > from ? rise : fall)
    const level = unit((energy.bass*.72 + energy.power*.28) / 192)
    this.bass = ease(this.bass,level)
    this.voice = ease(this.voice,unit(energy.vocal / 135))
    this.air = ease(this.air,unit(energy.treble / 98))
    this.average += (level-this.average) * (1 - Math.exp(-dt * 3.6))
    this.transient = Math.max(this.transient * Math.exp(-dt * 8),unit((level-this.average-.04)*3.8))
    for (let i=0;i<BANDS;i++) {
      let value=0
      if (raw && hz>0 && n>1) {
        const start=this.cuts[i], end=this.cuts[i+1]
        const at=Math.max(1, Math.min(n-1,(start+end)/2))
        const lo=Math.floor(at)
        if (end-start<1.5) {
          value=raw[lo]+(raw[Math.min(lo+1,n-1)]-raw[lo])*(at-lo)
        } else {
          let sum=0, peak=0, length=0
          for(let k=Math.max(1,Math.floor(start)); k<Math.min(n,Math.ceil(end)); k++){
            sum+=raw[k]*raw[k]
            peak=Math.max(peak,raw[k])
            length++
          }
          value=Math.sqrt(sum/Math.max(1,length))*.72+peak*.28
        }
      }
      const next=unit((value-18)/(214-i*.84)) ** 1.45
      const amplitude=ease(this.bars[i],next)
      this.bars[i]=amplitude<.0001 ? 0 : amplitude
      this.peaks[i]=Math.max(this.bars[i],this.peaks[i]-dt*.52)
    }
  }

  // A still swatch or an explicitly hovered, paused preview has no audio graph.
  // Never called by a full-size player's spectrum.
  preview(time:number) {
    const phase = time * Math.PI * 3.52
    this.bass=.4+.19*Math.sin(phase)
    this.air=.27+.16*Math.cos(phase*1.5)
    this.voice=.3+.2*Math.sin(time*2.2)
    this.transient=.54*Math.exp(-(time% .568)*9)
    for(let i=0;i<BANDS;i++) {
      this.bars[i]=unit(.34 + Math.sin(.31*i+time*2.2)*.17+Math.sin(i*.74-time*4.6)*.12+
        Math.sin(i*3.75+phase)*.08+(1-i/BANDS)*this.bass*.48)
      this.peaks[i]=Math.min(1,this.bars[i]+.09)
    }
  }
}
