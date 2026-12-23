import { create } from 'zustand'
import { deletePrompt as dbDeletePrompt, getAllPrompts, putPrompt, putPrompts } from './promptRepo'
import { normalizePromptEntry } from './promptRepo'
import { createSeedPrompts } from './seedPrompts'
import type { PromptDraft, PromptEntry, PromptPickerTarget } from './types'

export const PROMPT_LIBRARY_SEED_KEY = 'prompt-library-seeded-v1'

function newPromptId() {
  return `prompt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function hasSeeded() {
  try {
    return localStorage.getItem(PROMPT_LIBRARY_SEED_KEY) === '1'
  } catch {
    return false
  }
}

function markSeeded() {
  try {
    localStorage.setItem(PROMPT_LIBRARY_SEED_KEY, '1')
  } catch {
    // 无法写入标记时，下次启动会再次检查库是否为空，存有条目时不会重复写入内置提示词
  }
}

export function normalizePromptTags(tags: string[] | string): string[] {
  const list = Array.isArray(tags) ? tags : tags.split(/[,，]/)
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of list) {
    const tag = raw.trim()
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    result.push(tag)
  }
  return result
}

export function derivePromptTitle(content: string) {
  return content.trim().split('\n')[0].trim().slice(0, 24)
}

interface PromptLibraryState {
  entries: PromptEntry[]
  loaded: boolean
  loading: boolean
  /** 当前提示词库弹窗的填充目标；与 createDraft 二选一 */
  picker: PromptPickerTarget | null
  /** 从当前提示词「存入提示词库」时直接打开新建表单 */
  createDraft: { content: string } | null
  load: () => Promise<void>
  openPicker: (target: PromptPickerTarget) => void
  openCreateDraft: (content: string) => void
  closeModal: () => void
  addPrompt: (input: PromptDraft) => PromptEntry
  updatePrompt: (id: string, patch: Partial<PromptDraft>) => void
  removePrompt: (id: string) => void
  toggleFavorite: (id: string) => void
  recordUse: (id: string) => void
}

let loadPromise: Promise<void> | null = null

export const usePromptLibraryStore = create<PromptLibraryState>()((set, get) => ({
  entries: [],
  loaded: false,
  loading: false,
  picker: null,
  createDraft: null,

  load: () => {
    if (get().loaded) return Promise.resolve()
    if (loadPromise) return loadPromise
    set({ loading: true })
    loadPromise = (async () => {
      try {
        const raw = await getAllPrompts()
        let entries = raw.map(normalizePromptEntry).filter((entry): entry is PromptEntry => Boolean(entry))
        // 首次使用（库为空且未初始化过）写入内置电商图提示词；用户删空后不会再次自动写入
        if (!entries.length && !hasSeeded()) {
          entries = createSeedPrompts()
          try {
            await putPrompts(entries)
          } catch (err) {
            console.warn('写入内置提示词失败', err)
          }
          markSeeded()
        }
        set({ entries, loaded: true })
      } catch (err) {
        console.warn('读取提示词库失败', err)
        set({ loaded: true })
      } finally {
        set({ loading: false })
      }
    })().finally(() => {
      loadPromise = null
    })
    return loadPromise
  },

  openPicker: (target) => {
    set({ picker: target, createDraft: null })
    void get().load()
  },

  openCreateDraft: (content) => {
    set({ picker: null, createDraft: { content } })
    void get().load()
  },

  closeModal: () => set({ picker: null, createDraft: null }),

  addPrompt: (input) => {
    const now = Date.now()
    const content = input.content.trim()
    const entry: PromptEntry = {
      id: newPromptId(),
      title: input.title.trim() || derivePromptTitle(content),
      content,
      category: input.category,
      tags: normalizePromptTags(input.tags),
      favorite: false,
      usageCount: 0,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
      ...(input.source?.trim() ? { source: input.source.trim() } : {}),
    }
    set((state) => ({ entries: [entry, ...state.entries] }))
    void putPrompt(entry).catch((err) => console.warn('保存提示词失败', err))
    return entry
  },

  updatePrompt: (id, patch) => {
    let next: PromptEntry | null = null
    set((state) => ({
      entries: state.entries.map((entry) => {
        if (entry.id !== id) return entry
        next = {
          ...entry,
          ...(patch.title !== undefined ? { title: patch.title.trim() || derivePromptTitle(patch.content ?? entry.content) } : {}),
          ...(patch.content !== undefined ? { content: patch.content.trim() } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.tags !== undefined ? { tags: normalizePromptTags(patch.tags) } : {}),
          ...(patch.source !== undefined ? { source: patch.source.trim() || undefined } : {}),
          updatedAt: Date.now(),
        }
        return next
      }),
    }))
    if (next) void putPrompt(next).catch((err) => console.warn('保存提示词失败', err))
  },

  removePrompt: (id) => {
    set((state) => ({ entries: state.entries.filter((entry) => entry.id !== id) }))
    void dbDeletePrompt(id).catch((err) => console.warn('删除提示词失败', err))
  },

  toggleFavorite: (id) => {
    let next: PromptEntry | null = null
    set((state) => ({
      entries: state.entries.map((entry) => {
        if (entry.id !== id) return entry
        next = { ...entry, favorite: !entry.favorite, updatedAt: Date.now() }
        return next
      }),
    }))
    if (next) void putPrompt(next).catch((err) => console.warn('保存提示词失败', err))
  },

  recordUse: (id) => {
    let next: PromptEntry | null = null
    set((state) => ({
      entries: state.entries.map((entry) => {
        if (entry.id !== id) return entry
        next = { ...entry, usageCount: entry.usageCount + 1, lastUsedAt: Date.now() }
        return next
      }),
    }))
    if (next) void putPrompt(next).catch((err) => console.warn('保存提示词失败', err))
  },
}))
