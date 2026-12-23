import { create } from 'zustand'
import { genId } from '../../store/state'
import { t } from '../../lib/i18n'
import { setBoardImageReferenceProvider } from '../../lib/imageReferences'
import { deleteUnreferencedImageIds } from '../../store/helpers'
import { DEFAULT_PARAMS } from '../../types'
import type { TaskParams } from '../../types'
import { clearBoards as dbClearBoards, deleteBoard as dbDeleteBoard, putBoard } from './boardRepo'
import type { Board, BoardLane } from './types'

const SAVE_DEBOUNCE_MS = 250
const MAX_HISTORY_TASKS = 10
export const MAX_BOARD_CONCURRENCY = 8

export interface BoardRuntime {
  /** 正在整板调度的板；单行生成时也会短暂占用，用于防止重复提交 */
  runningBoardId: string | null
  queuedLaneIds: string[]
  runningLaneIds: string[]
  /** 提交前失败（如缺少提示词、能力不支持）的行级错误，不产生任务记录 */
  laneErrors: Record<string, string>
}

export const EMPTY_BOARD_RUNTIME: BoardRuntime = { runningBoardId: null, queuedLaneIds: [], runningLaneIds: [], laneErrors: {} }

interface BoardStoreState {
  boards: Board[]
  activeBoardId: string | null
  loaded: boolean
  runtime: BoardRuntime
  load: () => Promise<void>
  createBoard: (name?: string) => Promise<string>
  setActiveBoard: (id: string) => void
  addLane: (boardId: string, lane?: { name?: string; inputImageIds?: string[]; prompt?: string | null }) => string | null
  updateLane: (boardId: string, laneId: string, patch: Partial<BoardLane>) => void
  removeLane: (boardId: string, laneId: string) => void
  duplicateLane: (boardId: string, laneId: string) => void
  setDefaultPrompt: (boardId: string, prompt: string) => void
  fillAllPrompts: (boardId: string) => number
  setBoardModel: (boardId: string, profileId: string | null, model: string | null) => void
  setBoardParams: (boardId: string, patch: Partial<TaskParams>) => void
  setConcurrency: (boardId: string, concurrency: number) => void
  setRuntime: (patch: Partial<BoardRuntime>) => void
  setLaneError: (laneId: string, error: string | null) => void
  resetAll: () => Promise<void>
}

const pendingSaves = new Map<string, ReturnType<typeof setTimeout>>()

function scheduleSave(board: Board) {
  const existing = pendingSaves.get(board.id)
  if (existing) clearTimeout(existing)
  pendingSaves.set(board.id, setTimeout(() => {
    pendingSaves.delete(board.id)
    void putBoard(board).catch((err) => console.warn('保存流水线失败', err))
  }, SAVE_DEBOUNCE_MS))
}

function omitLaneError(laneErrors: Record<string, string>, laneId: string) {
  if (!(laneId in laneErrors)) return laneErrors
  const next = { ...laneErrors }
  delete next[laneId]
  return next
}

type GetState = () => BoardStoreState
type SetState = (partial: Partial<BoardStoreState> | ((state: BoardStoreState) => Partial<BoardStoreState>)) => void

function updateBoard(get: GetState, set: SetState, boardId: string, mutate: (board: Board) => Board) {
  const board = get().boards.find((item) => item.id === boardId)
  if (!board) return null
  const next: Board = { ...mutate(board), updatedAt: Date.now() }
  set((state) => ({ boards: state.boards.map((item) => (item.id === boardId ? next : item)) }))
  scheduleSave(next)
  return next
}

let loadPromise: Promise<void> | null = null

/** 创建一块干净的初始流水线板：仅一行空白待生成行，不含参考图、提示词与历史任务引用 */
export function createFreshBoard(name?: string): Board {
  const now = Date.now()
  return {
    id: genId(),
    name: name?.trim() || t('board.defaultBoardName'),
    defaultPrompt: '',
    defaults: { profileId: null, model: null },
    params: { ...DEFAULT_PARAMS },
    concurrency: 3,
    lanes: [{
      id: genId(),
      name: t('board.laneDefaultName', { index: 1 }),
      inputImageIds: [],
      prompt: null,
      updatedAt: now,
    }],
    createdAt: now,
    updatedAt: now,
  }
}

export const useBoardStore = create<BoardStoreState>()((set, get) => ({
  boards: [],
  activeBoardId: null,
  loaded: false,
  runtime: EMPTY_BOARD_RUNTIME,

  load: () => {
    if (loadPromise) return loadPromise
    loadPromise = (async () => {
      // 每次重新打开应用都回到干净的空白流水线；历史图片、提示词与 API 配置保存在独立任务库中，不受影响
      for (const timer of pendingSaves.values()) clearTimeout(timer)
      pendingSaves.clear()
      try {
        await dbClearBoards()
      } catch (err) {
        console.warn('清空旧流水线失败', err)
      }
      const fresh = createFreshBoard()
      try {
        await putBoard(fresh)
      } catch (err) {
        console.warn('保存流水线失败', err)
      }
      set({ boards: [fresh], activeBoardId: fresh.id, loaded: true })
    })().catch((err) => {
      console.warn('初始化流水线失败', err)
      loadPromise = null
      set({ loaded: true })
    })
    return loadPromise
  },

  createBoard: async (name) => {
    const board = createFreshBoard(name)
    set((state) => ({ boards: [...state.boards, board], activeBoardId: board.id }))
    try {
      await putBoard(board)
    } catch (err) {
      console.warn('保存流水线失败', err)
    }
    return board.id
  },

  setActiveBoard: (id) => {
    if (get().boards.some((board) => board.id === id)) set({ activeBoardId: id })
  },

  addLane: (boardId, lane) => {
    const board = get().boards.find((item) => item.id === boardId)
    if (!board) return null
    const now = Date.now()
    const nextLane: BoardLane = {
      id: genId(),
      name: lane?.name?.trim() || t('board.laneDefaultName', { index: board.lanes.length + 1 }),
      inputImageIds: lane?.inputImageIds ?? [],
      prompt: lane?.prompt ?? null,
      updatedAt: now,
    }
    updateBoard(get, set, boardId, (current) => ({ ...current, lanes: [...current.lanes, nextLane] }))
    return nextLane.id
  },

  updateLane: (boardId, laneId, patch) => {
    updateBoard(get, set, boardId, (board) => ({
      ...board,
      lanes: board.lanes.map((lane) => (lane.id === laneId ? { ...lane, ...patch, updatedAt: Date.now() } : lane)),
    }))
  },

  removeLane: (boardId, laneId) => {
    const board = get().boards.find((item) => item.id === boardId)
    const lane = board?.lanes.find((item) => item.id === laneId)
    if (!board || !lane) return
    updateBoard(get, set, boardId, (current) => ({ ...current, lanes: current.lanes.filter((item) => item.id !== laneId) }))
    set((state) => ({
      runtime: {
        ...state.runtime,
        queuedLaneIds: state.runtime.queuedLaneIds.filter((id) => id !== laneId),
        runningLaneIds: state.runtime.runningLaneIds.filter((id) => id !== laneId),
        laneErrors: omitLaneError(state.runtime.laneErrors, laneId),
      },
    }))
    // 仍被任务或其它行引用的图片会保留，只有不再被引用的输入图才会被清理
    void deleteUnreferencedImageIds(lane.inputImageIds).catch((err) => console.warn('清理流水线图片失败', err))
  },

  duplicateLane: (boardId, laneId) => {
    const board = get().boards.find((item) => item.id === boardId)
    const index = board?.lanes.findIndex((item) => item.id === laneId) ?? -1
    if (!board || index < 0) return
    const source = board.lanes[index]
    const copy: BoardLane = {
      id: genId(),
      name: t('board.duplicatedLaneName', { name: source.name }),
      inputImageIds: [...source.inputImageIds],
      prompt: source.prompt,
      updatedAt: Date.now(),
    }
    updateBoard(get, set, boardId, (current) => {
      const lanes = [...current.lanes]
      lanes.splice(index + 1, 0, copy)
      return { ...current, lanes }
    })
  },

  setDefaultPrompt: (boardId, prompt) => {
    updateBoard(get, set, boardId, (board) => ({ ...board, defaultPrompt: prompt }))
  },

  fillAllPrompts: (boardId) => {
    const board = get().boards.find((item) => item.id === boardId)
    const text = board?.defaultPrompt.trim()
    if (!board || !text) return 0
    updateBoard(get, set, boardId, (current) => ({
      ...current,
      lanes: current.lanes.map((lane) => ({ ...lane, prompt: text, updatedAt: Date.now() })),
    }))
    return board.lanes.length
  },

  setBoardModel: (boardId, profileId, model) => {
    updateBoard(get, set, boardId, (board) => ({ ...board, defaults: { profileId, model } }))
  },

  setBoardParams: (boardId, patch) => {
    updateBoard(get, set, boardId, (board) => ({
      ...board,
      params: { ...DEFAULT_PARAMS, ...board.params, ...patch, n: 1 },
    }))
  },

  setConcurrency: (boardId, concurrency) => {
    const value = Math.min(MAX_BOARD_CONCURRENCY, Math.max(1, Math.round(concurrency)))
    updateBoard(get, set, boardId, (board) => ({ ...board, concurrency: value }))
  },

  setRuntime: (patch) => set((state) => ({ runtime: { ...state.runtime, ...patch } })),

  setLaneError: (laneId, error) => set((state) => ({
    runtime: {
      ...state.runtime,
      laneErrors: error ? { ...state.runtime.laneErrors, [laneId]: error } : omitLaneError(state.runtime.laneErrors, laneId),
    },
  })),

  resetAll: async () => {
    for (const timer of pendingSaves.values()) clearTimeout(timer)
    pendingSaves.clear()
    set({ boards: [], activeBoardId: null, runtime: EMPTY_BOARD_RUNTIME })
    try {
      await dbClearBoards()
    } catch (err) {
      console.warn('清空流水线失败', err)
    }
    await get().createBoard()
  },
}))

export function getActiveBoard(state: BoardStoreState = useBoardStore.getState()) {
  return state.boards.find((board) => board.id === state.activeBoardId) ?? state.boards[0] ?? null
}

export function boardLaneEffectivePrompt(board: Pick<Board, 'defaultPrompt'>, lane: Pick<BoardLane, 'prompt'>) {
  return (lane.prompt ?? '').trim() || board.defaultPrompt.trim()
}

/** 删除整块板时清理其行引用的输入图片（仍被任务使用的会保留） */
export async function removeBoard(boardId: string) {
  const board = useBoardStore.getState().boards.find((item) => item.id === boardId)
  if (!board) return
  const imageIds = board.lanes.flatMap((lane) => lane.inputImageIds)
  for (const timer of pendingSaves.values()) clearTimeout(timer)
  pendingSaves.delete(boardId)
  useBoardStore.setState((state) => ({
    boards: state.boards.filter((item) => item.id !== boardId),
    activeBoardId: state.activeBoardId === boardId ? state.boards.find((item) => item.id !== boardId)?.id ?? null : state.activeBoardId,
  }))
  try {
    await dbDeleteBoard(boardId)
  } catch (err) {
    console.warn('删除流水线失败', err)
  }
  await deleteUnreferencedImageIds(imageIds).catch((err) => console.warn('清理流水线图片失败', err))
}

export function createBoardLaneHistory(existing: Pick<BoardLane, 'currentTaskId' | 'historyTaskIds'>, nextTaskId: string) {
  return {
    currentTaskId: nextTaskId,
    historyTaskIds: existing.currentTaskId
      ? [existing.currentTaskId, ...(existing.historyTaskIds ?? [])].slice(0, MAX_HISTORY_TASKS)
      : existing.historyTaskIds ?? [],
  }
}

setBoardImageReferenceProvider(function* () {
  for (const board of useBoardStore.getState().boards) {
    for (const lane of board.lanes) {
      yield* lane.inputImageIds
    }
  }
})
