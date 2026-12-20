// Pixel checks at fixed instants in tests/visual/lyrics.jsx.
// These are fixture bounds, not a universal measure of readability.
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { PNG } = require('pngjs')
const assert = require('node:assert/strict')

const folder = process.argv[2]
const markers = process.argv[3] || folder
const street = process.argv[4]
assert.match(markers || '', /^switch-[a-z0-9-]+$/)
assert.match(folder || '', /^switch-[a-z0-9-]+$/)
function detail(file, left, top, right, bottom, source = folder) {
  const png = PNG.sync.read(readFileSync(join('.tmp', 'lyric-screens', source, file + '.png')))
  assert.equal(png.width, 1120)
  assert.equal(png.height, 696)
  const luma = []
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const i = (y * png.width + x) * 4
      luma.push(Math.round(.2126 * png.data[i] + .7152 * png.data[i+1] + .0722 * png.data[i+2]))
    }
  }
  luma.sort((a, b) => a-b)
  const quantile = q => luma[Math.floor(luma.length * q)]
  return {
    dark: luma.filter(v => v < 50).length / luma.length,
    low: quantile(.1),
    high: quantile(.9)
  }
}

// At 26.2 s only the first letter of 'as' has lit up. The ink may be
// reversed, so sample the letter, counter and a narrow band of background.
const ink = detail('metaphor-english', 455, 295, 566, 435)
const spot = detail('lumiere-mixed', 420, 264, 478, 333)
// Explicitly pick two marker arrangements and a hollow golden frame. A
// different seed may put solid tiles or plain sky in these rectangles.
const markerHan = detail('hanabi-markerhan', 443, 223, 572, 267, markers)
const markerLatin = detail('hanabi-markerlatin', 663, 355, 779, 382, markers)
const hollow = detail('hanabi-hollow', 486, 413, 530, 563, markers)
if (street) {
  assert.match(street, /^switch-[a-z0-9-]+$/)
  // Fixed night and weather, since the default street changes with local time.
  const sign=detail('machi-kowloon',626,338,821,478,street)
  console.log({sign})
  assert(sign.high >= 165 && sign.high - sign.low >= 110, 'Inclined storefront was painted as an outline')
}
console.log({ink, spot, markerHan, markerLatin, hollow})
assert(hollow.high >= 185 && hollow.high - hollow.low >= 125, 'Letters lost inside hollow frame')
for (const marker of [markerHan, markerLatin]) {
  assert(marker.high >= 185 && marker.high - marker.low >= 110, 'Letters lost above the highlight stripe')
}
assert(ink.dark >= .08 && ink.dark <= .55 && ink.high - ink.low > 130, 'Ink detail lost')
assert(spot.high >= 175 && spot.high - spot.low >= 90, 'Letters lost in the beam')
