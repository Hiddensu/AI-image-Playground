import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import { useStore } from '../../../store/state'
import type { ToastType } from '../../../store/state'
import { createInputImageFromFile } from '../../../runtime/dataTransfer'
import { deleteUnreferencedImageIds } from '../../../store/helpers'
import { downloadImageIds, notifyDownloadResult } from '../../../lib/downloadImages'
import { sanitizeFileNamePart } from '../../../lib/exportFileName'
import { t, translateMessage } from '../../../lib/i18n'
import { openExternal } from '../../../lib/platform'
import { getAgentTextApiProfile } from '../../../store/settingsSchema'
import { isPromptOptimizerConfigured, optimizePrompt } from '../../../lib/promptOptimizer/optimizePrompt'
import { usePromptLibraryStore } from '../../prompts/promptLibraryStore'
import { BookmarkPlusIcon, PromptLibraryIcon } from '../../../components/icons'
import { useBoardStore } from '../boardStore'
import { getLanePhase, runBoardLanes } from '../boardRunner'
import { downloadRemoteImages, notifyRemoteDownloadResult } from '../remoteOutput'
import type { LanePhase } from '../boardRunner'
import type { Board, BoardLane, BoardPreviewTarget } from '../types'
import { useImageSrc } from './useImageSrc'

interface LaneCardProps {
  board: Board
  lane: BoardLane
  index: number
  queued: boolean
  laneError?: string
  onPreview: (target: BoardPreviewTarget, caption: string) => void
}

const CARD_PHASE_CLASS: Record<LanePhase, string> = {
  idle: 'border-line',
  queued: 'border-tint-amber',
  running: 'border-tone-blue/40',
  done: 'border-tint-green',
  stopped: 'border-line',
  error: 'border-tint-red',
}

const PILL_PHASE_CLASS: Record<LanePhase, string> = {
  idle: 'bg-fill text-fg-muted',
  queued: 'bg-tint-amber text-tone-amber',
  running: 'bg-tint-blue text-tone-blue',
  done: 'bg-tint-green text-tone-green',
  stopped: 'bg-fill text-fg-secondary',
  error: 'bg-tint-red text-tone-red',
}

function phaseLabel(phase: LanePhase) {
  if (phase === 'queued') return t('board.statusQueued')
  if (phase === 'running') return t('board.statusRunning')
  if (phase === 'done') return t('board.statusDone')
  if (phase === 'stopped') return t('board.statusStopped')
  if (phase === 'error') return t('board.statusError')
  return t('board.statusIdle')
}

function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <span className={`inline-block shrink-0 animate-spin rounded-full border-2 border-line border-t-tone-blue ${className}`} />
}

function IconButton({ label, onClick, disabled, tone = 'normal', children }: {
  label: string
  onClick: () => void
  disabled?: boolean
  tone?: 'normal' | 'danger'
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md p-1.5 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${tone === 'danger' ? 'text-fg-muted hover:bg-danger-soft hover:text-tone-red' : 'text-fg-muted hover:bg-fill hover:text-fg'}`}
    >
      {children}
    </button>
  )
}

/** 单行最多可挂的参考图数量，与 3×3 的 1:1 缩略图网格对齐 */
const MAX_INPUT_IMAGES = 9

function InputThumb({ imageId, index, onPreview, onRemove }: {
  imageId: string
  /** 在参考图列表中的顺序（从 0 开始），用于展示“图1 / 图2”序列标记 */
  index: number
  onPreview: (imageId: string) => void
  onRemove: (imageId: string) => void
}) {
  const src = useImageSrc(imageId)
  return (
    <div className="relative aspect-square overflow-hidden bg-fill">
      {src ? (
        <button type="button" onClick={() => onPreview(imageId)} className="block h-full w-full cursor-zoom-in">
          <img src={src} alt={t('board.inputImageSeq', { index: index + 1 })} data-image-id={imageId} className="h-full w-full object-cover" />
        </button>
      ) : (
        <div className="h-full w-full animate-pulse bg-fill" />
      )}
      <span className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-scrim px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white backdrop-blur-sm">
        {t('board.inputImageSeq', { index: index + 1 })}
      </span>
      <button
        type="button"
        aria-label={t('board.removeInputImage')}
        title={t('board.removeInputImage')}
        onClick={() => onRemove(imageId)}
        className="absolute top-1 right-1 grid h-5 w-5 place-items-center rounded-full bg-scrim text-white backdrop-blur-sm transition-colors hover:bg-scrim-strong"
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg>
      </button>
    </div>
  )
}

export default function LaneCard({ board, lane, index, queued, laneError, onPreview }: LaneCardProps) {
  const task = useStore((s) => (lane.currentTaskId ? s.tasks.find((item) => item.id === lane.currentTaskId) : undefined))
  const streamPreview = useStore((s) => (lane.currentTaskId ? s.streamPreviews[lane.currentTaskId] : undefined))
  const localOutputIds = task?.status === 'done' ? task.outputImages : []
  const remoteUrls = task?.status === 'done' ? (task.remoteOutputs ?? []).map((item) => item.url) : []
  const remoteFirst = remoteUrls[0]
  const outputSrc = useImageSrc(localOutputIds[0])
  const [remoteFailed, setRemoteFailed] = useState(false)
  const [optimizing, setOptimizing] = useState(false)
  const settings = useStore((s) => s.settings)
  const optimizerEnabled = isPromptOptimizerConfigured(settings)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { setRemoteFailed(false) }, [remoteFirst])

  const phase = getLanePhase(lane, task ? [task] : [], queued ? [lane.id] : [], laneError)
  const hasOwnPrompt = Boolean((lane.prompt ?? '').trim())
  const defaultPrompt = board.defaultPrompt.trim()
  // 只锁定本行自身的进行中状态：其它行正在生成时，本行仍然可以点击生图（会并发执行或排队等槽位）
  const inFlight = phase === 'running' || phase === 'queued'

  const patchLane = (patch: Partial<BoardLane>) => useBoardStore.getState().updateLane(board.id, lane.id, patch)
  const optimize = async () => {
    const source = (lane.prompt ?? '').trim() || defaultPrompt
    if (!source) {
      useStore.getState().showToast(t('promptOptimizer.emptyPrompt'), 'info')
      return
    }
    const profile = getAgentTextApiProfile(settings)
    if (!profile) {
      useStore.getState().showToast(t('promptOptimizer.notConfigured'), 'error')
      return
    }
    setOptimizing(true)
    try {
      const optimized = await optimizePrompt({ targetPrompt: source, settings, profile })
      patchLane({ prompt: optimized })
    } catch (err) {
      useStore.getState().showToast(t('promptOptimizer.failed', { error: err instanceof Error ? err.message : String(err) }), 'error')
    } finally {
      setOptimizing(false)
    }
  }
  const generate = () => { void runBoardLanes(board.id, [lane.id]) }
  const duplicate = () => useBoardStore.getState().duplicateLane(board.id, lane.id)
  const remove = () => useBoardStore.getState().removeLane(board.id, lane.id)

  const openPromptLibrary = () => {
    usePromptLibraryStore.getState().openPicker({
      kind: 'lane',
      boardId: board.id,
      laneId: lane.id,
      laneIndex: index + 1,
    })
  }
  const saveToPromptLibrary = () => {
    const source = (lane.prompt ?? '').trim() || defaultPrompt
    if (!source) {
      useStore.getState().showToast(t('promptLibrary.saveCurrentEmpty'), 'info')
      return
    }
    usePromptLibraryStore.getState().openCreateDraft(source)
  }

  const onAddFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter((file) => file.type.startsWith('image/'))
    e.target.value = ''
    if (!files.length) return
    const existing = lane.inputImageIds
    const room = MAX_INPUT_IMAGES - existing.length
    if (room <= 0) {
      useStore.getState().showToast(t('board.inputImageLimit', { max: MAX_INPUT_IMAGES }), 'info')
      return
    }
    if (files.length > room) {
      useStore.getState().showToast(t('board.inputImageLimit', { max: MAX_INPUT_IMAGES }), 'info')
    }
    try {
      const added: string[] = []
      for (const file of files.slice(0, room)) {
        const image = await createInputImageFromFile(file)
        if (image) added.push(image.id)
      }
      if (!added.length) return
      patchLane({ inputImageIds: [...existing, ...added] })
      useBoardStore.getState().setLaneError(lane.id, null)
    } catch (err) {
      console.warn('添加参考图失败', err)
      useStore.getState().showToast(t('board.importFailed'), 'error')
    }
  }

  const removeInputImage = (imageId: string) => {
    patchLane({ inputImageIds: lane.inputImageIds.filter((id) => id !== imageId) })
    // 被其它行、任务引用或仍存在的会保留，只清理不再被引用的图片
    void deleteUnreferencedImageIds([imageId]).catch((err) => console.warn('清理参考图失败', err))
  }

  const download = () => {
    const base = sanitizeFileNamePart(`${String(index + 1).padStart(2, '0')}_${lane.name}`) || `lane-${index + 1}`
    const showToast = (msg: string, type?: ToastType) => useStore.getState().showToast(msg, type)
    if (localOutputIds.length) {
      void downloadImageIds(localOutputIds, base).then((result) => notifyDownloadResult(result, showToast))
    }
    if (remoteUrls.length) {
      void downloadRemoteImages(remoteUrls, base).then((result) => notifyRemoteDownloadResult(result, showToast))
    }
  }

  const promptPlaceholder = defaultPrompt
    ? t('board.promptPlaceholderWithDefault', { prompt: defaultPrompt })
    : t('board.promptPlaceholder')

  const inputCount = lane.inputImageIds.length
  const shownInputIds = lane.inputImageIds.slice(0, MAX_INPUT_IMAGES)
  const hiddenInputCount = Math.max(0, inputCount - shownInputIds.length)
  const inputCols = inputCount <= 1 ? 1 : inputCount <= 4 ? 2 : 3

  let outputBody: ReactNode
  if (phase === 'done' && task) {
    const caption = `${lane.name} · ${task.apiModel ?? ''}`
    const outputCount = localOutputIds.length + remoteUrls.length
    let media: ReactNode
    if (outputSrc) {
      media = (
        <button type="button" onClick={() => onPreview({ imageId: localOutputIds[0] }, caption)} className="block h-full w-full cursor-zoom-in">
          <img src={outputSrc} alt={t('board.statusDone')} className="h-full w-full object-cover" />
        </button>
      )
    } else if (remoteFirst) {
      // 结果已生成但图片链接未能下载到本地（浏览器下的跨域限制等）：直接展示原图链接，并提供下载/打开原图入口
      media = remoteFailed ? (
        <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center">
          <p className="text-xs leading-relaxed text-fg-secondary">{t('board.remoteImageFailed')}</p>
          <button
            type="button"
            onClick={() => { void openExternal(remoteFirst) }}
            className="rounded-lg border border-line bg-card px-3 py-1 text-xs font-medium text-fg transition-colors hover:bg-fill"
          >
            {t('board.openOriginal')}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => onPreview({ url: remoteFirst }, caption)} className="block h-full w-full cursor-zoom-in">
          <img
            src={remoteFirst}
            alt={t('board.statusDone')}
            referrerPolicy="no-referrer"
            onError={() => setRemoteFailed(true)}
            className="h-full w-full object-cover"
          />
        </button>
      )
    } else {
      media = <div className="flex h-full items-center justify-center text-xs text-fg-muted">{t('board.loadingImage')}</div>
    }
    outputBody = (
      <>
        {media}
        {outputCount > 1 && (
          <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-scrim px-1.5 py-0.5 text-[11px] text-white backdrop-blur-sm">
            +{outputCount - 1}
          </span>
        )}
      </>
    )
  } else if (phase === 'running') {
    outputBody = (
      <div className="relative h-full w-full overflow-hidden bg-fill">
        {streamPreview
          ? <img src={streamPreview} alt="" className="h-full w-full animate-pulse object-cover" />
          : <div className="h-full w-full animate-pulse bg-fill" />}
        <div className="absolute inset-x-3 top-1/2 flex -translate-y-1/2 items-center gap-2 rounded-xl border border-line bg-card/95 px-3 py-2 shadow-sm backdrop-blur">
          <Spinner />
          <div className="min-w-0">
            <div className="text-xs font-medium text-fg">{t('board.statusRunning')}</div>
            <div className="truncate text-[11px] text-fg-muted">{task?.apiModel ?? board.defaults.model ?? ''}</div>
          </div>
        </div>
      </div>
    )
  } else if (phase === 'queued') {
    outputBody = (
      <div className="flex h-full items-center justify-center gap-2 bg-tint-amber/40 text-xs text-tone-amber">
        <Spinner className="h-3.5 w-3.5" />
        {t('board.statusQueued')}
      </div>
    )
  } else if (phase === 'stopped' || phase === 'error') {
    const message = phase === 'stopped'
      ? t('board.stoppedHint')
      : translateMessage((laneError || task?.error || t('board.statusError')).split('\n').filter(Boolean).slice(0, 2).join(' '))
    outputBody = (
      <div className={`flex h-full flex-col items-center justify-center gap-2 px-4 text-center ${phase === 'stopped' ? 'bg-fill' : 'bg-tint-red/40'}`}>
        <p className={`line-clamp-3 text-xs leading-relaxed ${phase === 'stopped' ? 'text-fg-secondary' : 'text-tone-red'}`} title={message}>{message}</p>
        <button
          type="button"
          disabled={inFlight}
          onClick={generate}
          className="rounded-lg border border-line bg-card px-3 py-1 text-xs font-medium text-fg transition-colors hover:bg-fill disabled:cursor-not-allowed disabled:opacity-50"
        >
          {phase === 'stopped' ? t('board.regenerate') : t('board.retry')}
        </button>
      </div>
    )
  } else {
    outputBody = (
      <button
        type="button"
        disabled={inFlight}
        onClick={generate}
        className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-fill/60 text-fg-secondary transition-colors hover:bg-tint-blue/45 hover:text-tone-blue disabled:cursor-not-allowed disabled:opacity-50"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3l1.7 5.1L19 10l-5.3 1.9L12 17l-1.7-5.1L5 10l5.3-1.9z" />
          <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
        </svg>
        <span className="text-xs font-medium">{t('board.generateLane')}</span>
        <span className="text-[11px] text-fg-faint">{task?.apiModel ?? board.defaults.model ?? ''}</span>
      </button>
    )
  }

  const meta = phase === 'done' && task
    ? [task.apiModel ?? board.defaults.model, task.elapsed != null ? `${(task.elapsed / 1000).toFixed(1)}s` : null].filter(Boolean).join(' · ')
    : !hasOwnPrompt && defaultPrompt ? t('board.usingDefaultPrompt') : ''

  return (
    <article data-lane-card-id={lane.id} className={`flex flex-col gap-2 rounded-xl border bg-card p-2.5 shadow-[0_1px_2px_rgb(0_0_0/0.06)] transition-colors ${CARD_PHASE_CLASS[phase]}`}>
      <div className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 rounded-md bg-fill px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-fg-secondary">
          #{String(index + 1).padStart(2, '0')}
        </span>
        <input
          value={lane.name}
          onChange={(e) => patchLane({ name: e.target.value })}
          onBlur={(e) => { if (!e.target.value.trim()) patchLane({ name: t('board.laneDefaultName', { index: index + 1 }) }) }}
          aria-label={t('board.laneName')}
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-[13px] font-semibold text-fg outline-none transition hover:border-line focus:border-focus-line focus:bg-card"
        />
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${PILL_PHASE_CLASS[phase]}`}>
          <span className={`h-1.5 w-1.5 rounded-full bg-current ${phase === 'running' || phase === 'queued' ? 'animate-pulse' : ''}`} />
          {phaseLabel(phase)}
        </span>
        <div className="flex shrink-0 items-center">
          {phase === 'done' && (
            <IconButton label={t('board.regenerate')} onClick={generate} disabled={inFlight}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.9-3" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.9 3" /><path d="M20 20v-4h-4" /></svg>
            </IconButton>
          )}
          <IconButton label={t('board.duplicate')} onClick={duplicate} disabled={inFlight}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
          </IconButton>
          <IconButton label={t('board.delete')} onClick={remove} disabled={inFlight} tone="danger">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16" /><path d="M9 7V5h6v2" /><path d="M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12" /></svg>
          </IconButton>
        </div>
      </div>

      <div className="relative aspect-square overflow-hidden rounded-[10px] border border-line bg-fill">
        {inputCount === 0 ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs font-medium text-fg-secondary transition-colors hover:text-tone-purple"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m21 15-5-5L5 20" /></svg>
            {t('board.pickImage')}
            <span className="text-[11px] font-normal text-fg-faint">{t('board.inputImageHint')}</span>
          </button>
        ) : (
          <>
            <div
              className={`grid h-full w-full content-start ${inputCount === 1 ? 'grid-cols-1' : `gap-1 p-1 ${inputCols === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}`}
            >
              {shownInputIds.map((imageId, k) => (
                <div key={imageId} className="relative">
                  <InputThumb
                    imageId={imageId}
                    index={k}
                    onPreview={(id) => onPreview({ imageId: id }, `${lane.name} · ${t('board.inputImageSeq', { index: k + 1 })}`)}
                    onRemove={removeInputImage}
                  />
                  {k === shownInputIds.length - 1 && hiddenInputCount > 0 && (
                    <span className="pointer-events-none absolute inset-0 grid place-items-center bg-scrim text-sm font-semibold text-white">
                      +{hiddenInputCount}
                    </span>
                  )}
                </div>
              ))}
            </div>
            <span className="pointer-events-none absolute top-1.5 left-1.5 rounded-md bg-scrim px-1.5 py-0.5 text-[11px] text-white backdrop-blur-sm">
              {inputCount > 1 ? t('board.inputImageCount', { count: inputCount }) : t('board.inputImage')}
            </span>
            {inputCount < MAX_INPUT_IMAGES && (
              <button
                type="button"
                aria-label={t('board.addInputImage')}
                title={t('board.addInputImage')}
                onClick={() => fileRef.current?.click()}
                className="absolute right-1.5 bottom-1.5 grid h-7 w-7 place-items-center rounded-full bg-scrim text-white shadow-float backdrop-blur-sm transition-colors hover:bg-scrim-strong"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14" /><path d="M5 12h14" /></svg>
              </button>
            )}
          </>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={onAddFiles} />
      </div>

      <div className="relative">
        <textarea
          value={lane.prompt ?? ''}
          onChange={(e) => patchLane({ prompt: e.target.value })}
          rows={2}
          placeholder={promptPlaceholder}
          aria-label={t('board.promptLabel')}
          spellCheck={false}
          className="block max-h-36 min-h-[64px] w-full resize-y rounded-lg border border-transparent bg-fill px-3 py-2 pb-9 text-[12.5px] leading-relaxed text-fg-body outline-none transition placeholder:text-fg-faint focus:border-focus-line focus:bg-card"
        />
        <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center justify-between gap-1.5">
          <div className="pointer-events-auto flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={openPromptLibrary}
              title={t('promptLibrary.open')}
              className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-line bg-card px-2 text-[11px] font-medium text-fg-secondary shadow-sm backdrop-blur-sm transition-colors hover:border-focus-line hover:text-fg"
            >
              <PromptLibraryIcon className="h-3 w-3" />
              {t('promptLibrary.open')}
            </button>
            <button
              type="button"
              onClick={saveToPromptLibrary}
              aria-label={t('promptLibrary.saveCurrent')}
              title={t('promptLibrary.saveCurrent')}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-line bg-card text-fg-secondary shadow-sm backdrop-blur-sm transition-colors hover:border-focus-line hover:text-fg"
            >
              <BookmarkPlusIcon className="h-3 w-3" />
            </button>
          </div>
          {optimizerEnabled && (
            <button
              type="button"
              disabled={optimizing}
              onClick={() => { void optimize() }}
              title={t('promptOptimizer.button')}
              className="pointer-events-auto inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-line bg-card px-2 text-[11px] font-medium text-fg-secondary shadow-sm backdrop-blur-sm transition-colors hover:border-focus-line hover:text-fg disabled:cursor-not-allowed disabled:opacity-60"
            >
              {optimizing ? <Spinner className="h-3 w-3" /> : (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" />
                  <path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" />
                </svg>
              )}
              {optimizing ? t('promptOptimizer.optimizing') : t('promptOptimizer.button')}
            </button>
          )}
        </div>
      </div>

      <div className="relative aspect-square overflow-hidden rounded-[10px] border border-line bg-card">
        {outputBody}
      </div>

      <div className="flex min-h-[20px] items-center justify-between gap-2 text-[11px] text-fg-muted">
        <span className="truncate">{meta}</span>
        {phase === 'done' && task && (localOutputIds.length > 0 || remoteUrls.length > 0) && (
          <button
            type="button"
            onClick={download}
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-fill hover:text-fg"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11" /><path d="m7 11 5 5 5-5" /><path d="M4 19h16" /></svg>
            {t('board.download')}
          </button>
        )}
      </div>
    </article>
  )
}
