// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS } from '../../types'
import type { Board } from './types'

const storedBoards = vi.hoisted(() => new Map<string, Board>())
const ensureImageCachedMock = vi.hoisted(() => vi.fn(async (id: string) => (id.startsWith('missing') ? null : `data:image/png;base64,${id}`)))

vi.mock('./boardRepo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./boardRepo')>()
  return {
    ...actual,
    getAllBoards: async () => [...storedBoards.values()],
    putBoard: async (board: Board) => {
      storedBoards.set(board.id, board)
      return board.id
    },
    deleteBoard: async (id: string) => {
      storedBoards.delete(id)
    },
    clearBoards: async () => {
      storedBoards.clear()
    },
  }
})
vi.mock('../../lib/imageCache', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/imageCache')>()
  return { ...actual, ensureImageCached: ensureImageCachedMock }
})
vi.mock('../../lib/db', async () => (await import('../../test/storeTestHarness')).dbMock)
vi.mock('../../providers/registry', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../providers/registry')>(),
  ...(await import('../../test/storeTestHarness')).registryMock,
}))
vi.mock('../../providers/fal', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../providers/fal')>(),
  ...(await import('../../test/storeTestHarness')).falMock,
}))
vi.mock('../../lib/transparentImage', async () => (await import('../../test/storeTestHarness')).transparentImageMock)
vi.mock('../../lib/agentApi', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/agentApi')>(),
  ...(await import('../../test/storeTestHarness')).agentApiMock,
}))
vi.mock('../../lib/browserNotification', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/browserNotification')>(),
  ...(await import('../../test/storeTestHarness')).browserNotificationMock,
}))

import { setLanguage } from '../../lib/i18n'
import { resetStoreTestState, task } from '../../test/storeTestHarness'
import { useStore } from '../../store'
import { EMPTY_BOARD_RUNTIME, useBoardStore } from './boardStore'
import { applyAnnotatedEditToBoard, applyAnnotatedEditToLaneInput, editLaneInputInBoard, editTaskOutputsInBoard, reuseTaskInBoard } from './boardHistoryActions'

function seedBoard(lanes: Board['lanes']): Board {
  const board: Board = {
    id: 'board-a',
    name: '测试板',
    defaultPrompt: '',
    defaults: { profileId: null, model: null },
    params: { ...DEFAULT_PARAMS },
    concurrency: 3,
    lanes,
    createdAt: 1000,
    updatedAt: 1000,
  }
  useBoardStore.setState({ boards: [board], activeBoardId: board.id, loaded: true, runtime: EMPTY_BOARD_RUNTIME })
  return board
}

describe('board history actions', () => {
  const showToast = vi.fn()

  beforeEach(async () => {
    await resetStoreTestState({ appMode: 'history', showToast })
    setLanguage('zh-CN')
    showToast.mockClear()
    ensureImageCachedMock.mockClear()
    useBoardStore.setState({ boards: [], activeBoardId: null, loaded: false, runtime: EMPTY_BOARD_RUNTIME })
  })

  it('复用配置填入空白行并恢复提示词、参考图、模型与生图参数，同时切到流水线', async () => {
    seedBoard([{ id: 'lane-blank', name: '第 1 行', inputImageIds: [], prompt: null, updatedAt: 1 }])
    useStore.setState({
      settings: {
        ...useStore.getState().settings,
        activeProfileId: 'profile-a',
        profiles: [{
          ...useStore.getState().settings.profiles[0],
          id: 'profile-a',
          name: '配置 A',
          apiMode: 'images',
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'sk-test',
          model: 'gpt-image-2, gpt-image-2.5',
        }],
      },
    })

    await reuseTaskInBoard(task({
      prompt: '草莓蛋糕\n\u2063@图1\u2064 放在桌上',
      inputImageIds: ['img-1', 'missing-2'],
      apiProfileId: 'profile-a',
      apiModel: 'gpt-image-2.5',
      params: { ...DEFAULT_PARAMS, aspect_ratio: '1:1', quality: 'high', n: 2 },
    }))

    const board = useBoardStore.getState().boards[0]
    expect(board.lanes).toHaveLength(1)
    expect(board.lanes[0]).toMatchObject({
      id: 'lane-blank',
      inputImageIds: ['img-1'],
      prompt: '草莓蛋糕\n图1 放在桌上',
    })
    expect(board.defaults).toEqual({ profileId: 'profile-a', model: 'gpt-image-2.5' })
    expect(board.params).toMatchObject({ aspect_ratio: '1:1', quality: 'high', n: 1 })
    expect(useStore.getState().appMode).toBe('board')
    expect(showToast).toHaveBeenCalledWith('已恢复到流水线，可直接调整后生成', 'success')
  })

  it('没有空白行时复用配置会新增一行', async () => {
    seedBoard([{ id: 'lane-1', name: '第 1 行', inputImageIds: [], prompt: '已有提示词', updatedAt: 1 }])

    await reuseTaskInBoard(task({ prompt: '新提示词', inputImageIds: ['img-1'] }))

    const board = useBoardStore.getState().boards[0]
    expect(board.lanes).toHaveLength(2)
    expect(board.lanes[1]).toMatchObject({ inputImageIds: ['img-1'], prompt: '新提示词' })
    expect(useStore.getState().appMode).toBe('board')
  })

  it('编辑输出打开批注编辑器并停留在历史页', async () => {
    seedBoard([{ id: 'lane-1', name: '第 1 行', inputImageIds: [], prompt: '已有提示词', updatedAt: 1 }])

    await editTaskOutputsInBoard(task({
      id: 'task-edit',
      prompt: '继续修改',
      inputImageIds: ['img-origin'],
      outputImages: ['out-1', 'out-2', 'missing-out'],
    }))

    expect(useStore.getState().annotationEditor).toEqual({ target: 'taskOutput', taskId: 'task-edit' })
    expect(useStore.getState().appMode).toBe('history')
    expect(useBoardStore.getState().boards[0].lanes).toHaveLength(1)
  })

  it('批注完成后用标注图与原参数填入流水线空白行，但不自动开始生图', async () => {
    seedBoard([{ id: 'lane-blank', name: '第 1 行', inputImageIds: [], prompt: null, updatedAt: 1 }])
    useStore.setState({
      annotationEditor: { target: 'taskOutput', taskId: 'task-edit' },
      settings: {
        ...useStore.getState().settings,
        activeProfileId: 'profile-a',
        profiles: [{
          ...useStore.getState().settings.profiles[0],
          id: 'profile-a',
          name: '配置 A',
          apiMode: 'images',
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'sk-test',
          model: 'gpt-image-2, gpt-image-2.5',
        }],
      },
    })

    const ok = await applyAnnotatedEditToBoard(task({
      id: 'task-edit',
      prompt: '原提示词',
      apiProfileId: 'profile-a',
      apiModel: 'gpt-image-2.5',
      params: { ...DEFAULT_PARAMS, aspect_ratio: '1:1', quality: 'high', n: 2 },
    }), { imageId: 'annotated-img', prompt: '图1 的修改指令' })

    expect(ok).toBe(true)
    const board = useBoardStore.getState().boards[0]
    expect(board.lanes).toHaveLength(1)
    expect(board.lanes[0]).toMatchObject({
      id: 'lane-blank',
      inputImageIds: ['annotated-img'],
      prompt: '图1 的修改指令',
    })
    expect(board.lanes[0]).not.toHaveProperty('currentTaskId')
    expect(board.defaults).toEqual({ profileId: 'profile-a', model: 'gpt-image-2.5' })
    expect(board.params).toMatchObject({ aspect_ratio: '1:1', quality: 'high', n: 1 })
    expect(useStore.getState().annotationEditor).toBeNull()
    expect(useStore.getState().appMode).toBe('board')
    expect(showToast).toHaveBeenCalledWith('已填入流水线，确认后点击生成', 'success')
  })

  it('任务没有可用输出图时给出错误提示且不切换页面', async () => {
    seedBoard([{ id: 'lane-blank', name: '第 1 行', inputImageIds: [], prompt: null, updatedAt: 1 }])

    await editTaskOutputsInBoard(task({ outputImages: ['missing-out'] }))

    expect(useBoardStore.getState().boards[0].lanes).toHaveLength(1)
    expect(useStore.getState().appMode).toBe('history')
    expect(showToast).toHaveBeenCalledWith('该任务没有可用的输出图', 'error')
  })

  it('参考图右键编辑打开批注编辑器并停留在流水线', async () => {
    seedBoard([{ id: 'lane-1', name: '第 1 行', inputImageIds: ['ref-1', 'ref-2'], prompt: '已有提示词', updatedAt: 1 }])
    useStore.setState({ appMode: 'board' })

    await editLaneInputInBoard({ boardId: 'board-a', laneId: 'lane-1', imageId: 'ref-2' })

    expect(useStore.getState().annotationEditor).toEqual({
      target: 'laneInput',
      boardId: 'board-a',
      laneId: 'lane-1',
      imageId: 'ref-2',
    })
    expect(useStore.getState().appMode).toBe('board')
    expect(showToast).not.toHaveBeenCalled()
  })

  it('参考图不在目标行时提示目标已不存在且不打开编辑器', async () => {
    seedBoard([{ id: 'lane-1', name: '第 1 行', inputImageIds: ['ref-1'], prompt: null, updatedAt: 1 }])

    await editLaneInputInBoard({ boardId: 'board-a', laneId: 'lane-1', imageId: 'not-in-lane' })

    expect(useStore.getState().annotationEditor).toBeNull()
    expect(showToast).toHaveBeenCalledWith('目标行或参考图已不存在', 'error')
  })

  it('参考图批注完成后替换该行参考图并覆盖本行提示词，不清空其它内容也不自动生图', async () => {
    seedBoard([
      { id: 'lane-1', name: '第 1 行', inputImageIds: ['ref-1', 'ref-2'], prompt: '原提示词', updatedAt: 1 },
      { id: 'lane-2', name: '第 2 行', inputImageIds: [], prompt: '别动', updatedAt: 1 },
    ])
    useBoardStore.getState().setLaneError('lane-1', '上次失败')
    useStore.setState({
      appMode: 'board',
      annotationEditor: { target: 'laneInput', boardId: 'board-a', laneId: 'lane-1', imageId: 'ref-2' },
    })

    const ok = applyAnnotatedEditToLaneInput({
      boardId: 'board-a',
      laneId: 'lane-1',
      imageId: 'ref-2',
      nextImageId: 'annotated-img',
      prompt: '图1 的修改指令',
    })

    expect(ok).toBe(true)
    const board = useBoardStore.getState().boards[0]
    expect(board.lanes[0]).toMatchObject({
      id: 'lane-1',
      inputImageIds: ['ref-1', 'annotated-img'],
      prompt: '图1 的修改指令',
    })
    expect(board.lanes[0]).not.toHaveProperty('currentTaskId')
    expect(board.lanes[1]).toMatchObject({ id: 'lane-2', inputImageIds: [], prompt: '别动' })
    expect(useBoardStore.getState().runtime.laneErrors['lane-1']).toBeUndefined()
    expect(useStore.getState().annotationEditor).toBeNull()
    expect(useStore.getState().appMode).toBe('board')
    expect(showToast).toHaveBeenCalledWith('已更新本行参考图与修改指令，确认后点击生成', 'success')
  })

  it('批注回填时目标行已不存在则提示错误并保留编辑器', async () => {
    seedBoard([{ id: 'lane-1', name: '第 1 行', inputImageIds: ['ref-1'], prompt: null, updatedAt: 1 }])
    useStore.setState({
      appMode: 'board',
      annotationEditor: { target: 'laneInput', boardId: 'board-a', laneId: 'lane-missing', imageId: 'ref-1' },
    })

    const ok = applyAnnotatedEditToLaneInput({
      boardId: 'board-a',
      laneId: 'lane-missing',
      imageId: 'ref-1',
      nextImageId: 'annotated-img',
      prompt: '图1 的修改指令',
    })

    expect(ok).toBe(false)
    expect(useStore.getState().annotationEditor).not.toBeNull()
    expect(showToast).toHaveBeenCalledWith('目标行或参考图已不存在', 'error')
  })
})
