import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PARAMS } from '../../types'
import type { Board } from './types'

const storedBoards = vi.hoisted(() => new Map<string, Board>())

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
      return undefined
    },
    clearBoards: async () => {
      storedBoards.clear()
      return undefined
    },
  }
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

import { setLanguage, t } from '../../lib/i18n'
import { resetStoreTestState } from '../../test/storeTestHarness'
import { EMPTY_BOARD_RUNTIME, boardLaneEffectivePrompt, createBoardLaneHistory, createFreshBoard, getActiveBoard, removeBoard, useBoardStore } from './boardStore'

function seedBoard(overrides: Partial<Board> = {}): Board {
  const now = 1000
  const board: Board = {
    id: 'board-a',
    name: '测试板',
    defaultPrompt: '',
    defaults: { profileId: null, model: null },
    params: { ...DEFAULT_PARAMS },
    concurrency: 3,
    lanes: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
  useBoardStore.setState({ boards: [board], activeBoardId: board.id, loaded: true, runtime: EMPTY_BOARD_RUNTIME })
  return board
}

describe('board store', () => {
  beforeEach(async () => {
    // 防抖落盘会延迟写入，测试里拦截定时器避免残留回调串到下一个用例
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await resetStoreTestState()
    setLanguage('zh-CN')
    storedBoards.clear()
    useBoardStore.setState({ boards: [], activeBoardId: null, loaded: false, runtime: EMPTY_BOARD_RUNTIME })
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('resets to a single clean blank board on startup, discarding stored lanes and prompts', async () => {
    storedBoards.set('old-board', {
      id: 'old-board',
      name: '旧板',
      defaultPrompt: '统一提示词',
      defaults: { profileId: null, model: null },
      params: { ...DEFAULT_PARAMS },
      concurrency: 8,
      lanes: [
        { id: 'lane-1', name: '第 1 行', inputImageIds: ['img-1'], prompt: '草莓蛋糕', currentTaskId: 'task-1', historyTaskIds: ['task-0'], updatedAt: 1000 },
      ],
      createdAt: 1000,
      updatedAt: 1000,
    })
    await useBoardStore.getState().load()
    const { boards, activeBoardId } = useBoardStore.getState()
    expect(boards).toHaveLength(1)
    expect(boards[0].name).toBe(t('board.defaultBoardName'))
    expect(boards[0].defaultPrompt).toBe('')
    expect(boards[0].concurrency).toBe(3)
    expect(boards[0].lanes).toHaveLength(1)
    expect(boards[0].lanes[0]).toMatchObject({
      name: t('board.laneDefaultName', { index: 1 }),
      inputImageIds: [],
      prompt: null,
    })
    expect(boards[0].lanes[0]).not.toHaveProperty('currentTaskId')
    expect(boards[0].lanes[0]).not.toHaveProperty('historyTaskIds')
    expect(storedBoards.size).toBe(1)
    expect(storedBoards.has('old-board')).toBe(false)
    expect(activeBoardId).toBe(boards[0].id)
  })

  it('adds, updates, duplicates and removes lanes', () => {
    seedBoard()
    const boardId = 'board-a'
    const first = useBoardStore.getState().addLane(boardId, { name: '图 1', inputImageIds: ['img-a'], prompt: '猫' })
    const second = useBoardStore.getState().addLane(boardId)
    expect(first).toBeTruthy()
    expect(second).toBeTruthy()
    const lanes = () => useBoardStore.getState().boards[0].lanes
    expect(lanes().map((lane) => lane.name)).toEqual(['图 1', t('board.laneDefaultName', { index: 2 })])

    useBoardStore.getState().updateLane(boardId, second!, { prompt: '狗' })
    expect(lanes()[1].prompt).toBe('狗')

    useBoardStore.getState().duplicateLane(boardId, first!)
    expect(lanes()).toHaveLength(3)
    expect(lanes()[1].name).toBe(t('board.duplicatedLaneName', { name: '图 1' }))
    expect(lanes()[1].inputImageIds).toEqual(['img-a'])
    expect(lanes()[1].prompt).toBe('猫')
    expect(lanes()[1].currentTaskId).toBeUndefined()
    expect(lanes()[1].id).not.toBe(first)

    useBoardStore.getState().setRuntime({ queuedLaneIds: [second!], runningLaneIds: [first!] })
    useBoardStore.getState().setLaneError(first!, '缺少提示词')
    useBoardStore.getState().removeLane(boardId, first!)
    expect(lanes().map((lane) => lane.id)).not.toContain(first)
    expect(useBoardStore.getState().runtime.runningLaneIds).toEqual([])
    expect(useBoardStore.getState().runtime.queuedLaneIds).toEqual([second])
    expect(useBoardStore.getState().runtime.laneErrors).toEqual({})
  })

  it('fills lane prompts from the default prompt and falls back when lane prompt is empty', () => {
    seedBoard({ defaultPrompt: '  统一风格  ' })
    const boardId = 'board-a'
    const laneA = useBoardStore.getState().addLane(boardId)!
    const laneB = useBoardStore.getState().addLane(boardId, { prompt: '自己的提示词' })!
    const board = useBoardStore.getState().boards[0]
    expect(boardLaneEffectivePrompt(board, board.lanes[0])).toBe('统一风格')
    expect(boardLaneEffectivePrompt(board, board.lanes[1])).toBe('自己的提示词')

    expect(useBoardStore.getState().fillAllPrompts(boardId)).toBe(2)
    for (const lane of useBoardStore.getState().boards[0].lanes) {
      expect(lane.prompt).toBe('统一风格')
    }

    useBoardStore.getState().setDefaultPrompt(boardId, '   ')
    expect(useBoardStore.getState().fillAllPrompts(boardId)).toBe(0)
    expect(useBoardStore.getState().boards[0].lanes.map((lane) => lane.id)).toEqual([laneA, laneB])
  })

  it('clamps concurrency, switches active board and resets all boards', async () => {
    seedBoard()
    useBoardStore.getState().setConcurrency('board-a', 100)
    expect(useBoardStore.getState().boards[0].concurrency).toBe(8)
    useBoardStore.getState().setConcurrency('board-a', 0)
    expect(useBoardStore.getState().boards[0].concurrency).toBe(1)
    useBoardStore.getState().setBoardModel('board-a', 'profile-b', 'gpt-image-1')
    expect(useBoardStore.getState().boards[0].defaults).toEqual({ profileId: 'profile-b', model: 'gpt-image-1' })

    const otherId = await useBoardStore.getState().createBoard('第二块')
    useBoardStore.getState().setActiveBoard(otherId)
    expect(getActiveBoard()?.name).toBe('第二块')
    useBoardStore.getState().setActiveBoard('missing')
    expect(getActiveBoard()?.id).toBe(otherId)

    await useBoardStore.getState().resetAll()
    expect(useBoardStore.getState().boards).toHaveLength(1)
    expect(useBoardStore.getState().boards[0].id).not.toBe(otherId)
    expect(storedBoards.size).toBe(1)
  })

  it('stores board-level params and keeps n at 1', () => {
    seedBoard()
    useBoardStore.getState().setBoardParams('board-a', { quality: 'high', size: '1024x1024', n: 4 })
    const params = useBoardStore.getState().boards[0].params
    expect(params.quality).toBe('high')
    expect(params.size).toBe('1024x1024')
    expect(params.n).toBe(1)
    useBoardStore.getState().setBoardParams('board-a', { quality: 'auto' })
    expect(useBoardStore.getState().boards[0].params.quality).toBe('auto')
    expect(useBoardStore.getState().boards[0].params.size).toBe('1024x1024')
  })

  it('keeps latest 10 task ids in lane history', () => {
    const history = Array.from({ length: 10 }, (_, index) => `task-${index}`)
    expect(createBoardLaneHistory({ currentTaskId: 'task-new', historyTaskIds: history }, 'task-next')).toEqual({
      currentTaskId: 'task-next',
      historyTaskIds: ['task-new', ...history.slice(0, 9)],
    })
    expect(createBoardLaneHistory({}, 'task-first')).toEqual({ currentTaskId: 'task-first', historyTaskIds: [] })
  })

  it('creates a fresh blank board with one empty lane', () => {
    const board = createFreshBoard()
    expect(board.defaultPrompt).toBe('')
    expect(board.defaults).toEqual({ profileId: null, model: null })
    expect(board.params).toEqual({ ...DEFAULT_PARAMS, n: 1 })
    expect(board.concurrency).toBe(3)
    expect(board.lanes).toHaveLength(1)
    expect(board.lanes[0].inputImageIds).toEqual([])
    expect(board.lanes[0].prompt).toBeNull()
    expect(board.lanes[0]).not.toHaveProperty('currentTaskId')
    expect(board.lanes[0]).not.toHaveProperty('historyTaskIds')
  })

  it('removes a board and persists the deletion', async () => {
    seedBoard()
    const otherId = await useBoardStore.getState().createBoard('保留')
    await useBoardStore.getState().load()
    await removeBoard('board-a')
    expect(useBoardStore.getState().boards.map((board) => board.id)).toEqual([otherId])
    expect(useBoardStore.getState().activeBoardId).toBe(otherId)
    expect(storedBoards.has('board-a')).toBe(false)
  })
})
