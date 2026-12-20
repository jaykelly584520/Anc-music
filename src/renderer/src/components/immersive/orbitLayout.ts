/** 把整句当作已排好版的字块。椭圆运动只交给光点，避免两端的投影把字压到一起。 */
export function orbitLayout(
  width: number, height: number, textWidth: number, textHeight: number,
  tilt: number, positionX: number, positionY: number
) {
  const w = Math.max(1, width * .94)
  const h = Math.max(1, height * .92)
  const x = Math.max(1, textWidth)
  const y = Math.max(1, textHeight)
  const preferred = Math.min(60, Math.max(0, tilt))
  const bounds = (angle: number) => {
    const r = angle * Math.PI / 180
    return { dx: x * Math.cos(r) + y * Math.sin(r), dy: y * Math.cos(r) + x * Math.sin(r) }
  }
  // 长句优先收小角度，极长句才整体缩小。位移设置也不能把字推出画面。
  let angle = preferred
  let { dx, dy } = bounds(angle)
  while (angle > 0 && (dy > h || dx > w)) {
    angle = Math.max(0, angle - 1)
    ;({ dx, dy } = bounds(angle))
  }
  const scale = Math.min(1, w / dx, h / dy)
  const offset = (pct: number, full: number, used: number) => {
    const limit = Math.max(0, (full - used * scale) / 2)
    return Math.min(limit, Math.max(-limit, pct * full / 100))
  }
  return { angle, scale, x: offset(positionX, w, dx), y: offset(positionY, h, dy) }
}
