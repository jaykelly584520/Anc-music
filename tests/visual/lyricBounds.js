// Test rendered words after CSS, animation, display scaling and the preview's own transform.
export function checkLyricBounds(stage, key, bounds, issues) {
  if (!stage || !['tilt', 'cadenza'].includes(key)) return
  const clipped = r => r.width < 1 || r.height < 1 || r.left < bounds.left - 1 || r.right > bounds.right + 1 ||
    r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1
  if (key === 'tilt') {
    const groups = [...stage.querySelectorAll('[data-tilt-lines]')].filter(node => Number(getComputedStyle(node).opacity) > 0.08)
    if (groups.length !== 1) issues.push('tilt visible groups ' + groups.length)
    for (const group of groups) {
      const box = group.getBoundingClientRect()
      if (clipped(box) || Math.abs((box.left + box.right - bounds.left - bounds.right) / 2) > 2)
        issues.push('tilt group shifted ' + JSON.stringify(box))
      if ([...group.querySelectorAll('span')].some(glyph =>
        glyph.textContent.trim() && Number(getComputedStyle(glyph).opacity) > 0.65 && clipped(glyph.getBoundingClientRect())))
        issues.push('tilt glyph clipped')
    }
    return
  }
  const words = [...stage.querySelectorAll('[data-cadenza-word]')].filter(word =>
    word.textContent.trim() && Number(getComputedStyle(word).opacity) > 0.2)
  if (!words.length) issues.push('no visible words')
  const boxes = words.map(word => word.getBoundingClientRect())
  boxes.forEach((box, i) => {
    if (clipped(box)) issues.push('cadenza clipped ' + i)
    for (let j = 0; j < i; j++) {
      const other = boxes[j]
      if (Math.min(box.right,other.right) - Math.max(box.left,other.left) > 1 &&
          Math.min(box.bottom,other.bottom) - Math.max(box.top,other.top) > 1)
        issues.push('cadenza overlap ' + i + ' / ' + j)
    }
  })
}
