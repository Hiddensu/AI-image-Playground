// @vitest-environment jsdom

import { afterEach, expect, it, vi } from 'vitest'
import { IGNORED_RELEASE_KEY, RELEASE_CACHE_KEY } from '../lib/releaseUpdates'

afterEach(() => {
  localStorage.clear()
})

it('清理旧仓库的更新缓存与忽略记录，保留新仓库缓存', async () => {
  // 模拟从旧版（上游仓库）升级：本地仍留有指向旧仓库的 Release 列表与忽略版本
  localStorage.setItem('release-cache-v1', JSON.stringify({
    fetchedAt: Date.now(),
    pages: 1,
    hasMore: false,
    releases: [{ tag: 'v0.10.7', version: '0.10.7', body: '## v0.10.7', publishedAt: '2026-12-22T00:00:00Z', url: 'https://github.com/CookSleep/gpt_image_playground/releases/tag/v0.10.7' }],
  }))
  localStorage.setItem('ignored-release-version', '0.10.7')
  localStorage.setItem(RELEASE_CACHE_KEY, '{"keep":true}')
  localStorage.setItem(IGNORED_RELEASE_KEY, '0.0.1')

  vi.resetModules()
  const { useReleaseUpdates } = await import('./useReleaseUpdates')

  expect(localStorage.getItem('release-cache-v1')).toBeNull()
  expect(localStorage.getItem('ignored-release-version')).toBeNull()
  expect(localStorage.getItem(RELEASE_CACHE_KEY)).toBe('{"keep":true}')
  expect(localStorage.getItem(IGNORED_RELEASE_KEY)).toBe('0.0.1')
  expect(useReleaseUpdates.getState().releases).toEqual([])
  expect(useReleaseUpdates.getState().ignoredVersion).toBe('0.0.1')
})
