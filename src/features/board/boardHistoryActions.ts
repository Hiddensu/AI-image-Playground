import type { TaskRecord } from '../../types'
import { ensureImageCached } from '../../lib/imageCache'
import { replaceImageMentionsForApi, stripImageMentionMarkers } from '../../lib/promptImageMentions'
import { splitModelList } from '../../providers/profileConfig'
import { t } from '../../lib/i18n'
import { useStore } from '../../store/state'
import { getActiveBoard, useBoardStore } from './boardStore'
import type { Board } from './types'

/** 历史任务的提示词可能含编辑器图片引用标记，转为流水线可读的「图1」文本 */
function promptForLane(prompt: string, imageCount: number) {
  return stripImageMentionMarkers(replaceImageMentionsForApi(prompt, imageCount, (index) => `图${index + 1}`)).trim()
}

async function filterExistingImageIds(ids: string[] | undefined) {
  const existing: string[] = []
  for (const id of ids ?? []) {
    if (!id || existing.includes(id)) continue
    if (await ensureImageCached(id)) existing.push(id)
  }
  return existing
}

/** 优先复用流水线里的空白行（无参考图、无提示词、无任务引用），否则新增一行 */
function findReusableBlankLane(board: Board) {
  return board.lanes.find((lane) =>
    lane.inputImageIds.length === 0
    && !(lane.prompt ?? '').trim()
    && !lane.currentTaskId
    && !lane.historyTaskIds?.length) ?? null
}

function placeLaneInActiveBoard(input: { inputImageIds: string[]; prompt: string | null }) {
  const board = getActiveBoard(useBoardStore.getState())
  if (!board) return null
  const blank = findReusableBlankLane(board)
  if (blank) {
    useBoardStore.getState().updateLane(board.id, blank.id, {
      inputImageIds: input.inputImageIds,
      prompt: input.prompt,
    })
    return { boardId: board.id, laneId: blank.id }
  }
  const laneId = useBoardStore.getState().addLane(board.id, input)
  return laneId ? { boardId: board.id, laneId } : null
}

function focusLane(laneId: string) {
  if (typeof document === 'undefined') return
  setTimeout(() => {
    const element = document.querySelector<HTMLElement>(`[data-lane-card-id="${laneId}"]`)
    element?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, 80)
}

async function ensureBoardReady() {
  const state = useBoardStore.getState()
  if (!state.loaded) await state.load()
}

/** 沿用历史任务的 API 配置、模型与生图参数，避免恢复到流水线后参数变化 */
function inheritTaskConfigInBoard(task: TaskRecord, boardId: string) {
  const settings = useStore.getState().settings
  const taskProfile = task.apiProfileId ? settings.profiles.find((profile) => profile.id === task.apiProfileId) : undefined
  const activeProfile = settings.profiles.find((profile) => profile.id === settings.activeProfileId) ?? settings.profiles[0]
  let profileId: string | null = null
  let model: string | null = null
  if (taskProfile && task.apiModel && splitModelList(taskProfile.model).includes(task.apiModel)) {
    profileId = taskProfile.id
    model = task.apiModel
  } else if (activeProfile && task.apiModel && splitModelList(activeProfile.model).includes(task.apiModel)) {
    profileId = activeProfile.id
    model = task.apiModel
  }
  useBoardStore.getState().setBoardModel(boardId, profileId, model)
  useBoardStore.getState().setBoardParams(boardId, task.params)
}

/** 历史页「复用配置」：把任务的参考图、提示词、模型与生图参数恢复到流水线行并切到流水线 */
export async function reuseTaskInBoard(task: TaskRecord) {
  await ensureBoardReady()
  const inputImageIds = await filterExistingImageIds(task.inputImageIds)
  const prompt = promptForLane(task.prompt, task.inputImageIds.length) || null
  const placed = placeLaneInActiveBoard({ inputImageIds, prompt })
  if (!placed) return

  inheritTaskConfigInBoard(task, placed.boardId)

  const store = useStore.getState()
  store.setAppMode('board')
  store.showToast(t('history.reusedToPipeline'), 'success')
  focusLane(placed.laneId)
}

/** 历史页「编辑输出」：打开批注编辑器，在该任务的输出图上标注要修改的位置 */
export async function editTaskOutputsInBoard(task: TaskRecord) {
  const outputImageIds = await filterExistingImageIds(task.outputImages)
  const store = useStore.getState()
  if (!outputImageIds.length) {
    store.showToast(t('history.noReusableOutput'), 'error')
    return
  }
  store.setAnnotationEditor({ target: 'taskOutput', taskId: task.id })
}

/** 流水线参考图右键「编辑」：打开批注编辑器，在该参考图上标注要修改的位置 */
export async function editLaneInputInBoard(input: { boardId: string; laneId: string; imageId: string }) {
  await ensureBoardReady()
  const board = useBoardStore.getState().boards.find((item) => item.id === input.boardId)
  const lane = board?.lanes.find((item) => item.id === input.laneId)
  if (!board || !lane || !lane.inputImageIds.includes(input.imageId)) {
    useStore.getState().showToast(t('history.editTargetMissing'), 'error')
    return
  }
  const store = useStore.getState()
  store.setAnnotationEditor({ target: 'laneInput', ...input })
}

/** 流水线参考图批注完成后：用标注叠加图替换该参考图、用修改指令覆盖本行提示词，停留流水线等用户点生成 */
export function applyAnnotatedEditToLaneInput(input: {
  boardId: string
  laneId: string
  imageId: string
  nextImageId: string
  prompt: string
}) {
  const board = useBoardStore.getState().boards.find((item) => item.id === input.boardId)
  const lane = board?.lanes.find((item) => item.id === input.laneId)
  if (!board || !lane) {
    useStore.getState().showToast(t('history.editTargetMissing'), 'error')
    return false
  }
  const index = lane.inputImageIds.indexOf(input.imageId)
  const inputImageIds = index >= 0
    ? lane.inputImageIds.map((id, i) => (i === index ? input.nextImageId : id))
    : [...lane.inputImageIds, input.nextImageId]
  useBoardStore.getState().updateLane(input.boardId, input.laneId, { inputImageIds, prompt: input.prompt })
  useBoardStore.getState().setLaneError(input.laneId, null)

  const store = useStore.getState()
  store.setAnnotationEditor(null)
  store.setAppMode('board')
  store.showToast(t('history.editAppliedToLane'), 'success')
  focusLane(input.laneId)
  return true
}

/** 批注编辑器「填入流水线」：用标注叠加图当参考图、整理好的修改指令当提示词，新增/复用一行并切回流水线（不自动生图） */
export async function applyAnnotatedEditToBoard(task: TaskRecord, input: { imageId: string; prompt: string }) {
  await ensureBoardReady()
  const placed = placeLaneInActiveBoard({ inputImageIds: [input.imageId], prompt: input.prompt })
  if (!placed) return false

  inheritTaskConfigInBoard(task, placed.boardId)

  const store = useStore.getState()
  store.setAnnotationEditor(null)
  store.setAppMode('board')
  store.showToast(t('history.editAddedToPipeline'), 'success')
  focusLane(placed.laneId)
  return true
}
