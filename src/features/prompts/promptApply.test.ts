// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS } from '../../types'
import type { Board } from '../board/types'
import type { PromptEntry } from './types'

const storedPrompts = vi.hoisted(() => new Map<string, PromptEntry>())
const showToast = vi.hoisted(() => vi.fn())

vi.mock('./promptRepo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./promptRepo')>()
  return {
    ...actual,
    getAllPrompts: async () => [...storedPrompts.values()],
    putPrompt: async (prompt: PromptEntry) => {
      storedPrompts.set(prompt.id, prompt)
      return prompt.id
    },
    deletePrompt: async (id: string) => {
      storedPrompts.delete(id)
    },
    putPrompts: async (prompts: PromptEntry[]) => {
      for (const prompt of prompts) storedPrompts.set(prompt.id, prompt)
    },
  }
})
vi.mock('../../store/state', () => ({
  useStore: { getState: () => ({ showToast }) },
  genId: () => 'test-id',
  getErrorToastMessage: (message: string) => message,
}))
vi.mock('../board/boardRepo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../board/boardRepo')>()
  return { ...actual, putBoard: async () => 'ok', getAllBoards: async () => [], clearBoards: async () => undefined, deleteBoard: async () => undefined }
})

import { setLanguage } from '../../lib/i18n'
import { EMPTY_BOARD_RUNTIME, useBoardStore } from '../board/boardStore'
import { usePromptLibraryStore } from './promptLibraryStore'
import { fillPromptFromLibrary, undoPromptFill } from './promptApply'

function seedBoard(patch: Partial<Board> = {}): Board {
  const board: Board = {
    id: 'board-a',
    name: '测试板',
    defaultPrompt: '',
    defaults: { profileId: null, model: null },
    params: { ...DEFAULT_PARAMS },
    concurrency: 3,
    lanes: [{ id: 'lane-1', name: '第 1 行', inputImageIds: [], prompt: '旧提示词', updatedAt: 1 }],
    createdAt: 1000,
    updatedAt: 1000,
    ...patch,
  }
  useBoardStore.setState({ boards: [board], activeBoardId: board.id, loaded: true, runtime: EMPTY_BOARD_RUNTIME })
  return board
}

const entry: PromptEntry = {
  id: 'prompt-1',
  title: '白底主图',
  content: '以图1中的商品为主体，生成纯白底主图',
  category: 'main',
  tags: ['白底'],
  favorite: false,
  usageCount: 0,
  lastUsedAt: null,
  createdAt: 1,
  updatedAt: 1,
}

describe('prompt library apply', () => {
  beforeEach(() => {
    setLanguage('zh-CN')
    showToast.mockClear()
    storedPrompts.clear()
    useBoardStore.setState({ boards: [], activeBoardId: null, loaded: false, runtime: EMPTY_BOARD_RUNTIME })
    usePromptLibraryStore.setState({ entries: [entry], loaded: true, loading: false, picker: null, createDraft: null })
  })

  it('点击卡片替换行提示词并记录使用次数，支持撤销恢复原提示词', () => {
    seedBoard()
    usePromptLibraryStore.setState({ picker: { kind: 'lane', boardId: 'board-a', laneId: 'lane-1', laneIndex: 1 } })

    const applied = fillPromptFromLibrary(entry, 'replace')

    expect(applied).not.toBeNull()
    expect(useBoardStore.getState().boards[0].lanes[0].prompt).toBe(entry.content)
    expect(usePromptLibraryStore.getState().picker).toBeNull()
    expect(usePromptLibraryStore.getState().entries[0].usageCount).toBe(1)
    expect(usePromptLibraryStore.getState().entries[0].lastUsedAt).not.toBeNull()
    expect(showToast).toHaveBeenCalledWith('已填入「白底主图」', 'success', expect.objectContaining({
      action: expect.objectContaining({ label: '撤销' }),
    }))

    const toastOptions = showToast.mock.calls[0][2] as { action: { onClick: () => void } }
    toastOptions.action.onClick()
    expect(useBoardStore.getState().boards[0].lanes[0].prompt).toBe('旧提示词')
  })

  it('追加模式把提示词接在原有内容后面，撤销后恢复原文', () => {
    seedBoard()
    usePromptLibraryStore.setState({ picker: { kind: 'lane', boardId: 'board-a', laneId: 'lane-1', laneIndex: 1 } })

    const applied = fillPromptFromLibrary(entry, 'append')!
    expect(useBoardStore.getState().boards[0].lanes[0].prompt).toBe(`旧提示词\n${entry.content}`)
    expect(showToast).toHaveBeenCalledWith('已追加「白底主图」', 'success', expect.anything())

    expect(undoPromptFill(applied)).toBe(true)
    expect(useBoardStore.getState().boards[0].lanes[0].prompt).toBe('旧提示词')
  })

  it('填入默认提示词并可撤销回空值', () => {
    seedBoard({ defaultPrompt: '原默认提示词' })
    usePromptLibraryStore.setState({ picker: { kind: 'default', boardId: 'board-a' } })

    const applied = fillPromptFromLibrary(entry, 'replace')!
    expect(useBoardStore.getState().boards[0].defaultPrompt).toBe(entry.content)
    expect(showToast).toHaveBeenCalledWith('已填入「白底主图」', 'success', expect.anything())

    expect(undoPromptFill(applied)).toBe(true)
    expect(useBoardStore.getState().boards[0].defaultPrompt).toBe('原默认提示词')
  })

  it('目标不存在时提示错误并关闭弹窗', () => {
    seedBoard()
    usePromptLibraryStore.setState({ picker: { kind: 'lane', boardId: 'board-a', laneId: 'missing', laneIndex: 9 } })

    expect(fillPromptFromLibrary(entry, 'replace')).toBeNull()
    expect(showToast).toHaveBeenCalledWith('目标提示词已不存在', 'error')
    expect(usePromptLibraryStore.getState().picker).toBeNull()
  })

  it('填入后手动改过提示词则撤销不生效，避免覆盖新内容', () => {
    seedBoard()
    usePromptLibraryStore.setState({ picker: { kind: 'lane', boardId: 'board-a', laneId: 'lane-1', laneIndex: 1 } })
    const applied = fillPromptFromLibrary(entry, 'replace')!
    useBoardStore.getState().updateLane('board-a', 'lane-1', { prompt: '手动改过' })

    expect(undoPromptFill(applied)).toBe(false)
    expect(useBoardStore.getState().boards[0].lanes[0].prompt).toBe('手动改过')
  })

  it('新增、收藏、更新、删除提示词同步到本地仓库', () => {
    const created = usePromptLibraryStore.getState().addPrompt({ title: '', content: '  新提示词内容  ', category: 'detail', tags: '主图, 白底，主图' })
    expect(created.title).toBe('新提示词内容')
    expect(created.tags).toEqual(['主图', '白底'])
    expect(storedPrompts.has(created.id)).toBe(true)

    usePromptLibraryStore.getState().toggleFavorite(created.id)
    expect(usePromptLibraryStore.getState().entries.find((item) => item.id === created.id)?.favorite).toBe(true)

    usePromptLibraryStore.getState().updatePrompt(created.id, { title: '改名', content: '改后的内容' })
    expect(usePromptLibraryStore.getState().entries.find((item) => item.id === created.id)).toMatchObject({ title: '改名', content: '改后的内容' })

    usePromptLibraryStore.getState().removePrompt(created.id)
    expect(usePromptLibraryStore.getState().entries.some((item) => item.id === created.id)).toBe(false)
    expect(storedPrompts.has(created.id)).toBe(false)
  })
})
