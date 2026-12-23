import { dbTransaction, STORE_BOARDS } from '../../lib/idb'
import { DEFAULT_PARAMS } from '../../types'
import type { TaskParams } from '../../types'
import type { Board, BoardLane } from './types'

const MAX_CONCURRENCY = 8
const DEFAULT_CONCURRENCY = 3
const BOARD_PARAM_KEYS: Array<keyof TaskParams> = [
  'size', 'aspect_ratio', 'resolution', 'quality', 'complexity', 'output_format', 'output_compression',
  'moderation', 'safety_tolerance', 'n', 'transparent_output', 'background', 'watermark',
  'google_search', 'image_search', 'thinking_level', 'frame_count', 'frame_duration_ms',
]

/** 板级参数缺失时补默认值，只取已知键，n 固定为 1（每行一次只生成一张） */
function normalizeBoardParams(raw: unknown): TaskParams {
  const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const params: TaskParams = { ...DEFAULT_PARAMS }
  for (const key of BOARD_PARAM_KEYS) {
    if (source[key] !== undefined) (params as unknown as Record<string, unknown>)[key] = source[key]
  }
  params.n = 1
  return params
}

function normalizeLane(raw: unknown): BoardLane | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id) return null
  const now = Date.now()
  return {
    id: record.id,
    name: typeof record.name === 'string' && record.name.trim() ? record.name : 'Lane',
    inputImageIds: Array.isArray(record.inputImageIds) ? record.inputImageIds.filter((id): id is string => typeof id === 'string' && Boolean(id)) : [],
    prompt: typeof record.prompt === 'string' ? record.prompt : null,
    ...(typeof record.currentTaskId === 'string' && record.currentTaskId ? { currentTaskId: record.currentTaskId } : {}),
    ...(Array.isArray(record.historyTaskIds) ? { historyTaskIds: record.historyTaskIds.filter((id): id is string => typeof id === 'string') } : {}),
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : now,
  }
}

/** 数据库里的旧数据、外部写入都可能不完整，读出时补齐结构 */
export function normalizeBoard(raw: unknown): Board | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id) return null
  const now = Date.now()
  const defaults = record.defaults && typeof record.defaults === 'object' ? record.defaults as Record<string, unknown> : {}
  const concurrency = typeof record.concurrency === 'number' && Number.isFinite(record.concurrency)
    ? Math.min(MAX_CONCURRENCY, Math.max(1, Math.round(record.concurrency)))
    : DEFAULT_CONCURRENCY
  return {
    id: record.id,
    name: typeof record.name === 'string' && record.name.trim() ? record.name : 'Board',
    defaultPrompt: typeof record.defaultPrompt === 'string' ? record.defaultPrompt : '',
    defaults: {
      profileId: typeof defaults.profileId === 'string' ? defaults.profileId : null,
      model: typeof defaults.model === 'string' ? defaults.model : null,
    },
    concurrency,
    params: normalizeBoardParams(record.params),
    lanes: Array.isArray(record.lanes) ? record.lanes.map(normalizeLane).filter((lane): lane is BoardLane => Boolean(lane)) : [],
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : now,
    updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : now,
  }
}

/** 读出的数据可能是旧版本或被外部改写，交给 normalizeBoard 校验 */
export async function getAllBoards(): Promise<unknown[]> {
  return dbTransaction<unknown[]>(STORE_BOARDS, 'readonly', (store) => store.getAll())
}

export function putBoard(board: Board): Promise<IDBValidKey> {
  return dbTransaction(STORE_BOARDS, 'readwrite', (store) => store.put(board))
}

export function deleteBoard(id: string): Promise<undefined> {
  return dbTransaction(STORE_BOARDS, 'readwrite', (store) => store.delete(id))
}

export function clearBoards(): Promise<undefined> {
  return dbTransaction(STORE_BOARDS, 'readwrite', (store) => store.clear())
}
