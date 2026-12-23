import type { ApiProfile, AppSettings, InputImage, TaskParams, TaskRecord } from '../../types'
import { DEFAULT_PARAMS } from '../../types'
import { createSettingsForApiProfile, getActiveApiProfile, normalizeSettings } from '../../store/settingsSchema'
import { getCustomProviderDefinition, resolveApiProfileModel, splitModelList, validateApiProfile } from '../../providers/profileConfig'
import { getImageProfileUnsupportedReason } from '../../lib/modelSupportHelpers'
import { resolveImageSpec } from '../../domain/image'
import { ensureImageCached } from '../../lib/imageCache'
import { submitTask, waitForTaskSettled } from '../../runtime/taskRunner'
import { useStore } from '../../store/state'
import { updateTaskInStore } from '../../store/helpers'
import { stopTaskRequest } from '../../runtime/asyncRecovery'
import { AGENT_STOPPED_MESSAGE, createTaskErrorPatch, getTaskRecoveryKind } from '../../lib/taskState'
import { t, translateMessage } from '../../lib/i18n'
import { boardLaneEffectivePrompt, createBoardLaneHistory, MAX_BOARD_CONCURRENCY, useBoardStore } from './boardStore'
import type { Board, BoardLane } from './types'

export type LanePhase = 'idle' | 'queued' | 'running' | 'done' | 'stopped' | 'error'

interface BoardRun {
  boardId: string
  stopped: boolean
  /** 本轮调度累计排入过的行，用于结束时的汇总提示 */
  laneIds: Set<string>
  /** 等待槽位的行（按点击 / 选择顺序） */
  queue: string[]
  /** 已提交、正在执行的行 */
  running: string[]
  /** 正在运行的工作协程数，不超过板级并发数 */
  workers: number
  /** 本轮调度涉及的任务，停止时逐个中止 */
  taskIds: Set<string>
  done: Promise<void>
  resolveDone: () => void
}

/** 每块板一个运行中的调度器；点击单行生图会在同一个调度器里补行，因此不会互相阻塞 */
const runs = new Map<string, BoardRun>()

export function getLaneTask(lane: BoardLane, tasks: TaskRecord[]) {
  if (!lane.currentTaskId) return undefined
  return tasks.find((task) => task.id === lane.currentTaskId)
}

/** 行的展示状态由任务状态推导；排队是调度期内存状态，提交前失败来自 laneErrors */
export function getLanePhase(lane: BoardLane, tasks: TaskRecord[], queuedLaneIds: string[], laneError?: string | null): LanePhase {
  if (queuedLaneIds.includes(lane.id)) return 'queued'
  const task = getLaneTask(lane, tasks)
  if (!task) return laneError ? 'error' : 'idle'
  if (task.status === 'done') return 'done'
  if (task.status === 'running') return 'running'
  if (task.error === AGENT_STOPPED_MESSAGE) return 'stopped'
  return getTaskRecoveryKind(task) ? 'running' : 'error'
}

/** 行生效的 API 配置：板级选择优先，其次设置中当前启用的配置；模型不在列表时回退到配置的默认模型 */
export function resolveBoardProfile(settings: AppSettings, board: Board): ApiProfile {
  const normalized = normalizeSettings(settings)
  const preferred = board.defaults.profileId
    ? normalized.profiles.find((profile) => profile.id === board.defaults.profileId)
    : undefined
  const base = preferred ?? getActiveApiProfile(normalized)
  const customProvider = getCustomProviderDefinition(normalized, base.provider)
  const models = splitModelList(base.model)
  const model = board.defaults.model && models.includes(board.defaults.model) ? board.defaults.model : undefined
  return resolveApiProfileModel(base, model, customProvider)
}

/**
 * 用现有任务运行器提交一行：先按模型能力预检，再走 submitTask 的 input 入口。
 * 返回任务 id；配置不完整或提交被拒时返回 null（错误提示由调用方或 submitTask 给出）。
 */
export async function submitBoardLane(boardId: string, laneId: string): Promise<string | null> {
  const board = useBoardStore.getState().boards.find((item) => item.id === boardId)
  const lane = board?.lanes.find((item) => item.id === laneId)
  if (!board || !lane) return null

  const appState = useStore.getState()
  const settings = normalizeSettings(appState.settings)
  const profile = resolveBoardProfile(settings, board)
  const customProvider = getCustomProviderDefinition(settings, profile.provider)

  const profileError = validateApiProfile(profile, customProvider)
  if (profileError) {
    appState.showToast(t('taskRunner.completeTheApiConfigurationFirst', { profileError: translateMessage(profileError) }), 'error')
    appState.setShowSettings(true)
    return null
  }
  const unsupportedReason = getImageProfileUnsupportedReason(profile, { customProvider })
  if (unsupportedReason) {
    appState.showToast(unsupportedReason, 'error')
    return null
  }

  const prompt = boardLaneEffectivePrompt(board, lane)
  if (!prompt) throw new Error(t('board.missingPrompt'))

  const inputImages: InputImage[] = []
  for (const imageId of lane.inputImageIds) {
    const dataUrl = await ensureImageCached(imageId)
    if (!dataUrl) throw new Error(t('board.inputImageMissing'))
    inputImages.push({ id: imageId, dataUrl })
  }
  const inputImageUrls = inputImages.map(() => null)
  const requestSettings = createSettingsForApiProfile(settings, profile)
  // 每行只生成一张图，使用板级生图参数（尺寸、质量等）
  const params: TaskParams = { ...DEFAULT_PARAMS, ...board.params, n: 1 }
  const prepared = resolveImageSpec(requestSettings, profile, params, {
    inputImageCount: inputImages.length,
    inputImageUrls,
    hasMask: false,
    formatPolicy: 'draft',
  })
  if (prepared.error) throw new Error(prepared.error)

  const taskIds = await submitTask({
    input: {
      settings: requestSettings,
      prepared,
      prompts: [prompt],
      inputImages,
      inputImageUrls,
      source: { boardId, laneId },
    },
  })
  const taskId = taskIds[0]
  if (!taskId) throw new Error(t('board.submitFailed'))

  const latest = useBoardStore.getState().boards.find((item) => item.id === boardId)?.lanes.find((item) => item.id === laneId)
  if (latest) {
    useBoardStore.getState().updateLane(boardId, laneId, createBoardLaneHistory(latest, taskId))
  }
  return taskId
}

function markTaskStopped(taskId: string) {
  const task = useStore.getState().tasks.find((item) => item.id === taskId)
  if (!task) return
  stopTaskRequest(taskId)
  if (task.status !== 'running' && !getTaskRecoveryKind(task)) return
  const now = Date.now()
  updateTaskInStore(taskId, {
    ...createTaskErrorPatch(task, AGENT_STOPPED_MESSAGE, now),
    elapsed: Math.max(0, now - (task.startedAt ?? task.createdAt)),
  })
}

/** 把调度器的排队/进行中状态同步到板 runtime（只同步仍有效的调度器） */
function syncRuntime(run: BoardRun) {
  if (runs.get(run.boardId) !== run) return
  useBoardStore.getState().setRuntime({
    runningBoardId: run.boardId,
    queuedLaneIds: [...run.queue],
    runningLaneIds: [...run.running],
  })
}

function finalizeRun(run: BoardRun) {
  if (runs.get(run.boardId) !== run) return
  if (run.queue.length || run.running.length || run.workers > 0) return
  runs.delete(run.boardId)
  const store = useBoardStore.getState()
  store.setRuntime({ runningBoardId: null, queuedLaneIds: [], runningLaneIds: [] })
  run.resolveDone()
  if (run.stopped) {
    useStore.getState().showToast(t('board.stopped'), 'info')
    return
  }

  const board = store.boards.find((item) => item.id === run.boardId)
  const tasks = useStore.getState().tasks
  const laneIds = [...run.laneIds]
  const done = laneIds.filter((laneId) => {
    const lane = board?.lanes.find((item) => item.id === laneId)
    return lane ? getLanePhase(lane, tasks, []) === 'done' : false
  }).length
  const failed = laneIds.length - done
  if (laneIds.length === 0) return
  if (failed > 0) {
    useStore.getState().showToast(t('board.finishedWithFailures', { done, failed }), 'warning')
  } else {
    useStore.getState().showToast(t('board.allDone', { count: done }), 'success')
  }
}

/** 按当前板级并发数补足工作协程：新补进来的行（或调大的并发）会立刻开始 */
function pumpWorkers(run: BoardRun) {
  if (run.stopped) return
  if (runs.get(run.boardId) !== run) return
  const board = useBoardStore.getState().boards.find((item) => item.id === run.boardId)
  const concurrency = Math.min(MAX_BOARD_CONCURRENCY, Math.max(1, board?.concurrency ?? 1))
  while (run.workers < concurrency && run.queue.length > 0) {
    run.workers += 1
    void worker(run)
  }
  finalizeRun(run)
}

async function worker(run: BoardRun) {
  try {
    while (!run.stopped) {
      const laneId = run.queue.shift()
      if (!laneId) break
      run.running.push(laneId)
      syncRuntime(run)
      let taskId: string | null = null
      try {
        const exists = useBoardStore.getState().boards.some((item) => item.id === run.boardId && item.lanes.some((lane) => lane.id === laneId))
        if (exists) {
          useBoardStore.getState().setLaneError(laneId, null)
          taskId = await submitBoardLane(run.boardId, laneId)
          if (taskId) {
            run.taskIds.add(taskId)
            if (run.stopped) {
              markTaskStopped(taskId)
            } else {
              await waitForTaskSettled(taskId)
            }
          }
        }
      } catch (err) {
        useBoardStore.getState().setLaneError(laneId, err instanceof Error ? err.message : String(err))
      } finally {
        if (taskId) run.taskIds.delete(taskId)
        run.running = run.running.filter((id) => id !== laneId)
        syncRuntime(run)
      }
    }
  } finally {
    run.workers -= 1
    if (!run.stopped && run.queue.length > 0) pumpWorkers(run)
    else finalizeRun(run)
  }
}

function hasLaneContent(board: Board, lane: BoardLane) {
  return boardLaneEffectivePrompt(board, lane) !== '' || lane.inputImageIds.length > 0
}

/**
 * 生成：不传 laneIds 时生成整块板的所有行（有提示词或参考图的行，已完成的行也重新生成，按板级并发同时跑）；
 * 传 laneIds 时只生成指定的行（逐行点击「生图」走这里）。
 * 调度器运行中再次调用不会被打断：新的行会被补进同一个调度器，有空闲并发槽就立刻开跑，否则排队等待。
 */
export async function runBoardLanes(boardId: string, laneIds?: string[]) {
  const boardState = useBoardStore.getState()
  const board = boardState.boards.find((item) => item.id === boardId)
  if (!board) return

  let run = runs.get(boardId)
  if (!run && boardState.runtime.runningBoardId && boardState.runtime.runningBoardId !== boardId) {
    useStore.getState().showToast(t('board.generationInProgress'), 'info')
    return
  }

  const tasks = useStore.getState().tasks
  const busyLaneIds = run ? [...run.queue, ...run.running] : []
  let targets: BoardLane[]
  if (laneIds) {
    targets = board.lanes.filter((lane) => laneIds.includes(lane.id) && !busyLaneIds.includes(lane.id))
  } else if (run) {
    // 整板调度进行中又点了「全部生成」：只补充还没在跑、没在排队、也未完成的行
    targets = board.lanes.filter((lane) => {
      if (!hasLaneContent(board, lane)) return false
      const phase = getLanePhase(lane, tasks, busyLaneIds)
      return phase !== 'running' && phase !== 'queued' && phase !== 'done'
    })
  } else {
    targets = board.lanes.filter((lane) => hasLaneContent(board, lane))
  }

  if (!targets.length) {
    if (run) return run.done
    useStore.getState().showToast(t('board.nothingToGenerate'), 'info')
    return
  }

  if (!run) {
    let resolveDone!: () => void
    const done = new Promise<void>((resolve) => { resolveDone = resolve })
    run = {
      boardId,
      stopped: false,
      laneIds: new Set<string>(),
      queue: [],
      running: [],
      workers: 0,
      taskIds: new Set<string>(),
      done,
      resolveDone,
    }
    runs.set(boardId, run)
  }

  for (const target of targets) {
    run.queue.push(target.id)
    run.laneIds.add(target.id)
  }
  syncRuntime(run)
  pumpWorkers(run)
  return run.done
}

/** 停止：排队中的行回到待生成，进行中的任务中止并记为已停止，已完成的结果保留 */
export function stopBoard(boardId: string) {
  const run = runs.get(boardId)
  if (!run) {
    useBoardStore.getState().setRuntime({ runningBoardId: null })
    return
  }
  run.stopped = true
  run.queue = []
  for (const taskId of [...run.taskIds]) markTaskStopped(taskId)
  run.taskIds.clear()
  if (runs.get(boardId) === run) {
    useBoardStore.getState().setRuntime({ queuedLaneIds: [], runningLaneIds: [] })
  }
}

/** 仅用于测试：清空调度器的模块级状态 */
export function resetBoardRunnerState() {
  runs.clear()
}
