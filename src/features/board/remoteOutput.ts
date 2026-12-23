import { getImageExtension } from '../../lib/dataUrl'
import { t } from '../../lib/i18n'
import { apiFetch, openExternal } from '../../lib/platform'
import { saveFile } from '../../lib/saveFile'
import type { ToastType } from '../../store/state'

export interface RemoteDownloadResult {
  /** 已成功保存到本地的图片数 */
  saved: number
  /** 无法直接拉取、已改为打开原图链接的图片数 */
  opened: number
  /** 用户在保存对话框中取消 */
  canceled?: boolean
}

function extensionFromBlob(blob: Blob) {
  const ext = getImageExtension(blob.type) ?? blob.type.split('/')[1] ?? 'png'
  return ext === 'jpeg' ? 'jpg' : ext.toLowerCase()
}

/**
 * 下载「已生成但未存入本地图片库」的远程结果（任务 remoteOutputs）。
 * 客户端中由 Rust 拉取，不受跨域限制；浏览器中若图床未开放跨域，则退化为打开原图链接让用户另存。
 */
export async function downloadRemoteImages(urls: string[], fileNameBase = 'image'): Promise<RemoteDownloadResult> {
  let saved = 0
  let opened = 0
  const multiple = urls.length > 1
  for (const [index, url] of urls.entries()) {
    const order = String(index + 1).padStart(2, '0')
    try {
      const response = await apiFetch(url, { cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      if (!blob.size) throw new Error('empty response')
      const fileName = `${fileNameBase}${multiple ? `-${order}` : ''}.${extensionFromBlob(blob)}`
      const result = await saveFile(blob, fileName)
      if (result === null) return { saved, opened, canceled: true }
      saved++
    } catch (err) {
      console.warn('远程结果下载失败，改为打开原图链接', url, err)
      await openExternal(url)
      opened++
    }
  }
  return { saved, opened }
}

export function notifyRemoteDownloadResult(
  result: RemoteDownloadResult,
  showToast: (message: string, type?: ToastType) => void,
) {
  if (result.canceled) return
  if (result.saved > 0 && result.opened === 0) {
    showToast(t('common.downloadComplete'), 'success')
    return
  }
  if (result.saved > 0) {
    showToast(t('board.remoteDownloadPartial', { saved: result.saved, opened: result.opened }), 'info')
    return
  }
  if (result.opened > 0) {
    showToast(t('board.openRemoteImage'), 'info')
    return
  }
  showToast(t('board.remoteDownloadFailed'), 'error')
}
