import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { AnnotationRegion, AnnotationKind } from '../features/board/annotationEdit'
import { buildAnnotationEditPrompt, createAnnotationId, isRegionUsable, normalizeRegion } from '../features/board/annotationEdit'
import { applyAnnotatedEditToBoard, applyAnnotatedEditToLaneInput } from '../features/board/boardHistoryActions'
import { useCloseOnEscape } from '../hooks/useCloseOnEscape'
import { usePreventBackgroundScroll } from '../hooks/usePreventBackgroundScroll'
import { canvasToBlob, loadImage } from '../lib/canvasImage'
import { blobToDataUrl } from '../lib/dataUrl'
import { storeImage } from '../lib/db'
import { getLanguage, t, translateError, useLanguage } from '../lib/i18n'
import { cacheImage, ensureImageCached } from '../lib/imageCache'
import { useStore } from '../store'
import type { AnnotationEditorRequest } from '../types'
import { CheckIcon, EDITOR_ICON_BUTTON_CLASS, EditorShell, EditorTopBar, getEditorToolButtonClass } from './editor/EditorControls'
import { TooltipButton } from './TooltipButton'

const DOC_LONG_EDGE = 1400
const ANNOTATION_COLOR = '#e11d48'

interface EditorDraft {
  annotations: AnnotationRegion[]
  globalNote: string
}

const EMPTY_DRAFT: EditorDraft = { annotations: [], globalNote: '' }

interface RegionShape {
  kind: AnnotationKind
  x1: number
  y1: number
  x2: number
  y2: number
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

/** 批注只画框线 / 圆圈 / 箭头与编号，不画文字意见，避免生图模型把文字渲染进成品 */
function drawRegion(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  region: RegionShape,
  number: number,
  lineWidth: number,
  badgeRadius: number,
  draft: boolean,
) {
  const x1 = region.x1 * width
  const y1 = region.y1 * height
  const x2 = region.x2 * width
  const y2 = region.y2 * height
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.setLineDash(draft ? [lineWidth * 2, lineWidth * 2] : [])

  const strokePath = (color: string, width: number) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    if (region.kind === 'rect') {
      ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
    } else if (region.kind === 'ellipse') {
      const rx = Math.max(Math.abs(x2 - x1) / 2, 1)
      const ry = Math.max(Math.abs(y2 - y1) / 2, 1)
      ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, rx, ry, 0, 0, Math.PI * 2)
    } else {
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      const angle = Math.atan2(y2 - y1, x2 - x1)
      const head = Math.max(lineWidth * 4, badgeRadius * 0.7)
      for (const delta of [Math.PI * 0.82, -Math.PI * 0.82]) {
        ctx.moveTo(x2, y2)
        ctx.lineTo(x2 + Math.cos(angle + delta) * head, y2 + Math.sin(angle + delta) * head)
      }
    }
    ctx.stroke()
  }

  // 白色描边垫底，保证在深色或杂乱的画面上也能看清
  strokePath('rgba(255,255,255,0.92)', lineWidth * 2.2)
  strokePath(draft ? 'rgba(225,29,72,0.72)' : ANNOTATION_COLOR, lineWidth)
  ctx.setLineDash([])

  const anchorX = region.kind === 'arrow' ? x1 : Math.min(x1, x2)
  const anchorY = region.kind === 'arrow' ? y1 : Math.min(y1, y2)
  const cx = Math.min(width - badgeRadius, Math.max(badgeRadius, anchorX))
  const cy = Math.min(height - badgeRadius, Math.max(badgeRadius, anchorY))
  ctx.beginPath()
  ctx.arc(cx, cy, badgeRadius, 0, Math.PI * 2)
  ctx.fillStyle = ANNOTATION_COLOR
  ctx.fill()
  ctx.lineWidth = Math.max(1.5, lineWidth * 0.75)
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = `700 ${Math.round(badgeRadius * 1.15)}px ui-sans-serif, -apple-system, "SF Pro Text", "PingFang SC", sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(number), cx, cy + badgeRadius * 0.06)
  ctx.restore()
}

function drawScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  image: HTMLImageElement | null,
  annotations: AnnotationRegion[],
  draft: RegionShape | null,
) {
  ctx.clearRect(0, 0, width, height)
  if (image) ctx.drawImage(image, 0, 0, width, height)
  const unit = Math.min(width, height)
  const lineWidth = Math.max(3, unit * 0.005)
  const badgeRadius = Math.max(14, unit * 0.026)
  annotations.forEach((annotation, index) => {
    drawRegion(ctx, width, height, annotation, index + 1, lineWidth, badgeRadius, false)
  })
  if (draft) drawRegion(ctx, width, height, draft, annotations.length + 1, lineWidth, badgeRadius, true)
}

function CloseIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  )
}

function RectToolIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="5" width="16" height="14" rx="2.5" />
    </svg>
  )
}

function EllipseToolIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="12" cy="12" rx="8" ry="6.5" />
    </svg>
  )
}

function ArrowToolIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 19 19 5M10 5h9v9" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M9 7V5h6v2M7 7l1 12h8l1-12M10 11v5M14 11v5" />
    </svg>
  )
}

const FIELD_CLASS = 'block w-full resize-y rounded-md border border-transparent bg-fill px-2.5 py-1.5 text-[12.5px] leading-relaxed text-fg-body outline-none transition placeholder:text-fg-faint focus:border-focus-line focus:bg-card'

export default function AnnotationEditorModal() {
  const request = useStore((s) => s.annotationEditor)
  if (!request) return null
  const requestKey = request.target === 'taskOutput'
    ? `task-${request.taskId}`
    : `lane-${request.boardId}-${request.laneId}-${request.imageId}`
  return <AnnotationEditor key={requestKey} request={request} />
}

function AnnotationEditor({ request }: { request: AnnotationEditorRequest }) {
  useLanguage()
  const task = useStore((s) => (request.target === 'taskOutput' ? s.tasks.find((item) => item.id === request.taskId) : undefined))
  const setAnnotationEditor = useStore((s) => s.setAnnotationEditor)
  const setConfirmDialog = useStore((s) => s.setConfirmDialog)
  const showToast = useStore((s) => s.showToast)

  const outputs = request.target === 'taskOutput' ? (task?.outputImages ?? []) : [request.imageId]
  const [imageIndex, setImageIndex] = useState(0)
  const currentImageId = outputs[Math.min(imageIndex, Math.max(0, outputs.length - 1))] ?? null

  const [drafts, setDrafts] = useState<Record<number, EditorDraft>>({})
  const draft = drafts[imageIndex] ?? EMPTY_DRAFT
  const annotations = draft.annotations

  const [tool, setTool] = useState<AnnotationKind>('rect')
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [docSize, setDocSize] = useState<{ width: number; height: number } | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draftRegion, setDraftRegion] = useState<RegionShape | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [focusTick, setFocusTick] = useState(0)

  const frameRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gestureRef = useRef<{ pointerId: number; kind: AnnotationKind; start: { x: number; y: number } } | null>(null)
  const pendingFocusRef = useRef<string | null>(null)
  const inputRefs = useRef(new Map<string, HTMLTextAreaElement>())

  const updateDraft = (updater: (current: EditorDraft) => EditorDraft) => {
    setDrafts((prev) => ({ ...prev, [imageIndex]: updater(prev[imageIndex] ?? EMPTY_DRAFT) }))
  }

  // 加载当前输出图
  useEffect(() => {
    let cancelled = false
    setImage(null)
    setDocSize(null)
    setLoadError(null)
    setDraftRegion(null)
    gestureRef.current = null
    setIsLoading(true)
    if (!currentImageId) {
      setIsLoading(false)
      setLoadError(t('annotationEditor.imageUnavailable'))
      return
    }
    ensureImageCached(currentImageId)
      .then((dataUrl) => {
        if (!dataUrl) throw new Error(t('annotationEditor.imageUnavailable'))
        return loadImage(dataUrl)
      })
      .then((loaded) => {
        if (cancelled) return
        const scale = Math.min(1, DOC_LONG_EDGE / Math.max(loaded.naturalWidth, loaded.naturalHeight))
        setImage(loaded)
        setDocSize({
          width: Math.max(1, Math.round(loaded.naturalWidth * scale)),
          height: Math.max(1, Math.round(loaded.naturalHeight * scale)),
        })
        setIsLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setIsLoading(false)
        setLoadError(translateError(err))
      })
    return () => {
      cancelled = true
    }
  }, [currentImageId])

  // 重绘预览画布
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !docSize) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    drawScene(ctx, docSize.width, docSize.height, image, annotations, draftRegion)
  }, [image, docSize, annotations, draftRegion])

  // 新建标注或校验失败后聚焦对应意见输入框
  useEffect(() => {
    const id = pendingFocusRef.current
    if (!id) return
    const element = inputRefs.current.get(id)
    if (!element) return
    pendingFocusRef.current = null
    element.focus()
    element.scrollIntoView({ block: 'nearest' })
  }, [annotations, focusTick])

  const toNormalized = (event: ReactPointerEvent) => {
    const rect = frameRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 }
    return {
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01((event.clientY - rect.top) / rect.height),
    }
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!image || isSubmitting || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = toNormalized(event)
    gestureRef.current = { pointerId: event.pointerId, kind: tool, start: point }
    setDraftRegion({ kind: tool, x1: point.x, y1: point.y, x2: point.x, y2: point.y })
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    const point = toNormalized(event)
    setDraftRegion({ kind: gesture.kind, x1: gesture.start.x, y1: gesture.start.y, x2: point.x, y2: point.y })
  }

  const finishGesture = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const gesture = gestureRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    gestureRef.current = null
    setDraftRegion(null)
    if (event.type !== 'pointerup') return
    const end = toNormalized(event)
    if (!isRegionUsable(gesture.kind, gesture.start.x, gesture.start.y, end.x, end.y)) return
    const region = normalizeRegion(gesture.kind, gesture.start.x, gesture.start.y, end.x, end.y)
    const id = createAnnotationId()
    pendingFocusRef.current = id
    updateDraft((current) => ({
      ...current,
      annotations: [...current.annotations, { id, kind: gesture.kind, ...region, text: '' }],
    }))
  }

  const updateAnnotationText = (id: string, text: string) => {
    updateDraft((current) => ({
      ...current,
      annotations: current.annotations.map((annotation) => (annotation.id === id ? { ...annotation, text } : annotation)),
    }))
  }

  const removeAnnotation = (id: string) => {
    updateDraft((current) => ({
      ...current,
      annotations: current.annotations.filter((annotation) => annotation.id !== id),
    }))
  }

  const switchImage = (index: number) => {
    if (index === imageIndex) return
    setImageIndex(index)
  }

  const hasAnyContent = Object.values(drafts).some((item) => item.annotations.length > 0 || item.globalNote.trim().length > 0)

  const closeNow = () => setAnnotationEditor(null)
  const close = () => {
    if (isSubmitting) return
    if (!hasAnyContent) {
      closeNow()
      return
    }
    setConfirmDialog({
      title: t('annotationEditor.closeTitle'),
      message: t('annotationEditor.discardMessage'),
      confirmText: t('annotationEditor.discard'),
      tone: 'danger',
      action: closeNow,
    })
  }
  useCloseOnEscape(true, close)
  usePreventBackgroundScroll(true)

  const submit = async () => {
    if (!image || isSubmitting) return
    if (request.target === 'taskOutput' && !task) return
    const globalNote = draft.globalNote.trim()
    if (!annotations.length && !globalNote) {
      showToast(t('annotationEditor.needAnnotation'), 'error')
      return
    }
    const empty = annotations.find((annotation) => !annotation.text.trim())
    if (empty) {
      pendingFocusRef.current = empty.id
      setFocusTick((tick) => tick + 1)
      showToast(t('annotationEditor.needTextForRegion', { index: annotations.indexOf(empty) + 1 }), 'error')
      return
    }
    setIsSubmitting(true)
    try {
      const prompt = buildAnnotationEditPrompt({ annotations, globalNote, language: getLanguage() })
      const exportCanvas = document.createElement('canvas')
      exportCanvas.width = image.naturalWidth
      exportCanvas.height = image.naturalHeight
      const ctx = exportCanvas.getContext('2d')
      if (!ctx) throw new Error(t('annotationEditor.saveFailed', { detail: 'Canvas' }))
      drawScene(ctx, exportCanvas.width, exportCanvas.height, image, annotations, null)
      const dataUrl = await blobToDataUrl(await canvasToBlob(exportCanvas, 'image/png'))
      const imageId = await storeImage(dataUrl, 'upload')
      cacheImage(imageId, dataUrl)
      const ok = request.target === 'taskOutput'
        ? (task ? await applyAnnotatedEditToBoard(task, { imageId, prompt }) : false)
        : applyAnnotatedEditToLaneInput({
            boardId: request.boardId,
            laneId: request.laneId,
            imageId: request.imageId,
            nextImageId: imageId,
            prompt,
          })
      if (!ok) setIsSubmitting(false)
    } catch (err) {
      showToast(t('annotationEditor.saveFailed', { detail: translateError(err) }), 'error')
      setIsSubmitting(false)
    }
  }

  const kindLabel = (kind: AnnotationKind) => {
    if (kind === 'ellipse') return t('annotationEditor.kindEllipse')
    if (kind === 'arrow') return t('annotationEditor.kindArrow')
    return t('annotationEditor.kindRect')
  }

  const canDraw = Boolean(image && docSize && !isSubmitting)

  return (
    <EditorShell onBackdropClick={close}>
      <EditorTopBar
        left={
          <TooltipButton tooltip={t('common.close')} className={EDITOR_ICON_BUTTON_CLASS} disabled={isSubmitting} onClick={close}>
            <CloseIcon />
          </TooltipButton>
        }
        center={
          <>
            <TooltipButton
              tooltip={t('annotationEditor.toolRect')}
              className={getEditorToolButtonClass(tool === 'rect')}
              disabled={!canDraw}
              onClick={() => setTool('rect')}
            >
              <RectToolIcon />
            </TooltipButton>
            <TooltipButton
              tooltip={t('annotationEditor.toolEllipse')}
              className={getEditorToolButtonClass(tool === 'ellipse')}
              disabled={!canDraw}
              onClick={() => setTool('ellipse')}
            >
              <EllipseToolIcon />
            </TooltipButton>
            <TooltipButton
              tooltip={t('annotationEditor.toolArrow')}
              className={getEditorToolButtonClass(tool === 'arrow')}
              disabled={!canDraw}
              onClick={() => setTool('arrow')}
            >
              <ArrowToolIcon />
            </TooltipButton>
          </>
        }
        right={
          <button
            type="button"
            className="btn-primary inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[12.5px] font-medium shadow-[0_1px_2px_rgb(0_122_255/0.35)] transition-all disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!image || isSubmitting}
            onClick={() => { void submit() }}
          >
            <CheckIcon />
            {isSubmitting ? t('annotationEditor.submitting') : t('annotationEditor.submit')}
          </button>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col border-t border-line sm:flex-row">
        {/* 画布区域 */}
        <div className="relative min-h-0 flex-1 bg-sunken">
          <div
            className="absolute inset-0 flex items-center justify-center overflow-hidden p-4 sm:p-6"
            style={{ containerType: 'size' }}
            onDragStart={(event) => event.preventDefault()}
          >
            {docSize && image ? (
              <div
                ref={frameRef}
                className="relative max-h-full max-w-full touch-none select-none cursor-crosshair rounded-lg shadow-sm ring-1 ring-edge"
                style={{
                  aspectRatio: `${docSize.width} / ${docSize.height}`,
                  width: `min(100%, 100cqh * ${docSize.width / docSize.height})`,
                }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishGesture}
                onPointerCancel={finishGesture}
                onLostPointerCapture={finishGesture}
              >
                <canvas
                  ref={canvasRef}
                  width={docSize.width}
                  height={docSize.height}
                  className="block h-full w-full rounded-lg"
                />
                {annotations.length === 0 && !draftRegion && (
                  <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/55 px-3 py-1 text-[11.5px] text-white backdrop-blur-sm">
                    {t('annotationEditor.canvasHint')}
                  </div>
                )}
              </div>
            ) : isLoading ? (
              <div className="text-[13px] text-fg-faint">{t('annotationEditor.loading')}</div>
            ) : (
              <div className="max-w-xs px-4 text-center text-[13px] leading-relaxed text-fg-faint">
                {loadError ?? t('annotationEditor.imageUnavailable')}
              </div>
            )}
          </div>
        </div>

        {/* 意见面板 */}
        <aside className="flex w-full flex-none flex-col gap-2.5 overflow-y-auto border-t border-line p-3 sm:w-80 sm:border-l sm:border-t-0">
          {outputs.length > 1 && (
            <div>
              <div className="mb-1.5 text-[11.5px] font-medium text-fg-faint">{t('annotationEditor.outputImageLabel')}</div>
              <div className="flex flex-wrap gap-1.5">
                {outputs.map((id, index) => (
                  <button
                    key={`${id}-${index}`}
                    type="button"
                    disabled={isSubmitting}
                    className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      index === imageIndex
                        ? 'bg-tint-blue text-tone-blue'
                        : 'bg-fill text-fg-secondary hover:bg-fill-hover'
                    }`}
                    onClick={() => switchImage(index)}
                  >
                    {t('annotationEditor.outputImage', { index: index + 1 })}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto">
            {annotations.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line px-3 py-5 text-center text-[12px] leading-relaxed text-fg-faint">
                {t('annotationEditor.emptyHint')}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {annotations.map((annotation, index) => (
                  <div key={annotation.id} className="rounded-lg border border-line bg-card p-2">
                    <div className="mb-1.5 flex items-center gap-1.5">
                      <span
                        className="flex h-5 w-5 flex-none items-center justify-center rounded-full text-[11px] font-bold text-white"
                        style={{ background: ANNOTATION_COLOR }}
                      >
                        {index + 1}
                      </span>
                      <span className="text-[11.5px] font-medium text-fg-secondary">{kindLabel(annotation.kind)}</span>
                      <button
                        type="button"
                        className="ml-auto rounded p-1 text-fg-faint transition hover:bg-fill hover:text-tone-red"
                        aria-label={t('annotationEditor.deleteAnnotation')}
                        onClick={() => removeAnnotation(annotation.id)}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                    <textarea
                      ref={(element) => {
                        if (element) inputRefs.current.set(annotation.id, element)
                        else inputRefs.current.delete(annotation.id)
                      }}
                      data-annotation-input={annotation.id}
                      value={annotation.text}
                      onChange={(event) => updateAnnotationText(annotation.id, event.target.value)}
                      placeholder={t('annotationEditor.regionPlaceholder')}
                      rows={2}
                      className={FIELD_CLASS}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-[11.5px] font-medium text-fg-faint">{t('annotationEditor.globalLabel')}</label>
            <textarea
              value={draft.globalNote}
              onChange={(event) => {
                const globalNote = event.target.value
                updateDraft((current) => ({ ...current, globalNote }))
              }}
              placeholder={t('annotationEditor.globalPlaceholder')}
              rows={2}
              className={FIELD_CLASS}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-fg-faint">{t('annotationEditor.footerHint')}</p>
        </aside>
      </div>
    </EditorShell>
  )
}
