import test from 'node:test'
import assert from 'node:assert/strict'
import { artworkFrame, visibleFraction } from '../vendor/folia-0.8.4/src/components/visualizer/backgrounds/nomand/ancFrame.ts'
import { getPaperTextureOverscan, getLensDistortionOverscan } from '../vendor/folia-0.8.4/src/components/visualizer/backgrounds/nomand/nomandShaderAdjustments.ts'
import { backgroundUrl } from '../src/renderer/src/backgroundUrl.ts'
import { desktopWallpaper } from '../src/renderer/src/components/immersive/wallpaperSelection.ts'

test('desktop wallpaper uses the active project and never the first arbitrary scene.pkg', () => {
  const items = ['a', 'b'].map(id => ({id, file:'scene.pkg',absFile:'D:/Projects/'+id+'/scene.pkg'}))
  const library={currentId:null,desktopFile:'d:\\projects\\B\\SCENE.PKG',items}
  assert.equal(desktopWallpaper(library),items[1])
  assert.equal(desktopWallpaper({...library,currentId:'a'}),items[0])
  assert.equal(desktopWallpaper({...library,desktopFile:'X:/other/scene.pkg'}),undefined)
  assert.equal(desktopWallpaper({...library,desktopFile:'scene.pkg'}),undefined)
  assert.equal(desktopWallpaper({...library,desktopFile:'X:/notscene.pkg',items:items.slice(0,1)}),undefined)
  assert.equal(desktopWallpaper({...library,desktopFile:null,currentId:'b'}),items[1])
  assert.equal(desktopWallpaper(null),undefined)
})

test('full art keeps square, portrait and panoramic sleeves centered without stretching on mixed DPI displays', () => {
  const windows = [[1600,900],[1281,741],[800,800],[580,960],[3440,1440],[7680,4320],[7680,1024],[112,66]]
  for (const [w,h] of windows) for (const [iw,ih] of [[320,500],[700,700],[1800,620]]) {
    for (const density of [1,1.25,1.5,2,3]) {
      const f = artworkFrame(w,h,iw,ih,density,0.99)
      assert.ok(f.x >= 0 && f.y >= 0 && f.x+f.iw <= f.w && f.y+f.ih <= f.h)
      assert.ok(Math.abs(2*f.x+f.iw-f.w)<=1 && Math.abs(2*f.y+f.ih-f.h)<=1)
      assert.ok(Math.abs(f.iw*ih-f.ih*iw)<=(ih+iw)*0.5+1)
      assert.ok(f.w*f.h<=2560*1440 && f.w<=4096 && f.h<=4096)
    }
  }
})

test('zero, collapsed and invalid frame dimensions do not allocate a texture', () => {
  for(const n of [0,-1,NaN,Infinity]){
    for(let i=0;i<6;i++){
      const args=[1920,1080,700,700,1,1]
      args[i]=n
      assert.equal(artworkFrame(...args),null)
    }
  }
})

test('paper and lens cover composition leaves the fixed shader overscan outside the original art', () => {
  for(let i=-10;i<=10;i++) for(let j=0;j<=10;j++){
    const bulge=i/10, spread=j/10
    for(const [kind,over] of [['paper-texture',getPaperTextureOverscan(Math.abs(bulge),spread)],['lens-distortion',getLensDistortionOverscan(bulge,spread)]]){
      const fraction=visibleFraction(kind,over,bulge)
      assert.ok(fraction>0 && fraction*over<=1)
      if(kind==='lens-distortion' && bulge>0){
        assert.ok(fraction< Math.tan(bulge*1.4/over)/Math.tan(bulge*1.4))
      }
    }
  }
  for(const kind of ['dithering','ascii','halftone-dots','fluted-glass']){
    assert.ok(visibleFraction(kind,1,0)>.9 && visibleFraction(kind,1,0)<1)
  }
})

test('embedded backgrounds only accept valid web addresses and preserve fragments', () => {
  assert.equal(backgroundUrl(' https://EXAMPLE.org/room?id=1#player  '),'https://example.org/room?id=1#player')
  assert.equal(backgroundUrl('http://127.0.0.1:4321/'), 'http://127.0.0.1:4321/')
  for(const value of [false,{},null,42,'','https://','https://a:b@example.org/','/local','file:///album','data:,abc','https://exa\nmple.org']){
    assert.equal(backgroundUrl(value),null)
  }
})
