import { useEffect } from 'react'
import { useVisualizerAssetStore as assets } from '../../../vendor/folia-0.8.4/src/stores/useVisualizerAssetStore'
import { getCustomCappellaAvatar } from '../../../vendor/folia-0.8.4/src/services/cappellaAvatarPack'
import { getCustomCappellaEmojiPack } from '../../../vendor/folia-0.8.4/src/services/cappellaEmojiPack'
import { getMonetPortraitImage } from '../../../vendor/folia-0.8.4/src/services/monetPortraitImage'
import { getMonetBackgroundImage } from '../../../vendor/folia-0.8.4/src/services/monetBackgroundImage'

const sources = [
  ['CappellaAvatarPack', 'cappellaCustomAvatarImages', getCustomCappellaAvatar, true],
  ['CappellaEmojiPack', 'cappellaCustomEmojiImages', getCustomCappellaEmojiPack, true],
  ['MonetPortraitImage', 'monetPortraitImage', getMonetPortraitImage, false],
  ['MonetBackgroundImage', 'monetBackgroundImage', getMonetBackgroundImage, false]
]
let loading
function load() {
  if (!loading) loading = Promise.all(sources.map(async ([name, , read, many]) => {
    const key = 'stored' + name
    const original = assets.getState()[key]
    try {
      const result = await read()
      if (assets.getState()[key] === original) assets.setState({ [key]: result ?? (many ? [] : null) })
    } catch (error) {
      console.warn('读取歌词特效图片失败', name, error)
    } finally {
      assets.setState({ ['isLoading' + name.replace('Cappella', 'CappellaCustom')]: false })
    }
  }))
}

// Keep handles alive only while the lyric page is open. A preview swaps its renderer
// without destroying this owner or reading a second copy from IndexedDB.
export function useArtworkOwner() {
  useEffect(() => {
    load()
    const bindings = sources.map(([name, key, , many]) => {
      let current, urls = []
      function update() {
        const incoming = assets.getState()['stored' + name]
        if (incoming === current) return
        current = incoming
        const next = (many ? current : [current]).filter(i => i?.blob instanceof Blob)
          .map(({ id, name, blob }) => ({ id, name, url: URL.createObjectURL(blob) }))
        const old = urls
        urls = next
        assets.setState({ [key]: many ? next : (next[0] ?? null) })
        for (const previous of old) URL.revokeObjectURL(previous.url)
      }
      update()
      const off = assets.subscribe(update)
      return () => {
        off()
        for (const item of urls) URL.revokeObjectURL(item.url)
        assets.setState({ [key]: many ? [] : null })
      }
    })
    return () => bindings.forEach(off => off())
  }, [])
}

export function useStageArt() {
  const cappellaCustomAvatarImages = assets(s => s.cappellaCustomAvatarImages)
  const cappellaCustomEmojiImages = assets(s => s.cappellaCustomEmojiImages)
  const monetPortraitImage = assets(s => s.monetPortraitImage)
  const monetBackgroundImage = assets(s => s.monetBackgroundImage)
  return { cappellaCustomAvatarImages, cappellaCustomEmojiImages, monetPortraitImage, monetBackgroundImage }
}
