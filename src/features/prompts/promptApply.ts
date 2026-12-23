import { t } from '../../lib/i18n'
import { useStore } from '../../store/state'
import { useBoardStore } from '../board/boardStore'
import { usePromptLibraryStore } from './promptLibraryStore'
import type { PromptEntry, PromptFillMode, PromptPickerTarget } from './types'

export interface AppliedPromptFill {
  target: PromptPickerTarget
  previousPrompt: string | null
  appliedPrompt: string
}

export function buildFilledPrompt(current: string | null | undefined, content: string, mode: PromptFillMode) {
  const next = content.trim()
  if (mode === 'append' && current?.trim()) return `${current.trimEnd()}\n${next}`
  return next
}

/** 读取当前填充目标已有的提示词，用于弹窗顶部展示 */
export function getTargetPrompt(target: PromptPickerTarget): string {
  const board = useBoardStore.getState().boards.find((item) => item.id === target.boardId)
  if (!board) return ''
  if (target.kind === 'default') return board.defaultPrompt
  return board.lanes.find((lane) => lane.id === target.laneId)?.prompt ?? ''
}

export function describePickerTarget(target: PromptPickerTarget) {
  return target.kind === 'lane'
    ? t('promptLibrary.targetLane', { index: target.laneIndex })
    : t('promptLibrary.targetDefault')
}

/**
 * 把提示词库里的条目填入当前目标（行提示词或默认提示词），并关闭弹窗。
 * 替换/追加后给出带「撤销」的成功提示；若目标行/板已不存在则报错并关闭。
 */
export function fillPromptFromLibrary(entry: PromptEntry, mode: PromptFillMode): AppliedPromptFill | null {
  const library = usePromptLibraryStore.getState()
  const target = library.picker
  if (!target) return null
  const showToast = useStore.getState().showToast

  let previousPrompt: string | null
  let appliedPrompt: string
  if (target.kind === 'lane') {
    const board = useBoardStore.getState().boards.find((item) => item.id === target.boardId)
    const lane = board?.lanes.find((item) => item.id === target.laneId)
    if (!board || !lane) {
      showToast(t('promptLibrary.targetMissing'), 'error')
      library.closeModal()
      return null
    }
    previousPrompt = lane.prompt
    appliedPrompt = buildFilledPrompt(lane.prompt, entry.content, mode)
    useBoardStore.getState().updateLane(target.boardId, target.laneId, { prompt: appliedPrompt })
  } else {
    const board = useBoardStore.getState().boards.find((item) => item.id === target.boardId)
    if (!board) {
      showToast(t('promptLibrary.targetMissing'), 'error')
      library.closeModal()
      return null
    }
    previousPrompt = board.defaultPrompt
    appliedPrompt = buildFilledPrompt(board.defaultPrompt, entry.content, mode)
    useBoardStore.getState().setDefaultPrompt(target.boardId, appliedPrompt)
  }

  library.recordUse(entry.id)
  library.closeModal()

  const applied: AppliedPromptFill = { target, previousPrompt, appliedPrompt }
  showToast(
    t(mode === 'append' ? 'promptLibrary.appendedToast' : 'promptLibrary.filledToast', { title: entry.title }),
    'success',
    {
      duration: 6000,
      action: {
        label: t('promptLibrary.undo'),
        onClick: () => { undoPromptFill(applied) },
      },
    },
  )
  return applied
}

/** 撤销刚才的填入：仅当提示词仍是填入后的内容时才恢复，避免覆盖用户后续手动修改 */
export function undoPromptFill(fill: AppliedPromptFill): boolean {
  const { target, previousPrompt, appliedPrompt } = fill
  if (target.kind === 'lane') {
    const board = useBoardStore.getState().boards.find((item) => item.id === target.boardId)
    const lane = board?.lanes.find((item) => item.id === target.laneId)
    if (!board || !lane || (lane.prompt ?? '') !== appliedPrompt) return false
    useBoardStore.getState().updateLane(target.boardId, target.laneId, { prompt: previousPrompt })
    return true
  }
  const board = useBoardStore.getState().boards.find((item) => item.id === target.boardId)
  if (!board || board.defaultPrompt !== appliedPrompt) return false
  useBoardStore.getState().setDefaultPrompt(target.boardId, previousPrompt ?? '')
  return true
}
