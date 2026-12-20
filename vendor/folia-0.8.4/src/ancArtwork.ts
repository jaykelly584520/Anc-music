// Anc-music, 2026-12-20. Only visualizer artwork uses this private database.
// A folder of songs, an account or a Folia library is never opened here.
let artwork: Promise<IDBDatabase> | undefined
function openArtStore() {
  if (!artwork) {
    artwork = new Promise<IDBDatabase>((resolve,reject) => {
      const request = indexedDB.open('anc-effect-artwork', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('images')
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); artwork = undefined }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('特效图片库正在被占用'))
    })
    artwork.catch(() => { artwork = undefined })
  }
  return artwork
}

async function access<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest) {
  const db = await openArtStore()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('images', mode)
    const request = run(tx.objectStore('images'))
    tx.oncomplete = () => resolve(request.result ?? null)
    tx.onabort = () => reject(tx.error ?? request.error)
  })
}
export const getFromCache = <T,>(k: string) => access<T | null>('readonly', store => store.get(k))
export const removeFromCache = (k: string) => access<void>('readwrite', store => store.delete(k))
export const saveToCache = (k: string, value: unknown) => access<void>('readwrite', store => store.put(value, k))
