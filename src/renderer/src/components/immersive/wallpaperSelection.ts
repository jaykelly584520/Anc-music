type Entry = { id: string; file: string | null; absFile: string | null }
type Library<T extends Entry> = { currentId: string | null; desktopFile: string | null; items: T[] }

function pathKey(file: string | null): string {
  return file?.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase() ?? ''
}

/** Match both workshop entries and local projects. Many unrelated scenes all use 'scene.pkg'. */
export function desktopWallpaper<T extends Entry>(library: Library<T> | null): T | undefined {
  if (!library) return undefined
  const { currentId, items } = library
  const current = currentId && items.find(item => item.id === currentId)
  if (current) return current
  const target = pathKey(library.desktopFile)
  if (!target) return undefined
  const exact = items.find(item => pathKey(item.absFile) === target)
  if (exact) return exact
  const matches = items.filter(item => {
    const relative = pathKey(item.file)
    return relative && (target === relative || target.endsWith('/' + relative))
  })
  return matches.length === 1 ? matches[0] : undefined
}
