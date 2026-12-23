import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiFetchMock = vi.fn()
const openExternalMock = vi.fn()
const saveFileMock = vi.fn()

vi.mock('../../lib/platform', () => ({
  isTauri: false,
  apiFetch: (...args: unknown[]) => apiFetchMock(...args),
  openExternal: (...args: unknown[]) => openExternalMock(...args),
}))

vi.mock('../../lib/saveFile', () => ({
  saveFile: (...args: unknown[]) => saveFileMock(...args),
}))

import { setLanguage } from '../../lib/i18n'
import { downloadRemoteImages, notifyRemoteDownloadResult } from './remoteOutput'

function imageResponse(type = 'image/png') {
  return { ok: true, blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type }) }
}

describe('remoteOutput', () => {
  beforeEach(() => {
    apiFetchMock.mockReset()
    openExternalMock.mockReset()
    saveFileMock.mockReset()
    setLanguage('zh-CN')
  })

  it('拉取并保存远程图片，按 Blob 类型决定扩展名', async () => {
    apiFetchMock.mockResolvedValueOnce(imageResponse('image/jpeg'))
    saveFileMock.mockResolvedValueOnce('/tmp/01_lane.jpg')

    const result = await downloadRemoteImages(['https://cdn.example.com/a.jpg'], '01_lane')

    expect(result).toEqual({ saved: 1, opened: 0 })
    expect(apiFetchMock).toHaveBeenCalledWith('https://cdn.example.com/a.jpg', { cache: 'no-store' })
    expect(saveFileMock).toHaveBeenCalledTimes(1)
    expect(saveFileMock.mock.calls[0][1]).toBe('01_lane.jpg')
  })

  it('多张图片按序号命名', async () => {
    apiFetchMock.mockResolvedValue(imageResponse())
    saveFileMock.mockResolvedValue('/tmp/out.png')

    const result = await downloadRemoteImages(['https://cdn.example.com/a.png', 'https://cdn.example.com/b.png'], 'row')

    expect(result).toEqual({ saved: 2, opened: 0 })
    expect(saveFileMock.mock.calls.map((call) => call[1])).toEqual(['row-01.png', 'row-02.png'])
  })

  it('拉取失败（如跨域）时退化为打开原图链接', async () => {
    apiFetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const result = await downloadRemoteImages(['https://cdn.example.com/a.png'], 'row')

    expect(result).toEqual({ saved: 0, opened: 1 })
    expect(openExternalMock).toHaveBeenCalledWith('https://cdn.example.com/a.png')
    expect(saveFileMock).not.toHaveBeenCalled()
  })

  it('HTTP 错误同样退化为打开原图链接', async () => {
    apiFetchMock.mockResolvedValueOnce({ ok: false, status: 403, blob: async () => new Blob() })

    const result = await downloadRemoteImages(['https://cdn.example.com/a.png'], 'row')

    expect(result).toEqual({ saved: 0, opened: 1 })
    expect(openExternalMock).toHaveBeenCalledTimes(1)
  })

  it('用户取消保存时返回 canceled 并停止处理后续图片', async () => {
    apiFetchMock.mockResolvedValue(imageResponse())
    saveFileMock.mockResolvedValueOnce(null)

    const result = await downloadRemoteImages(['https://cdn.example.com/a.png', 'https://cdn.example.com/b.png'], 'row')

    expect(result).toEqual({ saved: 0, opened: 0, canceled: true })
    expect(apiFetchMock).toHaveBeenCalledTimes(1)
  })

  it('通知：全部保存成功为成功提示，仅打开链接为提示，全部失败为错误提示', () => {
    const showToast = vi.fn()
    notifyRemoteDownloadResult({ saved: 2, opened: 0 }, showToast)
    expect(showToast).toHaveBeenLastCalledWith(expect.any(String), 'success')

    notifyRemoteDownloadResult({ saved: 0, opened: 1 }, showToast)
    expect(showToast).toHaveBeenLastCalledWith(expect.any(String), 'info')

    notifyRemoteDownloadResult({ saved: 1, opened: 1 }, showToast)
    expect(showToast).toHaveBeenLastCalledWith(expect.any(String), 'info')

    notifyRemoteDownloadResult({ saved: 0, opened: 0 }, showToast)
    expect(showToast).toHaveBeenLastCalledWith(expect.any(String), 'error')

    showToast.mockClear()
    notifyRemoteDownloadResult({ saved: 0, opened: 0, canceled: true }, showToast)
    expect(showToast).not.toHaveBeenCalled()
  })
})
