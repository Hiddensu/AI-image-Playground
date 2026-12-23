import { dbTransaction, STORE_PROMPTS } from '../../lib/idb'
import { isPromptCategoryId } from './types'
import type { PromptEntry } from './types'

/** 数据库里的旧数据或外部写入可能不完整，读出时补齐结构 */
export function normalizePromptEntry(raw: unknown): PromptEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id) return null
  const content = typeof record.content === 'string' ? record.content : ''
  if (!content.trim()) return null
  const now = Date.now()
  const title = typeof record.title === 'string' && record.title.trim()
    ? record.title.trim()
    : content.trim().split('\n')[0].slice(0, 24)
  return {
    id: record.id,
    title,
    content,
    category: isPromptCategoryId(record.category) ? record.category : 'main',
    tags: Array.isArray(record.tags) ? record.tags.filter((tag): tag is string => typeof tag === 'string' && Boolean(tag.trim())).map((tag) => tag.trim()) : [],
    favorite: record.favorite === true,
    usageCount: typeof record.usageCount === 'number' && Number.isFinite(record.usageCount) ? Math.max(0, Math.round(record.usageCount)) : 0,
    lastUsedAt: typeof record.lastUsedAt === 'number' && Number.isFinite(record.lastUsedAt) ? record.lastUsedAt : null,
    createdAt: typeof record.createdAt === 'number' && Number.isFinite(record.createdAt) ? record.createdAt : now,
    updatedAt: typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt) ? record.updatedAt : now,
    ...(typeof record.source === 'string' && record.source.trim() ? { source: record.source.trim() } : {}),
  }
}

export async function getAllPrompts(): Promise<unknown[]> {
  return dbTransaction<unknown[]>(STORE_PROMPTS, 'readonly', (store) => store.getAll())
}

export function putPrompt(prompt: PromptEntry): Promise<IDBValidKey> {
  return dbTransaction(STORE_PROMPTS, 'readwrite', (store) => store.put(prompt))
}

export function deletePrompt(id: string): Promise<undefined> {
  return dbTransaction(STORE_PROMPTS, 'readwrite', (store) => store.delete(id))
}

export async function putPrompts(prompts: PromptEntry[]): Promise<void> {
  for (const prompt of prompts) await putPrompt(prompt)
}

export function clearPrompts(): Promise<undefined> {
  return dbTransaction(STORE_PROMPTS, 'readwrite', (store) => store.clear())
}
