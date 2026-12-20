import { memo, useEffect, useRef } from 'react'

export interface BravaisItem {
  /** 这首歌的封面地址（歌与歌各一张，不做专辑去重） */
  url: string
}

export type BravaisDensity = 'dense' | 'mid' | 'large'

/**
 * 三档封面密度。世界格 128 + 相机缩放 0.76 是 Folia 的真值（bravaisConstants: cellSize:128, gap:8,
 * 视口 ≥1100 时 camera scale .76），对应这里的「密」；「中」「大」是给大封面留的档位。
 */
export const BRAVAIS_DENSITY: Record<
  BravaisDensity,
  { tile: number; step: number; radius: number; baked: number; size: number; per: number; cache: number; bake: number }
> = {
  dense: { tile: 106, step: 130, radius: 9, baked: 164, size: 200, per: 128, cache: 600, bake: 44 },
  mid: { tile: 154, step: 192, radius: 14, baked: 252, size: 240, per: 72, cache: 470, bake: 44 },
  large: { tile: 220, step: 272, radius: 20, baked: 360, size: 340, per: 56, cache: 420, bake: 40 }
}

export const BRAVAIS_DENSITY_LABEL: Record<BravaisDensity, string> = {
  dense: '密',
  mid: '中',
  large: '大'
}

interface Props {
  level?: number
  scale?: number
  covers: BravaisItem[]
  /** 当前在放那首在 covers 里的下标，用来放大描边；-1 表示不在墙里 */
  currentIndex: number
  playing: boolean
  /** 无操作时的漂移速度（px/s），0 = 静止 */
  drift: number
  /** 封面密度：密 / 中 / 大，换档就地重排，不清空视口 */
  density: BravaisDensity
  onPick: (index: number) => void
  onToggle: () => void
}

/** 相机：Folia 的 3D 舞台真值是 perspective(1400px)，这里等价成「相机距墙 1400、焦距 1400」 */
const CAM_DIST = 1400
const FOCAL = 1400
/**
 * v2.10.129：基础俯角归零。
 * 上一版 -0.26rad 的俯角让整面墙往后倒，网格线全变成斜的，一眼看过去是「歪的墙」而不是
 * 「一面挂着封面的墙」。归零以后墙正对镜头，行列始终水平/垂直，纵深全靠逐卡的 translateZ
 * 和指针视差，立体感留着、斜的感觉没了。
 */
const BASE_PITCH = 0
/** 指针视差的最大偏转（rad）：只留很轻的一点，别把网格推斜 */
const YAW_RANGE = 0.075
const PITCH_RANGE = 0.022
/** 每张卡自己的 translateZ 幅度（px）与呼吸幅度 */
const CARD_Z = 58
const CARD_BREATH = 8
/**
 * v2.10.129：逐卡绕竖轴偏转（CARD_TURN）归零。
 * 那点偏转会按「离画面中心的横向距离」把每张卡朝镜头拧一下 —— 越靠边拧得越多，
 * 结果墙两边的卡全是斜的梯形。归零后每张卡都是正的方格，只按 Z 做大小差。
 */
const CARD_TURN = 0
/** 指针附近把卡「吸」向镜头的抬升半径（世界 px） */
const LIFT_RADIUS = 420
const LIFT_Z = 54

/**
 * v2.10.130：一张 128px 的软阴影贴图，全墙共用。
 * 逐卡画一次「模糊圆角黑块」比每帧为每张卡建阴影便宜得多 ——
 * 每张卡只是把这同一张贴图按卡的仿射矩阵缩放贴一次，成本 ≈ 一次 drawImage。
 */
let SHADOW_SPRITE: HTMLCanvasElement | null = null

function makeShadowSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const g = c.getContext('2d')
  if (!g) return c
  const pad = 20
  const box = 128 - pad * 2
  const r = box * 0.12
  const paint = (): void => {
    g.beginPath()
    g.moveTo(pad + r, pad)
    g.arcTo(pad + box, pad, pad + box, pad + box, r)
    g.arcTo(pad + box, pad + box, pad, pad + box, r)
    g.arcTo(pad, pad + box, pad, pad, r)
    g.arcTo(pad, pad, pad + box, pad, r)
    g.closePath()
    g.fillStyle = '#000'
    g.fill()
  }
  /* Chromium 支持 ctx.filter，直接用高斯模糊把边缘化开 */
  if (typeof g.filter === 'string') {
    g.filter = 'blur(11px)'
    paint()
    g.filter = 'none'
    g.globalAlpha = 0.55
    paint()
    g.globalAlpha = 1
  } else {
    paint()
  }
  return c
}

/**
 * Bravais 无尽磁贴墙（3D 版）。
 *
 * 和上一版的区别：每张卡都有自己的 translateZ，整面墙按「相机—透视」投影，
 * 四角各自算到屏幕，近大远小、远的往底色里退；指针移动会带相机偏转，
 * 指针附近那几块被吸向镜头，所以是逐卡立体 + 视差，而不是整面贴图倾斜。
 *
 * 画在 canvas 上（一块画布 = 整面墙），几千张封面也不会变成几千个 DOM。
 * 性能上做的几件事：
 *   1. 封面预烘焙成圆角贴图，每帧只 drawImage，不逐格 clip/stroke；
 *   2. 只画视锥内、且投影后仍有面积的格子，画不到的连算都不算；
 *   3. 逐格状态放 Float32Array 对象池，帧内零新建；
 *   4. 远处的暗化只在真需要时抬 globalAlpha，绝大多数格子保持 1；
 *   5. 处理不过来时自动收紧可见范围（不降分辨率、不降 dpr）。
 */
const BravaisWall = memo(function BravaisWall({
  level = 0,
  scale = 1,
  covers,
  currentIndex,
  playing,
  drift,
  density,
  onPick,
  onToggle
}: Props): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const quality = useRef({ level, scale })
  quality.current = { level, scale }
  const coversRef = useRef(covers)
  coversRef.current = covers
  const curRef = useRef(currentIndex)
  curRef.current = currentIndex
  const playRef = useRef(playing)
  playRef.current = playing
  const driftRef = useRef(drift)
  driftRef.current = drift
  const dendRef = useRef(density)
  dendRef.current = density
  const pickRef = useRef(onPick)
  pickRef.current = onPick
  const toggleRef = useRef(onToggle)
  toggleRef.current = onToggle

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return undefined
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return undefined

    let m = BRAVAIS_DENSITY[dendRef.current]
    let mKey: BravaisDensity = dendRef.current

    /** 平移量（px）与速度（px/s） */
    const st = {
      ox: 0,
      oy: 0,
      vx: 6,
      vy: 4,
      drag: false,
      lastX: 0,
      lastY: 0,
      moved: 0,
      hoverX: -1,
      hoverY: -1,
      /** v2.10.131：指针在墙上的时候不许自己漂 —— 否则想去点某张卡，墙一直在动 */
      hovering: false,
      lastTouch: 0
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    /** 相机（yaw/pitch 都做缓动，指针一动墙会跟着轻轻转） */
    const cam = { yaw: 0, pitch: BASE_PITCH, cosY: 1, sinY: 0, cosP: 1, sinP: 0 }

    /**
     * 封面缓存：全库几千首歌不可能全拉。
     * 只留「最近几帧真的在画面里」的那批，滚过去的连图带烘焙一起丢。
     */
    let frameNo = 0
    const usedFrame = new Map<string, number>()
    const tileCache = new Map<string, HTMLCanvasElement>()
    const imgCache = new Map<string, HTMLImageElement>()
    const evict = (url: string): void => {
      const img = imgCache.get(url)
      if (img) img.src = ''
      imgCache.delete(url)
      usedFrame.delete(url)
      tileCache.delete(url)
    }
    const trimCache = (): void => {
      if (imgCache.size <= m.cache) return
      const victims: string[] = []
      for (const [url, img] of imgCache) {
        if (img.complete && frameNo - (usedFrame.get(url) ?? -999) > 2) victims.push(url)
        if (imgCache.size - victims.length <= m.cache) break
      }
      for (const url of victims) evict(url)
    }
    const requestImg = (url: string): boolean => {
      if (imgCache.has(url)) return false
      const img = new Image()
      img.decoding = 'async'
      img.src = url
      imgCache.set(url, img)
      return true
    }

    const bakeTile = (url: string): HTMLCanvasElement | null => {
      const hit = tileCache.get(url)
      if (hit) return hit
      const img = imgCache.get(url)
      if (!img || !img.complete || !img.naturalWidth) return null
      const cv = document.createElement('canvas')
      cv.width = m.baked
      cv.height = m.baked
      const c2 = cv.getContext('2d')
      if (!c2) return null
      const side = Math.min(img.naturalWidth, img.naturalHeight)
      const sx = (img.naturalWidth - side) / 2
      const sy = (img.naturalHeight - side) / 2
      const r = (m.radius * m.baked) / m.tile
      c2.beginPath()
      c2.moveTo(r, 0)
      c2.arcTo(m.baked, 0, m.baked, m.baked, r)
      c2.arcTo(m.baked, m.baked, 0, m.baked, r)
      c2.arcTo(0, m.baked, 0, 0, r)
      c2.arcTo(0, 0, m.baked, 0, r)
      c2.closePath()
      c2.clip()
      c2.drawImage(img, sx, sy, side, side, 0, 0, m.baked, m.baked)
      /* v2.10.127：给每张卡烘一层「玻璃相片」质感 —— 上缘一道高光、四周一圈内阴影。
         烘进贴图里，画的时候仍然只有一次 drawImage，墙上几千张也不多花时间。 */
      const hi = c2.createLinearGradient(0, 0, 0, m.baked * 0.58)
      hi.addColorStop(0, 'rgba(255, 255, 255, 0.14)')
      hi.addColorStop(0.42, 'rgba(255, 255, 255, 0.03)')
      hi.addColorStop(1, 'rgba(255, 255, 255, 0)')
      c2.fillStyle = hi
      c2.fillRect(0, 0, m.baked, m.baked)
      const vg = c2.createRadialGradient(
        m.baked / 2,
        m.baked / 2,
        m.baked * 0.32,
        m.baked / 2,
        m.baked / 2,
        m.baked * 0.8
      )
      vg.addColorStop(0, 'rgba(0, 0, 0, 0)')
      vg.addColorStop(1, 'rgba(0, 0, 0, 0.32)')
      c2.fillStyle = vg
      c2.fillRect(0, 0, m.baked, m.baked)
      c2.strokeStyle = 'rgba(255, 255, 255, 0.07)'
      c2.lineWidth = 1
      c2.beginPath()
      c2.moveTo(r + 1, 1)
      c2.arcTo(m.baked - 1, 1, m.baked - 1, m.baked - 1, r)
      c2.arcTo(m.baked - 1, m.baked - 1, 1, m.baked - 1, r)
      c2.arcTo(1, m.baked - 1, 1, 1, r)
      c2.arcTo(1, 1, m.baked - 1, 1, r)
      c2.closePath()
      c2.stroke()
      tileCache.set(url, cv)
      return cv
    }

    /** 本帧缺图清单与烘焙预算 */
    let reqBudget = 0
    let bakeBudget = 0
    let bakedFrame = 0

    /** 投影：世界坐标（以画布中心为原点，墙在 z=0 平面）→ 屏幕 */
    const px = { x: 0, y: 0, k: 1, z: 0 }
    const project = (wx: number, wy: number, wz: number, cx: number, cy: number): void => {
      const zc = wz + CAM_DIST
      const x1 = wx * cam.cosY - zc * cam.sinY
      const z1 = wx * cam.sinY + zc * cam.cosY
      const y2 = wy * cam.cosP + z1 * cam.sinP
      const z2 = -wy * cam.sinP + z1 * cam.cosP
      if (z2 < 60) {
        px.z = -1
        return
      }
      const k = FOCAL / z2
      px.x = cx + x1 * k
      px.y = cy + y2 * k
      px.k = k
      px.z = z2
    }

    /** 逐格状态（Float32Array 池，帧内零新建） */
    const CAP = 900
    const cWX = new Float32Array(CAP)
    const cWY = new Float32Array(CAP)
    const cWZ = new Float32Array(CAP)
    const cIDX = new Int32Array(CAP)
    const cCX = new Float32Array(CAP)
    const cCY = new Float32Array(CAP)
    const cSZ = new Float32Array(CAP)
    /** 每格的仿射基（左上角 + 两条边），当前曲要重贴一次时直接复用，不重算投影 */
    const cAX = new Float32Array(CAP)
    const cAY = new Float32Array(CAP)
    const cBX = new Float32Array(CAP)
    const cBY = new Float32Array(CAP)
    const cX0 = new Float32Array(CAP)
    const cY0 = new Float32Array(CAP)
    /** 点击复用刚画好的仿射坐标和歌曲下标。 */
    let hitN = 0

    let raf = 0
    let prev = performance.now()
    const prof = { total: 0, n: 0 }
    /** 慢帧计数：连续撑不住就收紧可见范围（不降 dpr） */
    let slow = 0
    let reach = 1
    /** 边缘渐隐的渐变对象：尺寸不变就一直复用，别每帧新建 */
    let fadeW = 0
    let fadeH = 0
    let gradL: CanvasGradient | null = null
    let gradR: CanvasGradient | null = null
    let gradT: CanvasGradient | null = null
    let gradB: CanvasGradient | null = null
    /** v2.10.127：整面墙的斜向玻璃光 + 四周暗角，同样是尺寸不变就复用 */
    let sheenW = 0
    let sheenH = 0
    let sheenG: CanvasGradient | null = null
    let vigG: CanvasGradient | null = null
    /**
     * v2.10.128：散景光斑的贴图 —— 64px 白色径向，画的时候只 drawImage 缩放，
     * 不每帧建渐变。几颗极慢飘的柔光球给墙一点「空气里浮着光」的层次。
     */
    const orb = ((): HTMLCanvasElement | null => {
      const oc = document.createElement('canvas')
      oc.width = 64
      oc.height = 64
      const o2 = oc.getContext('2d')
      if (!o2) return null
      const g2 = o2.createRadialGradient(32, 32, 0, 32, 32, 32)
      g2.addColorStop(0, 'rgba(255, 255, 255, 1)')
      g2.addColorStop(0.42, 'rgba(255, 255, 255, 0.34)')
      g2.addColorStop(1, 'rgba(255, 255, 255, 0)')
      o2.fillStyle = g2
      o2.fillRect(0, 0, 64, 64)
      return oc
    })()

    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame)
      frameNo += 1
      const dt = Math.min(0.05, (now - prev) / 1000)
      prev = now
      const detail = quality.current.level
      bakeBudget = st.drag ? 8 : detail ? 12 : m.bake
      reqBudget = detail ? 8 : Math.min(20, m.per)

      const want = dendRef.current
      if (want !== mKey) {
        const nm = BRAVAIS_DENSITY[want]
        const k = nm.step / m.step
        st.ox *= k
        st.oy *= k
        st.vx *= k
        st.vy *= k
        m = nm
        mKey = want
        tileCache.clear()
      }

      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (!w || !h) return
      const dpr = Math.min((window.devicePixelRatio || 1) * quality.current.scale, 3)
      const pw = Math.round(w * dpr)
      const ph = Math.round(h * dpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }
      const t0 = performance.now()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = '#07070c'
      ctx.fillRect(0, 0, pw, ph)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = detail ? 'low' : 'medium'

      const list = coversRef.current
      const n = list.length
      if (!n) {
        if (canvas.dataset.cur) delete canvas.dataset.cur
        hitN = 0
        return
      }

      /* ---- 相机：指针偏转 + 缓动 ---- */
      const tyaw = st.hoverX >= 0 ? (st.hoverX / w - 0.5) * -YAW_RANGE : 0
      const tpitch = BASE_PITCH + (st.hoverY >= 0 ? (st.hoverY / h - 0.5) * -PITCH_RANGE : 0)
      const ease = Math.min(1, dt * 5.5)
      cam.yaw += (tyaw - cam.yaw) * ease
      cam.pitch += (tpitch - cam.pitch) * ease
      cam.cosY = Math.cos(cam.yaw)
      cam.sinY = Math.sin(cam.yaw)
      cam.cosP = Math.cos(cam.pitch)
      cam.sinP = Math.sin(cam.pitch)

      /* ---- 惯性 + 空闲漂移 ---- */
      if (!st.drag) {
        st.ox += st.vx * dt
        st.oy += st.vy * dt
        const decay = Math.pow(0.05, dt)
        st.vx *= decay
        st.vy *= decay
        if (Math.abs(st.vx) < 0.4 && Math.abs(st.vy) < 0.4) {
          st.vx = 0
          st.vy = 0
        }
        const idle = now - st.lastTouch
        /* v2.10.131：指针停在墙上时不漂移，滚轮/拖动一停就彻底静止，想点哪张就点哪张 */
        if (!reduce && idle > 2400 && !st.hovering) {
          const d = driftRef.current
          const k = Math.min(1, dt * 0.8)
          st.vx += (d * 0.62 - st.vx) * k
          /* v2.10.129：闲置漂移只走横向 —— 两个分量都在动就是斜着爬，看着别扭 */
          st.vy += (0 - st.vy) * k
        }
      }

      const gx = Math.floor(st.ox / m.step)
      const gy = Math.floor(st.oy / m.step)
      const fx = st.ox - gx * m.step
      const fy = st.oy - gy * m.step
      const cx = w / 2
      const cy = h / 2
      const half = m.tile / 2
      const curIdx = curRef.current
      if (curIdx >= 0 && list[curIdx]) requestImg(list[curIdx].url)

      const oxTxt = st.ox.toFixed(1)
      if (canvas.dataset.ox !== oxTxt) {
        canvas.dataset.ox = oxTxt
        canvas.dataset.oy = st.oy.toFixed(1)
        canvas.dataset.tiles = String(n)
      }
      if (canvas.dataset.density !== mKey) canvas.dataset.density = mKey
      if (canvas.dataset.tile !== String(m.tile)) canvas.dataset.tile = String(m.tile)

      /* 相机转了以后屏幕能看到的范围更大，所以向外多铺一圈 */
      const cols = Math.ceil(w / m.step) + 2
      const rows = Math.ceil(h / m.step) + 2
      const spanC = Math.round(cols * reach)
      const spanR = Math.round(rows * reach)

      /* 指针落在墙上的世界点（决定哪块被吸向镜头） */
      let hwx = -1e9
      let hwy = -1e9
      if (st.hoverX >= 0) {
        // 反投影太贵，这里用「屏幕坐标按 1/k 近似换算」——视差只需要一个够近的中心
        const zc = CAM_DIST
        hwx = (st.hoverX - cx) * (zc / FOCAL) + 0
        hwy = (st.hoverY - cy) * (zc / FOCAL) - 0
      }

      let cnt = 0
      let best = -1
      let bestD = Infinity
      hitN = 0
      let painted = 0
      bakedFrame = 0
      let alphaTouched = false

      for (let r = -spanR; r <= spanR; r++) {
        const wyBase = (r + 0) * m.step - fy + half - cy
        for (let c = -spanC; c <= spanC; c++) {
          const wc = gx + c
          const wr = gy + r
          const hsh = Math.imul(wc, 0x27d4eb2d) ^ Math.imul(wr, 0x165667b1)
          const idx = ((hsh % n) + n) % n
          const wxBase = c * m.step - fx + half - cx
          const wx = wxBase
          const wy = wyBase

          /* 每张卡自己的 translateZ：静态错落 + 缓慢呼吸 + 指针附近被吸向镜头 */
          const jit = ((hsh >>> 7) % 1000) / 1000 - 0.5
          let wz = jit * CARD_Z + Math.sin(now * 0.00055 + wc * 0.33 + wr * 0.17) * CARD_BREATH
          if (hwx > -1e8) {
            const dx = wx - hwx
            const dy = wy - hwy
            const d2 = dx * dx + dy * dy
            if (d2 < LIFT_RADIUS * LIFT_RADIUS) {
              const f = 1 - Math.sqrt(d2) / LIFT_RADIUS
              wz += LIFT_Z * f * f
            }
          }

          project(wx, wy, wz, cx, cy)
          if (px.z < 0) continue
          const s = m.tile * px.k
          if (s < 5) continue
          /* 视锥裁剪：投影中心离画布太远就不进队列 */
          const margin = s * 0.75
          if (px.x < -margin || px.x > w + margin || px.y < -margin || px.y > h + margin) continue

          if (cnt >= CAP) break
          cWX[cnt] = wx
          cWY[cnt] = wy
          cWZ[cnt] = wz
          cIDX[cnt] = idx
          if (curIdx >= 0 && list[curIdx] && px.x >= 0 && px.x <= w && px.y >= 0 && px.y <= h) {
            const d = (px.x - cx) ** 2 + (px.y - cy) ** 2
            if (d < bestD) { bestD = d; best = cnt }
          }
          cCX[cnt] = px.x
          cCY[cnt] = px.y
          cSZ[cnt] = s
          cnt++
        }
      }
      // The highlighted tile must refer to the current song for painting AND hit testing.
      if (best >= 0) cIDX[best] = curIdx
      else if (canvas.dataset.cur) delete canvas.dataset.cur
      const tTilesIn = performance.now()

      /* ---- 逐卡投影绘制：四角算一次，用仿射把贴图映射到那个梯形上 ---- */
      /* v2.10.130：光源跟着指针走（没有指针时落在画面上方偏中），
         每张卡的影子朝背光方向偏一小段，越靠近光源的卡抬得越高、影子越长。 */
      const lightX = st.hoverX >= 0 ? st.hoverX : w * 0.5
      const lightY = st.hoverY >= 0 ? st.hoverY : h * 0.34
      const liftReach = Math.min(w, h) * 0.62
      if (!SHADOW_SPRITE) SHADOW_SPRITE = makeShadowSprite()
      const shadowS = SHADOW_SPRITE
      const hs = half
      for (let i = 0; i < cnt; i++) {
        const wx = cWX[i]
        const wy = cWY[i]
        const wz = cWZ[i]
        const url = list[cIDX[i]].url
        const s = cSZ[i]
        const k = s / m.tile
        const pad = (m.tile - s) / 2

        let baked = tileCache.get(url) ?? null
        usedFrame.set(url, frameNo)
        if (!baked && bakeBudget > 0) {
          baked = bakeTile(url)
          if (baked) { bakeBudget -= 1; bakedFrame += 1 }
        }

        /* 这张卡自己的朝向：离画面中心越远越朝镜头转，上下再带一点俯仰 */
        const turn = Math.max(-0.46, Math.min(0.10, wx * CARD_TURN))
        const tilt = Math.max(-0.3, Math.min(0.08, wy * CARD_TURN * 0.62))
        const ct = Math.cos(turn)
        const stt = Math.sin(turn)
        const cti = Math.cos(tilt)
        const sti = Math.sin(tilt)

        /* 四个角各自投影（转过的卡四角不共面于墙，必须分角算） */
        const qx0 = wx - hs * ct
        const qzTop = wz + hs * stt - hs * sti
        const qyTop = wy - hs * cti
        project(qx0, qyTop, qzTop, cx, cy)
        if (px.z < 0) { cAX[i] = cAY[i] = 0; continue }
        const x0 = px.x
        const y0 = px.y
        const z0 = px.z
        project(wx + hs * ct, qyTop, wz - hs * stt - hs * sti, cx, cy)
        const ax = px.x - x0
        const ay = px.y - y0
        project(qx0, wy + hs * cti, wz + hs * stt + hs * sti, cx, cy)
        const bx = px.x - x0
        const by = px.y - y0
        /* 深度暗化：越远越往底色里退 */
        const dim = Math.min(1, Math.max(0, (z0 - CAM_DIST + 280) / 640))

        if (baked && ax * by - ay * bx > 1) {
          /* v2.10.130：先垫影子，再把卡贴上去 —— 影子从卡的四边溢出去一点，
             靠光影而不是几何角度把这一片读成「贴墙悬挂的一排相片」。 */
          if (shadowS) {
            const scx = x0 + (ax + bx) * 0.5
            const scy = y0 + (ay + by) * 0.5
            const vd = Math.hypot(scx - lightX, scy - lightY) || 1
            const near = Math.max(0, 1 - vd / liftReach)
            const len = 3 + near * 14
            const ox = ((scx - lightX) / vd) * len
            const oy = ((scy - lightY) / vd) * len + 2 + near * 3
            const sc = 1.015 + near * 0.05
            const tx = x0 + (ax + bx) * (1 - sc) * 0.5 + ox
            const ty = y0 + (ay + by) * (1 - sc) * 0.5 + oy
            const g2 = dpr / 128
            ctx.globalAlpha = Math.min(0.66, 0.34 - dim * 0.2 + near * 0.16)
            ctx.setTransform(
              ax * sc * g2,
              ay * sc * g2,
              bx * sc * g2,
              by * sc * g2,
              tx * dpr,
              ty * dpr
            )
            ctx.drawImage(shadowS, 0, 0)
            alphaTouched = true
          }
          if (dim > 0.02) {
            ctx.globalAlpha = 1 - dim * 0.36
            alphaTouched = true
          } else if (alphaTouched) {
            ctx.globalAlpha = 1
            alphaTouched = false
          }
          if (baked.width === m.baked) {
            const g = dpr / m.baked
            ctx.setTransform(ax * g, ay * g, bx * g, by * g, x0 * dpr, y0 * dpr)
            ctx.drawImage(baked, 0, 0)
          }
          painted++
        } else {
          if (alphaTouched) {
            ctx.globalAlpha = 1
            alphaTouched = false
          }
          const g = dpr / m.tile
          ctx.setTransform(ax * g, ay * g, bx * g, by * g, x0 * dpr, y0 * dpr)
          ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
          ctx.fillRect(0, 0, m.tile, m.tile)
          if (reqBudget > 0 && requestImg(url)) reqBudget -= 1
        }
        hitN = i + 1
        cAX[i] = ax
        cAY[i] = ay
        cBX[i] = bx
        cBY[i] = by
        cX0[i] = x0
        cY0[i] = y0
        void s
        void k
        void pad
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1

      /* ---- 当前播放那一张：钉在视野正中（贴当前封面 + 描一圈白边 + 播放三竖条） ---- */
      if (curIdx >= 0 && list[curIdx]) {
        if (best >= 0 && best < hitN && cAX[best] !== 0) {
          const url = list[curIdx].url
          const baked = tileCache.get(url) ?? bakeTile(url)
          const ax = cAX[best]
          const ay = cAY[best]
          const bx = cBX[best]
          const by = cBY[best]
          const x0 = cX0[best]
          const y0 = cY0[best]
          /* v2.10.127：当前这张后面垫一团柔光，它才从墙里「浮」出来（一圈白边之外的第二层强调） */
          const gcx = (x0 + (ax + bx) * 0.5) * dpr
          const gcy = (y0 + (ay + by) * 0.5) * dpr
          const gr = Math.max(Math.hypot(ax, ay), Math.hypot(bx, by), 8) * dpr * 1.55
          const halo = ctx.createRadialGradient(gcx, gcy, gr * 0.08, gcx, gcy, gr)
          halo.addColorStop(0, 'rgba(255, 255, 255, 0.17)')
          halo.addColorStop(0.42, 'rgba(255, 255, 255, 0.055)')
          halo.addColorStop(1, 'rgba(255, 255, 255, 0)')
          ctx.globalCompositeOperation = 'lighter'
          ctx.fillStyle = halo
          ctx.fillRect(gcx - gr, gcy - gr, gr * 2, gr * 2)
          ctx.globalCompositeOperation = 'source-over'
          ctx.globalAlpha = 1
          if (baked && ax * by - ay * bx > 1) {
            const g = dpr / m.baked
            ctx.setTransform(ax * g, ay * g, bx * g, by * g, x0 * dpr, y0 * dpr)
            ctx.drawImage(baked, 0, 0)
            ctx.setTransform(1, 0, 0, 1, 0, 0)
          }
          ctx.save()
          const k = dpr / m.tile
          ctx.setTransform(ax*k, ay*k, bx*k, by*k, x0*dpr, y0*dpr)
          ctx.beginPath()
          ctx.roundRect(-2, -2, m.tile + 4, m.tile + 4, m.radius + 2)
          ctx.strokeStyle = 'rgba(255, 227, 180, .92)'
          ctx.lineWidth = 1.5
          ctx.stroke()
          ctx.restore()
          if (playRef.current) {
            const bk = Math.min(1.2, cSZ[best] / m.tile)
            const bxS = (x0 + bx + 12 * bk) * dpr
            const byS = (y0 + by - 23 * bk) * dpr
            ctx.fillStyle = 'rgba(12, 13, 20, .7)'
            ctx.beginPath()
            ctx.roundRect(bxS - 5*bk*dpr, byS - 5*bk*dpr, 31*bk*dpr, 21*bk*dpr, 6*bk*dpr)
            ctx.fill()
            const tsec = now / 1000
            for (let b = 0; b < 3; b++) {
              const bh = (5 + Math.abs(Math.sin(tsec * 2.1 + b * 1.4)) * 8) * bk
              ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
              ctx.fillRect(
                bxS + b * 6 * bk * dpr,
                byS + (12 * bk - bh) * dpr,
                2.6 * bk * dpr,
                bh * dpr
              )
            }
          }
          canvas.dataset.cur = `${Math.round(cCX[best])},${Math.round(cCY[best])}`
        }
      }

      const tTiles = performance.now()

      /* ---- v2.10.128：墙面光效换成「顶部天光 + 指针聚光 + 几颗散景光斑 + 呼吸暗角」----
         上一版是一条 45° 斜切的白光，横穿整面墙，看着像贴了块玻璃布，所以撤掉。
         现在三件事各管一段：
           1. 顶部天光 —— 从上往下压的柔和白光，像展厅顶灯打下来（竖直方向，不斜）；
           2. 指针聚光 —— 跟着鼠标走的一小团，鼠标停在哪，那一片就被照亮；
           3. 散景光斑 —— 几颗极慢飘的柔光球，空气里浮着光的感觉；
           4. 暗角 —— 缓慢呼吸 ±14%，墙不静止。
        所有渐变按画布尺寸缓存，光斑用 64px 贴图放大，每帧只有几次 fillRect 和 5 次 drawImage。 */
      if (pw !== sheenW || ph !== sheenH) {
        sheenW = pw
        sheenH = ph
        sheenG = ctx.createLinearGradient(0, 0, 0, ph * 0.68)
        sheenG.addColorStop(0, 'rgba(255, 255, 255, 0.075)')
        sheenG.addColorStop(0.32, 'rgba(255, 255, 255, 0.026)')
        sheenG.addColorStop(1, 'rgba(255, 255, 255, 0)')
        vigG = ctx.createRadialGradient(
          pw * 0.5,
          ph * 0.46,
          Math.min(pw, ph) * 0.24,
          pw * 0.5,
          ph * 0.5,
          Math.max(pw, ph) * 0.72
        )
        vigG.addColorStop(0, 'rgba(0, 0, 0, 0)')
        vigG.addColorStop(0.62, 'rgba(0, 0, 0, 0.1)')
        vigG.addColorStop(1, 'rgba(3, 3, 8, 0.44)')
      }

      ctx.globalCompositeOperation = 'lighter'
      if (sheenG) {
        ctx.fillStyle = sheenG
        ctx.fillRect(0, 0, pw, ph)
      }
      /* 指针聚光：没有指针时落在画面偏上的位置，墙也有「主光」 */
      const lx = (st.hoverX >= 0 ? st.hoverX : w * 0.5) * dpr
      const ly = (st.hoverY >= 0 ? st.hoverY : h * 0.42) * dpr
      const lr = Math.min(pw, ph) * 0.44
      const spot = ctx.createRadialGradient(lx, ly, lr * 0.04, lx, ly, lr)
      spot.addColorStop(0, 'rgba(255, 255, 255, 0.115)')
      spot.addColorStop(0.38, 'rgba(255, 255, 255, 0.038)')
      spot.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = spot
      ctx.fillRect(lx - lr, ly - lr, lr * 2, lr * 2)
      /* 散景光斑 */
      if (orb && detail < 2) {
        const ts = now / 1000
        const base = Math.min(pw, ph)
        for (let o = 0; o < (detail ? 2 : 5); o++) {
          const ph2 = o * 1.7
          const oxp = (0.16 + 0.17 * o + Math.sin(ts * 0.11 + ph2) * 0.055) * pw
          const oyp = (0.26 + 0.12 * (o % 3) + Math.cos(ts * 0.09 + ph2) * 0.07) * ph
          const or = (0.13 + 0.05 * (o % 3)) * base
          ctx.globalAlpha = 0.075 + 0.03 * Math.sin(ts * 0.29 + ph2)
          ctx.drawImage(orb, oxp - or, oyp - or, or * 2, or * 2)
        }
        ctx.globalAlpha = 1
      }
      ctx.globalCompositeOperation = 'source-over'
      if (vigG) {
        ctx.globalAlpha = 0.86 + Math.sin(now / 2600) * 0.14
        ctx.fillStyle = vigG
        ctx.fillRect(0, 0, pw, ph)
        ctx.globalAlpha = 1
      }

      /* ---- 边缘渐隐：被画布边切半的卡直接没入底色，整面墙才像是一直延伸出去 ---- */
      if (pw !== fadeW || ph !== fadeH) {
        fadeW = pw
        fadeH = ph
        const bg = 'rgba(7, 7, 12, 1)'
        const clear = 'rgba(7, 7, 12, 0)'
        gradL = ctx.createLinearGradient(0, 0, pw * 0.09, 0)
        gradL.addColorStop(0, bg)
        gradL.addColorStop(1, clear)
        gradR = ctx.createLinearGradient(pw * 0.91, 0, pw, 0)
        gradR.addColorStop(0, clear)
        gradR.addColorStop(1, bg)
        gradT = ctx.createLinearGradient(0, 0, 0, ph * 0.12)
        gradT.addColorStop(0, bg)
        gradT.addColorStop(1, clear)
        gradB = ctx.createLinearGradient(0, ph * 0.84, 0, ph)
        gradB.addColorStop(0, clear)
        gradB.addColorStop(1, bg)
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      if (gradL) {
        ctx.fillStyle = gradL
        ctx.fillRect(0, 0, pw * 0.09, ph)
      }
      if (gradR) {
        ctx.fillStyle = gradR
        ctx.fillRect(pw * 0.91, 0, pw * 0.09, ph)
      }
      if (gradT) {
        ctx.fillStyle = gradT
        ctx.fillRect(0, 0, pw, ph * 0.12)
      }
      if (gradB) {
        ctx.fillStyle = gradB
        ctx.fillRect(0, ph * 0.84, pw, ph * 0.16)
      }
      prof.total += performance.now() - t0
      prof.n += 1
      /* 撑不住就收紧可见范围（少铺两圈），撑得住再放回来 */
      if (prof.n >= 20) {
        const avg = prof.total / prof.n
        if (avg > 21 && reach > 0.7) {
          slow += 1
          if (slow >= 2) {
            reach = Math.max(0.7, reach - 0.1)
            slow = 0
          }
        } else if (avg < 12 && reach < 1) {
          reach = Math.min(1, reach + 0.1)
          slow = 0
        } else {
          slow = 0
        }
        canvas.dataset.prof = 'js=' + avg.toFixed(2) + ' n=' + String(cnt) + ' reach=' + reach.toFixed(2)
        prof.total = 0
        prof.n = 0
      }

      const loadTxt = `${painted}/${cnt}`
      if (canvas.dataset.loaded !== loadTxt) canvas.dataset.loaded = loadTxt
      if (st.drag && canvas.dataset.baked !== String(bakedFrame)) canvas.dataset.baked = String(bakedFrame)


      trimCache()
    }
    raf = requestAnimationFrame(frame)

    /* ---------------- 交互 ---------------- */
    const pos = (e: PointerEvent): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    /** 点选：按上一帧算出来的卡片屏幕位置命中，而不是按平面网格换算（3D 下必须这样才对得上） */
    const pickAt = (x: number, y: number): number => {
      for (let i = hitN - 1; i >= 0; i--) {
        const det = cAX[i] * cBY[i] - cAY[i] * cBX[i]
        if (det <= 1) continue
        const dx = x - cX0[i], dy = y - cY0[i]
        const u = (dx * cBY[i] - dy * cBX[i]) / det
        const v = (dy * cAX[i] - dx * cAY[i]) / det
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) return cIDX[i]
      }
      return -1
    }
    const onDown = (e: PointerEvent): void => {
      if (e.button !== 0 || !e.isPrimary) return
      st.drag = true
      st.moved = 0
      st.lastX = e.clientX
      st.lastY = e.clientY
      st.vx = 0
      st.vy = 0
      st.lastTouch = performance.now()
      canvas.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent): void => {
      const p = pos(e)
      st.hoverX = p.x
      st.hoverY = p.y
      st.hovering = true
      /* 指针在墙上就刷新空闲计时，移开之后才开始数 2400ms */
      st.lastTouch = performance.now()
      if (!st.drag) {
        canvas.style.cursor = 'grab'
        return
      }
      canvas.style.cursor = 'grabbing'
      const dx = e.clientX - st.lastX
      const dy = e.clientY - st.lastY
      st.lastX = e.clientX
      st.lastY = e.clientY
      st.ox += dx
      st.oy += dy
      st.moved += Math.abs(dx) + Math.abs(dy)
      st.vx = dx * 42
      st.vy = dy * 42
      st.lastTouch = performance.now()
    }
    const onUp = (e: PointerEvent): void => {
      if (!st.drag || !e.isPrimary) return
      st.drag = false
      canvas.style.cursor = 'grab'
      st.lastTouch = performance.now()
      if (Math.hypot(st.vx, st.vy) > 1600) {
        st.vx = Math.sign(st.vx) * 1600
        st.vy = Math.sign(st.vy) * 1600
      }
      if (e.type === 'pointercancel' || st.moved > 6 || Math.hypot(e.clientX - st.lastX, e.clientY - st.lastY) > 6) return
      const p = pos(e)
      const idx = pickAt(p.x, p.y)
      if (idx < 0 || !coversRef.current.length) return
      if (idx === curRef.current) toggleRef.current()
      else pickRef.current(idx)
    }
    const onLeave = (): void => {
      st.hoverX = -1
      st.hoverY = -1
    }
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      /* v2.10.131：自然滚动 —— 滚轮不再直接把画布瞬移一段，改成给墙一个冲量，
         之后按帧衰减滑到位（和拖完甩出去用的是同一条惯性曲线），滚轮才跟手。 */
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1
      /* 触控板双指捏合缩放会带 ctrlKey，那条要压一压，不然一格飞出去半面墙 */
      const boost = e.ctrlKey ? 0.3 : 1
      const k = 4.2 * boost * unit
      st.vx -= e.deltaX * k
      st.vy -= e.deltaY * k
      const cap = 1600
      st.vx = Math.max(-cap, Math.min(cap, st.vx))
      st.vy = Math.max(-cap, Math.min(cap, st.vy))
      st.lastTouch = performance.now()
    }
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('wheel', onWheel, { passive: false })

    /**
     * 后台预热磁盘缓存：按 ~27 张/秒 把整个曲库的封面过一遍，
     * 请求打到主进程封面代理，代理写进 userData\cover-cache，下次进墙基本秒开。
     */
    let warmIdx = 0
    let warmBusy = false
    const WARM_LIMIT = 900
    const warmTick = (): void => {
      if (warmBusy || quality.current.level > 0 || document.hidden) return
      const list = coversRef.current
      if (warmIdx >= Math.min(list.length, WARM_LIMIT)) return
      if (st.drag || performance.now() - st.lastTouch < 600) return
      warmBusy = true
      const batch: string[] = []
      for (let k = 0; k < 3 && warmIdx < Math.min(list.length, WARM_LIMIT); k++, warmIdx++) {
        if (!imgCache.has(list[warmIdx].url)) batch.push(list[warmIdx].url)
      }
      void Promise.all(
        batch.map((url) =>
          fetch(url)
            .then((r) => r.arrayBuffer())
            .catch(() => undefined)
        )
      ).then(() => {
        warmBusy = false
      })
    }
    const warmTimer = setInterval(warmTick, 300)

    return () => {
      clearInterval(warmTimer)
      cancelAnimationFrame(raf)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [])

  return <canvas ref={canvasRef} className="imm-brava" aria-hidden="true" />
})

export default BravaisWall
