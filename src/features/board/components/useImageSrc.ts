import { useEffect, useState } from 'react'
import { ensureImageCached, getCachedImage } from '../../../lib/imageCache'

/** 按 image store id 取图片 data URL，命中内存缓存时同步返回，避免行卡片闪烁 */
export function useImageSrc(imageId: string | undefined) {
  const [src, setSrc] = useState<string | undefined>(() => (imageId ? getCachedImage(imageId) : undefined))

  useEffect(() => {
    if (!imageId) {
      setSrc(undefined)
      return
    }
    const cached = getCachedImage(imageId)
    if (cached) {
      setSrc(cached)
      return
    }
    let cancelled = false
    void ensureImageCached(imageId)
      .then((url) => { if (!cancelled) setSrc(url) })
      .catch(() => { if (!cancelled) setSrc(undefined) })
    return () => { cancelled = true }
  }, [imageId])

  return src
}
