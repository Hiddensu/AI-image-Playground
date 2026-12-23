import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent } from 'react'
import { useStore } from '../../../store/state'
import { createSettingsForApiProfile, getActiveApiProfile, normalizeSettings } from '../../../store/settingsSchema'
import { splitModelList } from '../../../providers/profileConfig'
import { createInputImageFromFile } from '../../../runtime/dataTransfer'
import { downloadImageIds, notifyDownloadResult } from '../../../lib/downloadImages'
import { sanitizeFileNamePart } from '../../../lib/exportFileName'
import { t } from '../../../lib/i18n'
import { DEFAULT_PARAMS } from '../../../types'
import type { TaskParams } from '../../../types'
import { resolveImageSpec } from '../../../domain/image'
import { useBoardStore } from '../boardStore'
import { getLanePhase, resolveBoardProfile, runBoardLanes, stopBoard } from '../boardRunner'
import { exportBoardZip } from '../boardExport'
import { downloadRemoteImages, notifyRemoteDownloadResult } from '../remoteOutput'
import type { BoardPreviewTarget } from '../types'
import { BookmarkPlusIcon, HistoryIcon, PromptLibraryIcon, SettingsIcon } from '../../../components/icons'
import { usePromptLibraryStore } from '../../prompts/promptLibraryStore'
import InputParamsPanel from '../../../components/input/inputParamsPanel'
import SizePickerModal from '../../../components/SizePickerModal'
import LaneCard from './LaneCard'
import { useImageSrc } from './useImageSrc'

const SECONDARY_BTN = 'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 text-[12.5px] font-medium text-fg shadow-[0_1px_1px_rgb(0_0_0/0.04)] transition-colors hover:bg-fill disabled:cursor-not-allowed disabled:opacity-50'

function currentBoardId() {
  const state = useBoardStore.getState()
  return state.activeBoardId ?? state.boards[0]?.id ?? null
}

function ImportIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </svg>
  )
}

export default function BoardWorkspace() {
  const boards = useBoardStore((s) => s.boards)
  const activeBoardId = useBoardStore((s) => s.activeBoardId)
  const loaded = useBoardStore((s) => s.loaded)
  const runtime = useBoardStore((s) => s.runtime)
  const tasks = useStore((s) => s.tasks)
  const settings = useStore((s) => s.settings)
  const importRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState<(BoardPreviewTarget & { caption: string }) | null>(null)
  const [showSizePicker, setShowSizePicker] = useState(false)
  const previewLocalSrc = useImageSrc(preview?.imageId)
  const previewSrc = preview?.url ?? previewLocalSrc

  const board = boards.find((item) => item.id === activeBoardId) ?? boards[0]
  const boardId = board?.id ?? ''

  useEffect(() => {
    void useBoardStore.getState().load()
  }, [])

  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  const modelOptions = useMemo(() => {
    const normalized = normalizeSettings(settings)
    return normalized.profiles.flatMap((profile) => splitModelList(profile.model).map((model) => ({
      value: `${profile.id}::${model}`,
      label: `${profile.name?.trim() || profile.provider} · ${model}`,
      profileId: profile.id,
      model,
    })))
  }, [settings])
  const activeProfile = useMemo(() => getActiveApiProfile(normalizeSettings(settings)), [settings])
  const activeModel = activeProfile.model
  const apiConfigured = Boolean(activeProfile.baseUrl.trim() && activeProfile.apiKey.trim())

  const counts = useMemo(() => {
    const result = { idle: 0, active: 0, done: 0, error: 0 }
    if (!board) return result
    for (const lane of board.lanes) {
      const phase = getLanePhase(lane, tasks, runtime.queuedLaneIds, runtime.laneErrors[lane.id])
      if (phase === 'idle' || phase === 'stopped') result.idle++
      else if (phase === 'queued' || phase === 'running') result.active++
      else if (phase === 'done') result.done++
      else result.error++
    }
    return result
  }, [board, tasks, runtime])

  // 板级生图参数解析：与画廊输入栏同一套能力/选项/禁用原因，只是参数来自 board.params
  const boardSpec = useMemo(() => {
    if (!board) return null
    const normalized = normalizeSettings(settings)
    const profile = resolveBoardProfile(normalized, board)
    const effectiveSettings = createSettingsForApiProfile(normalized, profile)
    const params: TaskParams = { ...DEFAULT_PARAMS, ...board.params, n: 1 }
    const spec = resolveImageSpec(effectiveSettings, profile, params, { inputImageCount: 0, hasMask: false, formatPolicy: 'draft' })
    return { profile, spec }
  }, [settings, board])
  const draftChangesKey = boardSpec ? JSON.stringify(boardSpec.spec.draftChanges) : ''
  useEffect(() => {
    if (!boardId || !draftChangesKey || draftChangesKey === '{}') return
    useBoardStore.getState().setBoardParams(boardId, JSON.parse(draftChangesKey) as Partial<TaskParams>)
  }, [boardId, draftChangesKey])

  const importFiles = async (list: FileList | File[]) => {
    const boardId = currentBoardId()
    if (!boardId) return
    const files = Array.from(list)
      .filter((file) => file.type.startsWith('image/'))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' }))
    if (!files.length) {
      useStore.getState().showToast(t('board.noImageFiles'), 'error')
      return
    }
    let added = 0
    for (const file of files) {
      try {
        const image = await createInputImageFromFile(file)
        if (!image) continue
        if (!useBoardStore.getState().boards.some((item) => item.id === boardId)) break
        useBoardStore.getState().addLane(boardId, { name: file.name.replace(/\.[^.]+$/, ''), inputImageIds: [image.id] })
        added++
      } catch (err) {
        console.warn('导入流水线图片失败', file.name, err)
      }
    }
    if (added > 0) useStore.getState().showToast(t('board.imported', { count: added }), 'success')
    else useStore.getState().showToast(t('board.importFailed'), 'error')
  }

  const onImportChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    e.target.value = ''
    if (files?.length) void importFiles(files)
  }

  const onDragEnter = (e: DragEvent<HTMLElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return
    e.preventDefault()
    dragDepth.current += 1
    setDragging(true)
  }
  const onDragOver = (e: DragEvent<HTMLElement>) => {
    if (Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault()
  }
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }
  const onDrop = (e: DragEvent<HTMLElement>) => {
    if (!e.dataTransfer.files?.length) return
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    void importFiles(e.dataTransfer.files)
  }

  if (!board) {
    return (
      <main data-board-main className="safe-area-x mx-auto max-w-[1680px] pb-24">
        <div className="px-4 py-16 text-center text-sm text-fg-muted">{loaded ? t('board.emptyTitle') : t('common.loading')}</div>
      </main>
    )
  }

  const boardRunning = runtime.runningBoardId === boardId
  const boardBusy = Boolean(runtime.runningBoardId)
  const hasResults = board.lanes.some((lane) => {
    const task = lane.currentTaskId ? tasks.find((item) => item.id === lane.currentTaskId) : undefined
    return task?.status === 'done' && task.outputImages.length > 0
  })
  const modelValue = board.defaults.profileId && board.defaults.model ? `${board.defaults.profileId}::${board.defaults.model}` : ''
  const selectedModelKnown = modelOptions.some((option) => option.value === modelValue)
  const percent = board.lanes.length ? Math.round((counts.done / board.lanes.length) * 100) : 0

  const onModelChange = (e: ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value
    if (!value) {
      useBoardStore.getState().setBoardModel(boardId, null, null)
      return
    }
    const split = value.indexOf('::')
    useBoardStore.getState().setBoardModel(boardId, value.slice(0, split), value.slice(split + 2))
  }

  const onFillAll = () => {
    if (!board.defaultPrompt.trim()) {
      useStore.getState().showToast(t('board.needDefaultPrompt'), 'info')
      return
    }
    const count = useBoardStore.getState().fillAllPrompts(boardId)
    useStore.getState().showToast(t('board.fillAllDone', { count }), 'success')
  }

  const onOpenPromptLibrary = () => {
    usePromptLibraryStore.getState().openPicker({ kind: 'default', boardId })
  }

  const onSaveDefaultToLibrary = () => {
    const text = board.defaultPrompt.trim()
    if (!text) {
      useStore.getState().showToast(t('promptLibrary.saveCurrentEmpty'), 'info')
      return
    }
    usePromptLibraryStore.getState().openCreateDraft(text)
  }

  const onExport = async () => {
    const current = useBoardStore.getState().boards.find((item) => item.id === boardId)
    if (!current) return
    if (!hasResults) {
      useStore.getState().showToast(t('board.exportEmpty'), 'info')
      return
    }
    try {
      const result = await exportBoardZip(current, useStore.getState().tasks)
      if (result.canceled) return
      if (result.failCount > 0) {
        useStore.getState().showToast(t('board.exportPartial', { success: result.successCount, failed: result.failCount }), 'warning')
      } else {
        useStore.getState().showToast(t('board.exported', { count: result.successCount }), 'success')
      }
    } catch (err) {
      console.warn('导出流水线失败', err)
      useStore.getState().showToast(t('board.exportFailed'), 'error')
    }
  }

  const onDownloadPreview = () => {
    if (!preview) return
    const base = sanitizeFileNamePart(preview.caption.split(' · ')[0]) || 'image'
    const showToast = (msg: string, type?: 'info' | 'success' | 'warning' | 'error') => useStore.getState().showToast(msg, type)
    if (preview.imageId) {
      void downloadImageIds([preview.imageId], base).then((result) => notifyDownloadResult(result, showToast))
      return
    }
    if (preview.url) {
      void downloadRemoteImages([preview.url], base).then((result) => notifyRemoteDownloadResult(result, showToast))
    }
  }

  return (
    <main
      data-board-main
      data-board-id={boardId}
      data-no-drag-select
      className="safe-area-x mx-auto max-w-[1680px] pb-24"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-1 pt-4 sm:pt-5">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-fg">
          {board.name}
          <span className="text-[13px] font-normal text-fg-muted">{t('board.laneCount', { count: board.lanes.length })}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-fg-secondary">
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-fg-faint" />{t('board.statIdle')} <b className="font-semibold tabular-nums text-fg">{counts.idle}</b></span>
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-tone-blue" />{t('board.statActive')} <b className="font-semibold tabular-nums text-fg">{counts.active}</b></span>
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-tone-green" />{t('board.statDone')} <b className="font-semibold tabular-nums text-fg">{counts.done}</b></span>
          <span className="inline-flex items-center gap-1.5"><i className="h-1.5 w-1.5 rounded-full bg-tone-red" />{t('board.statFailed')} <b className="font-semibold tabular-nums text-fg">{counts.error}</b></span>
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs tabular-nums text-fg-muted">
          <button
            type="button"
            onClick={() => useStore.getState().setShowSettings(true)}
            title={t('board.apiSettings')}
            className="inline-flex items-center gap-1.5 rounded-[7px] border border-line bg-card px-2.5 py-1 text-xs font-medium text-fg-secondary transition-colors hover:bg-fill hover:text-fg"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${apiConfigured ? 'bg-tone-green' : 'bg-tone-amber'}`} />
            <SettingsIcon className="h-3.5 w-3.5" />
            {t('board.apiSettings')}
          </button>
          <span>{counts.done} / {board.lanes.length}</span>
          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-fill"><span className="block h-full rounded-full bg-tone-green transition-all" style={{ width: `${percent}%` }} /></span>
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-8 items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-muted shadow-[0_1px_1px_rgb(0_0_0/0.04)]">
            <span className="shrink-0">{t('board.model')}</span>
            <select value={selectedModelKnown ? modelValue : ''} onChange={onModelChange} className="max-w-[220px] bg-transparent text-[13px] font-medium text-fg outline-none">
              <option value="">{t('board.followActiveModel', { model: activeModel })}</option>
              {modelOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <div className="flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-muted shadow-[0_1px_1px_rgb(0_0_0/0.04)]">
            <span>{t('board.concurrency')}</span>
            <button
              type="button"
              aria-label={t('board.concurrencyMinus')}
              disabled={boardBusy || board.concurrency <= 1}
              onClick={() => useBoardStore.getState().setConcurrency(boardId, board.concurrency - 1)}
              className="grid h-5 w-5 place-items-center rounded-md border border-line bg-card text-fg-secondary transition-colors hover:bg-fill disabled:opacity-40"
            >−</button>
            <b className="min-w-4 text-center text-[13px] font-semibold tabular-nums text-fg">{board.concurrency}</b>
            <button
              type="button"
              aria-label={t('board.concurrencyPlus')}
              disabled={boardBusy || board.concurrency >= 8}
              onClick={() => useBoardStore.getState().setConcurrency(boardId, board.concurrency + 1)}
              className="grid h-5 w-5 place-items-center rounded-md border border-line bg-card text-fg-secondary transition-colors hover:bg-fill disabled:opacity-40"
            >+</button>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" className={SECONDARY_BTN} onClick={() => useStore.getState().setAppMode('history')}>
              <HistoryIcon className="h-3.5 w-3.5" />
              {t('board.history')}
            </button>
            <button type="button" className={SECONDARY_BTN} onClick={() => importRef.current?.click()}>
              <ImportIcon />
              {t('board.importImages')}
            </button>
            <button type="button" className={SECONDARY_BTN} onClick={() => useBoardStore.getState().addLane(boardId)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
              {t('board.addLane')}
            </button>
            <button type="button" className={SECONDARY_BTN} disabled={!hasResults} onClick={() => { void onExport() }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11" /><path d="m7 11 5 5 5-5" /><path d="M4 19h16" /></svg>
              {t('board.exportAll')}
            </button>
            <button
              type="button"
              disabled={board.lanes.length === 0}
              onClick={() => { void runBoardLanes(boardId) }}
              className="btn-primary inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[12.5px] font-medium shadow-[0_1px_2px_rgb(0_122_255/0.35)] transition-all disabled:cursor-not-allowed disabled:opacity-50"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6z" /></svg>
              {t('board.generateAll')}
            </button>
            {boardRunning && (
              <button
                type="button"
                onClick={() => stopBoard(boardId)}
                className="btn-danger inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[12.5px] font-medium transition-all"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
                {t('board.stop')}
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-[10px] border border-line bg-card py-1.5 pr-1.5 pl-3 focus-within:border-focus-line">
          <span className="shrink-0 rounded-md bg-tint-blue px-1.5 py-0.5 text-[11px] font-semibold text-tone-blue">{t('board.defaultPrompt')}</span>
          <input
            value={board.defaultPrompt}
            onChange={(e) => useBoardStore.getState().setDefaultPrompt(boardId, e.target.value)}
            placeholder={t('board.defaultPromptPlaceholder')}
            aria-label={t('board.defaultPrompt')}
            className="min-w-0 flex-1 bg-transparent py-1 text-[13px] text-fg outline-none placeholder:text-fg-faint"
          />
          <span className="hidden shrink-0 text-xs text-fg-faint xl:inline">{t('board.defaultPromptHint')}</span>
          <button
            type="button"
            onClick={onOpenPromptLibrary}
            title={t('promptLibrary.open')}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-fill"
          >
            <PromptLibraryIcon className="h-3.5 w-3.5" />
            {t('promptLibrary.open')}
          </button>
          <button
            type="button"
            onClick={onSaveDefaultToLibrary}
            aria-label={t('promptLibrary.saveCurrent')}
            title={t('promptLibrary.saveCurrent')}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg border border-line text-fg-secondary transition-colors hover:bg-fill hover:text-fg"
          >
            <BookmarkPlusIcon className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={onFillAll} className="shrink-0 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-fill">
            {t('board.fillAll')}
          </button>
        </div>

        {boardSpec && (
          <div
            role="group"
            aria-label={t('board.generationParams')}
            className={`flex items-center gap-2 rounded-[10px] border border-line bg-card px-2.5 py-1.5 ${boardBusy ? 'pointer-events-none opacity-60' : ''}`}
          >
            <InputParamsPanel
              spec={boardSpec.spec}
              activeProfile={boardSpec.profile}
              modelGroups={[]}
              canSwitchProfile={false}
              onModelChange={() => {}}
              onOpenSettings={() => useStore.getState().setShowSettings(true)}
              autoSizeReason={boardSpec.spec.controls.size.options?.[0]?.disabledReason}
              onOpenSizePicker={() => setShowSizePicker(true)}
              onParamsChange={(patch) => useBoardStore.getState().setBoardParams(boardId, patch)}
              showModelPicker={false}
              showCount={false}
            />
          </div>
        )}
      </div>

      <input ref={importRef} type="file" accept="image/*" multiple hidden onChange={onImportChange} />

      <section className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-label={board.name}>
        {board.lanes.length === 0 && (
          <div className="col-span-full rounded-xl border-[1.5px] border-dashed border-line bg-card/60 px-6 py-12 text-center">
            <b className="block text-sm text-fg">{t('board.emptyTitle')}</b>
            <small className="mt-1 block text-xs text-fg-muted">{t('board.emptyHint')}</small>
          </div>
        )}
        {board.lanes.map((lane, index) => (
          <LaneCard
            key={lane.id}
            board={board}
            lane={lane}
            index={index}
            queued={runtime.queuedLaneIds.includes(lane.id)}
            laneError={runtime.laneErrors[lane.id]}
            onPreview={(target, caption) => setPreview({ ...target, caption })}
          />
        ))}
        <button
          type="button"
          onClick={() => useBoardStore.getState().addLane(boardId)}
          className="flex min-h-[300px] flex-col items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-line bg-card/50 text-fg-secondary transition-colors hover:border-focus-line hover:bg-fill/60 hover:text-fg"
        >
          <span className="grid h-9 w-9 place-items-center rounded-full border border-line bg-card shadow-sm">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          </span>
          <b className="text-[13px] font-semibold">{t('board.addLane')}</b>
          <small className="text-xs text-fg-faint">{t('board.addCardHint')}</small>
        </button>
      </section>

      {showSizePicker && boardSpec && (
        <SizePickerModal
          currentSize={boardSpec.spec.params.size}
          onSelect={(patch) => useBoardStore.getState().setBoardParams(boardId, patch)}
          onClose={() => setShowSizePicker(false)}
          autoDisabledReason={boardSpec.spec.controls.size.options?.[0]?.disabledReason}
          sizePolicy={boardSpec.spec.sizePolicy}
          currentRatio={boardSpec.spec.params.aspect_ratio}
          currentResolution={boardSpec.spec.params.resolution}
          resolveSizeSelection={boardSpec.spec.resolveSizeSelection}
        />
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-backdrop/70 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-focus-line bg-card px-12 py-8 text-tone-blue shadow-float">
            <ImportIcon />
            <b className="text-sm font-semibold">{t('board.dropHint')}</b>
            <small className="text-xs font-normal text-fg-secondary">{t('board.dropHintSub')}</small>
          </div>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-6" role="dialog" aria-modal="true" onClick={() => setPreview(null)}>
          <div className="flex w-full max-w-[min(920px,100%)] flex-col gap-2.5" onClick={(e) => e.stopPropagation()}>
            {previewSrc
              ? <img src={previewSrc} alt={preview.caption} referrerPolicy="no-referrer" className="mx-auto block max-h-[74vh] max-w-full rounded-xl shadow-float" />
              : <div className="mx-auto flex h-64 w-full max-w-md items-center justify-center rounded-xl bg-card text-sm text-fg-muted">{t('board.loadingImage')}</div>}
            <div className="flex items-center gap-3 text-xs text-white/90">
              <span className="min-w-0 flex-1 truncate">{preview.caption}</span>
              <button type="button" onClick={onDownloadPreview} className="rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs text-white transition-colors hover:bg-white/20">{t('board.download')}</button>
              <button type="button" onClick={() => setPreview(null)} className="rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs text-white transition-colors hover:bg-white/20">{t('common.close')}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
