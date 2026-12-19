// Item photos live in IndexedDB (browser storage is too small to keep them with
// the rest of the data). With cloud sync they are uploaded to file storage.
import { useEffect, useState } from 'react'

const DB = 'sinimart-images',
  OS = 'img'
let dbp = null
function idb() {
  if (!dbp)
    dbp = new Promise((res, rej) => {
      try {
        const r = indexedDB.open(DB, 1)
        r.onupgradeneeded = () => r.result.createObjectStore(OS)
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      } catch (e) {
        rej(e)
      }
    })
  return dbp
}
const cache = new Map()
const subs = new Set()
export async function getImage(key) {
  if (!key) return null
  if (cache.has(key)) return cache.get(key)
  try {
    const d = await idb()
    const v = await new Promise((res, rej) => {
      const q = d.transaction(OS).objectStore(OS).get(key)
      q.onsuccess = () => res(q.result || null)
      q.onerror = () => rej(q.error)
    })
    cache.set(key, v)
    return v
  } catch {
    return null
  }
}
export async function putImage(key, dataUrl) {
  cache.set(key, dataUrl)
  subs.forEach((f) => f(key))
  try {
    const d = await idb()
    await new Promise((res, rej) => {
      const t = d.transaction(OS, 'readwrite')
      t.objectStore(OS).put(dataUrl, key)
      t.oncomplete = res
      t.onerror = () => rej(t.error)
    })
  } catch {
    /* memory only */
  }
}
export async function deleteImage(key) {
  cache.delete(key)
  subs.forEach((f) => f(key))
  try {
    const d = await idb()
    d.transaction(OS, 'readwrite').objectStore(OS).delete(key)
  } catch {
    /* ignore */
  }
}
export function useImage(key) {
  const [url, setUrl] = useState(() => (key ? cache.get(key) || null : null))
  useEffect(() => {
    let alive = true
    if (!key) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the picture was taken off the item
      setUrl(null)
      return
    }
    getImage(key).then((v) => alive && setUrl(v))
    const f = (k) => {
      if (k === key) getImage(key).then((v) => alive && setUrl(v))
    }
    subs.add(f)
    return () => {
      alive = false
      subs.delete(f)
    }
  }, [key])
  return url
}
// Open a picture the same way on every browser. An <img> turns a phone photo the right way up by itself everywhere, and it
// opens what the phone's own browser opens (iPhone photos included). The other way, createImageBitmap with its rotation
// option, is refused by iPhones before iOS 17: every photo then failed with "Could not read that photo".
// Returns { source, width, height, close }: draw `source`, then call close().
export async function decodePhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await new Promise((res, rej) => {
      img.onload = res
      img.onerror = () => rej(new Error('not a picture this browser can open'))
    })
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
  } catch {
    URL.revokeObjectURL(url)
  }
  let bmp
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    bmp = await createImageBitmap(file)
  }
  return {
    source: bmp,
    width: bmp.width,
    height: bmp.height,
    close: () => {
      try {
        bmp.close()
      } catch {
        /* */
      }
    },
  }
}

// Resize a photo to a small square for tiles: WebP (≈6–12 KB), or JPEG where the browser can't write WebP
export async function photoToDataUrl(file, size = 320) {
  const pic = await decodePhoto(file)
  try {
    const s = Math.min(pic.width, pic.height)
    const c = document.createElement('canvas')
    c.width = size
    c.height = size
    c.getContext('2d').drawImage(pic.source, (pic.width - s) / 2, (pic.height - s) / 2, s, s, 0, 0, size, size)
    const webp = c.toDataURL('image/webp', 0.75)
    return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/jpeg', 0.75)
  } finally {
    pic.close()
  }
}
