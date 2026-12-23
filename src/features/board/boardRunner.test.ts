import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Board, BoardLane } from './types'
import { DEFAULT_PARAMS } from '../../types'
import type { ApiProfile } from '../../types'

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
import { createDefaultOpenAIProfile, DEFAULT_IMAGES_MODEL } from '../../providers/profileConfig'
import { normalizeSettings } from '../../store/settingsSchema'
import { useStore } from '../../store/state'
import { callImageApi } from '../../providers/registry'
import { AGENT_STOPPED_MESSAGE } from '../../lib/taskState'
import { dbMock, deferred, resetStoreTestState, task } from '../../test/storeTestHarness'
import { EMPTY_BOARD_RUNTIME, useBoardStore } from './boardStore'
import { getLanePhase, resetBoardRunnerState, resolveBoardProfile, runBoardLanes, stopBoard } from './boardRunner'

const activeProfile = createDefaultOpenAIProfile({ id: 'profile-a', baseUrl: 'https://api.example.com/v1', apiKey: 'key-a', model: DEFAULT_IMAGES_MODEL })
const secondProfile = createDefaultOpenAIProfile({ id: 'profile-b', baseUrl: 'https://api.example.com/v1', apiKey: 'key-b', model: `${DEFAULT_IMAGES_MODEL},gpt-image-1-mini` })

const imageResult = () => ({ images: ['data:image/png;base64,YWJj'], actualParams: {}, actualParamsList: [], revisedPrompts: [] })

function lane(id: string, overrides: Partial<BoardLane> = {}): BoardLane {
  return { id, name: id, inputImageIds: [], prompt: `提示词 ${id}`, updatedAt: 1, ...overrides }
}

function board(overrides: Partial<Board> = {}): Board {
  return {
    id: 'board-a',
    name: '测试板',
    defaultPrompt: '',
    defaults: { profileId: null, model: null },
    params: { ...DEFAULT_PARAMS },
    concurrency: 2,
    lanes: [lane('lane-1'), lane('lane-2'), lane('lane-3')],
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  }
}

function seedBoard(nextBoard: Board) {
  useBoardStore.setState({ boards: [nextBoard], activeBoardId: nextBoard.id, loaded: true, runtime: EMPTY_BOARD_RUNTIME })
}

describe('board runner', () => {
  let showToast: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    resetBoardRunnerState()
    setLanguage('zh-CN')
    showToast = vi.fn()
    await resetStoreTestState({
      settings: normalizeSettings({ profiles: [activeProfile, secondProfile] }),
      showToast: showToast as unknown as (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void,
    })
    storedBoards.clear()
    useBoardStore.setState({ boards: [], activeBoardId: null, loaded: false, runtime: EMPTY_BOARD_RUNTIME })
  })

  afterEach(() => {
    resetBoardRunnerState()
  })

  it('derives lane phase from queue, task state and pre-submit errors', () => {
    const idleLane = lane('lane-1')
    const queuedLane = lane('lane-2', { currentTaskId: 'task-a' })
    const noTask = lane('lane-3')
    const doneLane = lane('lane-4', { currentTaskId: 'task-done' })
    const runningLane = lane('lane-5', { currentTaskId: 'task-running' })
    const stoppedLane = lane('lane-6', { currentTaskId: 'task-stopped' })
    const errorLane = lane('lane-7', { currentTaskId: 'task-error' })
    const tasks = [
      task({ id: 'task-a', status: 'running' }),
      task({ id: 'task-done', status: 'done' }),
      task({ id: 'task-running', status: 'running' }),
      task({ id: 'task-stopped', status: 'error', error: AGENT_STOPPED_MESSAGE }),
      task({ id: 'task-error', status: 'error', error: '服务异常' }),
    ]
    const queuedIds = ['lane-2']
    expect(getLanePhase(idleLane, tasks, queuedIds)).toBe('idle')
    expect(getLanePhase(idleLane, tasks, queuedIds, '缺少提示词')).toBe('error')
    expect(getLanePhase(queuedLane, tasks, queuedIds)).toBe('queued')
    expect(getLanePhase(noTask, tasks, [])).toBe('idle')
    expect(getLanePhase(doneLane, tasks, [])).toBe('done')
    expect(getLanePhase(runningLane, tasks, [])).toBe('running')
    expect(getLanePhase(stoppedLane, tasks, [])).toBe('stopped')
    expect(getLanePhase(errorLane, tasks, [])).toBe('error')
  })

  it('resolves board API profile from board defaults and falls back to the active profile', () => {
    const settings = normalizeSettings({ profiles: [activeProfile, secondProfile], activeProfileId: 'profile-a' })
    const withProfile = resolveBoardProfile(settings, board({ defaults: { profileId: 'profile-b', model: 'gpt-image-1-mini' } }))
    expect(withProfile.id).toBe('profile-b')
    expect(withProfile.model).toBe('gpt-image-1-mini')
    expect(withProfile.apiKey).toBe('key-b')

    const withStaleModel = resolveBoardProfile(settings, board({ defaults: { profileId: 'profile-b', model: 'removed-model' } }))
    expect(withStaleModel.id).toBe('profile-b')
    expect(withStaleModel.model).toBe(DEFAULT_IMAGES_MODEL)

    const followingActive = resolveBoardProfile(settings, board())
    expect(followingActive.id).toBe('profile-a')
  })

  it('runs lanes with board concurrency and records task source and history', async () => {
    let active = 0
    let maxActive = 0
    vi.mocked(callImageApi).mockImplementation(async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active -= 1
      return imageResult()
    })
    seedBoard(board({ concurrency: 2 }))

    await runBoardLanes('board-a')

    expect(maxActive).toBe(2)
    const tasks = useStore.getState().tasks
    expect(tasks).toHaveLength(3)
    expect(tasks.every((item) => item.status === 'done')).toBe(true)
    expect(tasks.map((item) => item.laneId).sort()).toEqual(['lane-1', 'lane-2', 'lane-3'])
    expect(tasks.every((item) => item.boardId === 'board-a')).toBe(true)
    expect(tasks.every((item) => item.prompt === `提示词 ${item.laneId}`)).toBe(true)

    const stored = useBoardStore.getState().boards[0]
    for (const item of stored.lanes) {
      const sourceTask = tasks.find((current) => current.id === item.currentTaskId)
      expect(sourceTask?.laneId).toBe(item.id)
      expect(item.historyTaskIds ?? []).toEqual([])
    }
    expect(useBoardStore.getState().runtime).toEqual(EMPTY_BOARD_RUNTIME)
    expect(showToast).toHaveBeenCalledWith(t('board.allDone', { count: 3 }), 'success')
  })

  it('uses board-level generation params for lane submissions', async () => {
    vi.mocked(callImageApi).mockResolvedValue(imageResult())
    seedBoard(board({
      lanes: [lane('lane-1')],
      params: { ...DEFAULT_PARAMS, quality: 'high', size: '1024x1024', n: 4 },
    }))

    await runBoardLanes('board-a')

    const storedTask = useStore.getState().tasks[0]
    expect(storedTask?.status).toBe('done')
    expect(storedTask?.params.quality).toBe('high')
    expect(storedTask?.params.size).toBe('1024x1024')
    expect(storedTask?.params.n).toBe(1)
    const request = vi.mocked(callImageApi).mock.calls[0]?.[0] as { params?: { quality?: string; size?: string } } | undefined
    expect(request?.params?.quality).toBe('high')
    expect(request?.params?.size).toBe('1024x1024')
  })

  it('submits every reference image of a lane to the image API', async () => {
    vi.mocked(callImageApi).mockResolvedValue(imageResult())
    await dbMock.putImage({ id: 'ref-1', dataUrl: 'data:image/png;base64,YWJj', source: 'upload', createdAt: 1 })
    await dbMock.putImage({ id: 'ref-2', dataUrl: 'data:image/png;base64,YWJj', source: 'upload', createdAt: 1 })
    seedBoard(board({ lanes: [lane('lane-1', { inputImageIds: ['ref-1', 'ref-2'] })] }))

    await runBoardLanes('board-a')

    const storedTask = useStore.getState().tasks[0]
    expect(storedTask?.status).toBe('done')
    expect(storedTask?.inputImageIds).toEqual(['ref-1', 'ref-2'])
    const request = vi.mocked(callImageApi).mock.calls[0]?.[0] as { inputImageDataUrls?: string[] } | undefined
    expect(request?.inputImageDataUrls).toHaveLength(2)
  })

  it('regenerates every lane (including completed ones) when called without lane ids, skipping empty lanes', async () => {
    vi.mocked(callImageApi).mockResolvedValue(imageResult())
    const doneLane = lane('lane-1', { currentTaskId: 'task-done' })
    const failedLane = lane('lane-2', { currentTaskId: 'task-error' })
    const emptyLane = lane('lane-3', { prompt: null, inputImageIds: [] })
    seedBoard(board({ lanes: [doneLane, failedLane, emptyLane, lane('lane-4')] }))
    useStore.setState({ tasks: [task({ id: 'task-done', status: 'done' }), task({ id: 'task-error', status: 'error', error: '失败' })] })

    await runBoardLanes('board-a')
    const afterFirst = useStore.getState().tasks
    // 原有 2 条历史任务 + 重新生成的 3 行（空行跳过，不产生任务和错误）
    expect(afterFirst).toHaveLength(5)
    expect(afterFirst.find((item) => item.id === 'task-done')).toBeDefined()
    const lanesAfterFirst = useBoardStore.getState().boards[0].lanes
    const regenerated = (id: string) => afterFirst.find((item) => item.id === lanesAfterFirst.find((lane) => lane.id === id)?.currentTaskId)
    expect(regenerated('lane-1')?.prompt).toBe('提示词 lane-1')
    expect(regenerated('lane-2')?.prompt).toBe('提示词 lane-2')
    expect(regenerated('lane-4')?.prompt).toBe('提示词 lane-4')
    expect(regenerated('lane-1')?.id).not.toBe('task-done')
    expect(useBoardStore.getState().runtime.laneErrors).toEqual({})
    const firstRunLane1TaskId = regenerated('lane-1')?.id

    vi.mocked(callImageApi).mockClear()
    await runBoardLanes('board-a', ['lane-1'])
    expect(useStore.getState().tasks).toHaveLength(6)
    expect(vi.mocked(callImageApi)).toHaveBeenCalledTimes(1)
    const regeneratedLane1 = useBoardStore.getState().boards[0].lanes.find((item) => item.id === 'lane-1')?.currentTaskId
    expect(regeneratedLane1).not.toBe(firstRunLane1TaskId)
    expect(useStore.getState().tasks.find((item) => item.id === regeneratedLane1)?.prompt).toBe('提示词 lane-1')
  })

  it('runs completed lanes in parallel according to board concurrency again', async () => {
    let active = 0
    let maxActive = 0
    vi.mocked(callImageApi).mockImplementation(async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active -= 1
      return imageResult()
    })
    const doneLanes = ['lane-1', 'lane-2', 'lane-3'].map((id, index) => lane(id, { currentTaskId: `task-done-${index}` }))
    seedBoard(board({ concurrency: 3, lanes: doneLanes }))
    useStore.setState({ tasks: doneLanes.map((_, index) => task({ id: `task-done-${index}`, status: 'done' })) })

    await runBoardLanes('board-a')

    expect(maxActive).toBe(3)
    const tasks = useStore.getState().tasks
    expect(tasks).toHaveLength(6)
    const stored = useBoardStore.getState().boards[0]
    for (const item of stored.lanes) {
      expect(item.currentTaskId).not.toMatch(/^task-done-/)
      expect(tasks.find((current) => current.id === item.currentTaskId)?.status).toBe('done')
    }
  })

  it('stops running and queued lanes and marks interrupted tasks as stopped', async () => {
    const requests: Array<ReturnType<typeof deferred<ReturnType<typeof imageResult>>>> = []
    vi.mocked(callImageApi).mockImplementation(() => {
      const request = deferred<ReturnType<typeof imageResult>>()
      requests.push(request)
      return request.promise
    })
    seedBoard(board({ concurrency: 2 }))

    const run = runBoardLanes('board-a')
    await vi.waitFor(() => {
      expect(requests).toHaveLength(2)
      expect(useStore.getState().tasks).toHaveLength(2)
      expect(useStore.getState().tasks.every((item) => item.status === 'running')).toBe(true)
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    stopBoard('board-a')
    await run

    expect(requests).toHaveLength(2)
    const tasks = useStore.getState().tasks
    expect(tasks).toHaveLength(2)
    expect(tasks.every((item) => item.status === 'error' && item.error === AGENT_STOPPED_MESSAGE)).toBe(true)
    expect(useBoardStore.getState().runtime).toEqual(EMPTY_BOARD_RUNTIME)
    const phases = useBoardStore.getState().boards[0].lanes.map((item) => getLanePhase(item, tasks, []))
    expect(phases).toEqual(['stopped', 'stopped', 'idle'])
    expect(showToast).toHaveBeenCalledWith(t('board.stopped'), 'info')
  })

  it('records a lane error without creating a task when the prompt is missing', async () => {
    seedBoard(board({ lanes: [lane('lane-1', { prompt: null, inputImageIds: ['ref-1'] })], defaultPrompt: '' }))

    await runBoardLanes('board-a')

    expect(callImageApi).not.toHaveBeenCalled()
    expect(useStore.getState().tasks).toHaveLength(0)
    const laneError = useBoardStore.getState().runtime.laneErrors['lane-1']
    expect(laneError).toBe(t('board.missingPrompt'))
    const stored = useBoardStore.getState().boards[0]
    expect(getLanePhase(stored.lanes[0], [], [], laneError)).toBe('error')
    expect(showToast).toHaveBeenCalledWith(t('board.finishedWithFailures', { done: 0, failed: 1 }), 'warning')
  })

  it('uses the default prompt when a lane leaves its prompt empty', async () => {
    vi.mocked(callImageApi).mockResolvedValue(imageResult())
    seedBoard(board({ lanes: [lane('lane-1', { prompt: null })], defaultPrompt: '统一默认提示词' }))

    await runBoardLanes('board-a')

    const tasks = useStore.getState().tasks
    expect(tasks).toHaveLength(1)
    expect(tasks[0].prompt).toBe('统一默认提示词')
  })

  it('starts another lane concurrently when it is clicked while the board is already generating', async () => {
    const requests: Array<ReturnType<typeof deferred<ReturnType<typeof imageResult>>>> = []
    vi.mocked(callImageApi).mockImplementation(() => {
      const request = deferred<ReturnType<typeof imageResult>>()
      requests.push(request)
      return request.promise
    })
    seedBoard(board({ concurrency: 8, lanes: [lane('lane-1'), lane('lane-2')] }))

    const first = runBoardLanes('board-a', ['lane-1'])
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    // 第一行还在生成时点击第二行：不应被拒绝，也不应等待第一行结束
    const second = runBoardLanes('board-a', ['lane-2'])
    await vi.waitFor(() => expect(requests).toHaveLength(2))
    expect(useBoardStore.getState().runtime.runningLaneIds.slice().sort()).toEqual(['lane-1', 'lane-2'])
    expect(useBoardStore.getState().runtime.queuedLaneIds).toEqual([])

    for (const request of requests) request.resolve(imageResult())
    await Promise.all([first, second])

    const tasks = useStore.getState().tasks
    expect(tasks).toHaveLength(2)
    expect(tasks.every((item) => item.status === 'done')).toBe(true)
    expect(useBoardStore.getState().runtime).toEqual(EMPTY_BOARD_RUNTIME)
    expect(showToast).toHaveBeenCalledWith(t('board.allDone', { count: 2 }), 'success')
  })

  it('queues a newly clicked lane when concurrency slots are full and runs it once a slot frees up', async () => {
    const requests: Array<ReturnType<typeof deferred<ReturnType<typeof imageResult>>>> = []
    vi.mocked(callImageApi).mockImplementation(() => {
      const request = deferred<ReturnType<typeof imageResult>>()
      requests.push(request)
      return request.promise
    })
    seedBoard(board({ concurrency: 1, lanes: [lane('lane-1'), lane('lane-2')] }))

    const first = runBoardLanes('board-a', ['lane-1'])
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    const second = runBoardLanes('board-a', ['lane-2'])
    await vi.waitFor(() => expect(useBoardStore.getState().runtime.queuedLaneIds).toEqual(['lane-2']))
    expect(requests).toHaveLength(1)

    requests[0].resolve(imageResult())
    await vi.waitFor(() => expect(requests).toHaveLength(2))
    expect(useBoardStore.getState().runtime.runningLaneIds).toEqual(['lane-2'])
    requests[1].resolve(imageResult())
    await Promise.all([first, second])

    const tasks = useStore.getState().tasks
    expect(tasks).toHaveLength(2)
    expect(tasks.every((item) => item.status === 'done')).toBe(true)
    expect(useBoardStore.getState().runtime).toEqual(EMPTY_BOARD_RUNTIME)
  })

  it('fills only pending lanes when generate-all is clicked during a running board', async () => {
    const requests: Array<ReturnType<typeof deferred<ReturnType<typeof imageResult>>>> = []
    vi.mocked(callImageApi).mockImplementation(() => {
      const request = deferred<ReturnType<typeof imageResult>>()
      requests.push(request)
      return request.promise
    })
    seedBoard(board({ concurrency: 2, lanes: [lane('lane-1'), lane('lane-2'), lane('lane-3', { currentTaskId: 'task-done' })] }))
    useStore.setState({ tasks: [task({ id: 'task-done', status: 'done' })] })

    const first = runBoardLanes('board-a', ['lane-1'])
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    void runBoardLanes('board-a')
    await vi.waitFor(() => expect(requests).toHaveLength(2))
    expect(useBoardStore.getState().runtime.runningLaneIds.slice().sort()).toEqual(['lane-1', 'lane-2'])

    for (const request of requests) request.resolve(imageResult())
    await first
    await vi.waitFor(() => expect(useBoardStore.getState().runtime).toEqual(EMPTY_BOARD_RUNTIME))
    expect(useStore.getState().tasks).toHaveLength(3)
    expect(useBoardStore.getState().boards[0].lanes.find((item) => item.id === 'lane-3')?.currentTaskId).toBe('task-done')
  })

  it('opens settings instead of submitting when the API profile is incomplete', async () => {
    await resetStoreTestState({
      settings: normalizeSettings({
        profiles: [createDefaultOpenAIProfile({ id: 'profile-a', baseUrl: 'https://api.example.com/v1', apiKey: '' }) as ApiProfile],
      }),
      showToast: showToast as unknown as (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void,
    })
    seedBoard(board({ lanes: [lane('lane-1')] }))

    await runBoardLanes('board-a')

    expect(callImageApi).not.toHaveBeenCalled()
    expect(useStore.getState().tasks).toHaveLength(0)
    expect(useStore.getState().showSettings).toBe(true)
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining(t('taskRunner.completeTheApiConfigurationFirst', { profileError: '缺少 API Key' })), 'error')
  })
})
