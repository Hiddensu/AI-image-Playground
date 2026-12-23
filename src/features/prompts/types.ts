/** 本地提示词库：电商图等可复用提示词，支持单一分类 + 多标签 */
export const PROMPT_CATEGORY_IDS = ['main', 'detail', 'model', 'scene', 'retouch'] as const

export type PromptCategoryId = (typeof PROMPT_CATEGORY_IDS)[number]

export interface PromptEntry {
  id: string
  title: string
  content: string
  category: PromptCategoryId
  tags: string[]
  favorite: boolean
  usageCount: number
  lastUsedAt: number | null
  createdAt: number
  updatedAt: number
  /** 内置条目的参考来源，例如 prompts.chat */
  source?: string
}

export interface PromptDraft {
  title: string
  content: string
  category: PromptCategoryId
  tags: string[] | string
  source?: string
}

/** 提示词库弹窗的填充目标：流水线某一行的提示词，或板级默认提示词 */
export type PromptPickerTarget =
  | { kind: 'lane'; boardId: string; laneId: string; laneIndex: number }
  | { kind: 'default'; boardId: string }

export function isPromptCategoryId(value: unknown): value is PromptCategoryId {
  return typeof value === 'string' && (PROMPT_CATEGORY_IDS as readonly string[]).includes(value)
}

/** 从提示词库填入时的两种方式：替换目标提示词，或接在原有提示词后面 */
export type PromptFillMode = 'replace' | 'append'
