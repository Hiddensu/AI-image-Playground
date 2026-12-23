import type { Language } from '../../types'

export type AnnotationKind = 'rect' | 'ellipse' | 'arrow'

/** 批注坐标均为相对图片宽高的 0~1 归一化值；rect/ellipse 用包围框，arrow 用起点/终点 */
export interface AnnotationRegion {
  id: string
  kind: AnnotationKind
  x1: number
  y1: number
  x2: number
  y2: number
  /** 用户填写的修改意见（提交前不允许为空） */
  text: string
}

let annotationSeq = 0

export function createAnnotationId() {
  annotationSeq += 1
  return `ann-${Date.now().toString(36)}-${annotationSeq}`
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

export function normalizeRegion(kind: AnnotationKind, x1: number, y1: number, x2: number, y2: number) {
  const a = { x: clamp01(x1), y: clamp01(y1) }
  const b = { x: clamp01(x2), y: clamp01(y2) }
  if (kind === 'arrow') return { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
  return {
    x1: Math.min(a.x, b.x),
    y1: Math.min(a.y, b.y),
    x2: Math.max(a.x, b.x),
    y2: Math.max(a.y, b.y),
  }
}

/** 拖拽距离太小视为误触 */
export function isRegionUsable(kind: AnnotationKind, x1: number, y1: number, x2: number, y2: number) {
  const dx = Math.abs(x2 - x1)
  const dy = Math.abs(y2 - y1)
  if (kind === 'arrow') return Math.hypot(dx, dy) >= 0.04
  return Math.max(dx, dy) >= 0.025 && Math.min(dx, dy) >= 0.015
}

type PositionWord = 'topLeft' | 'top' | 'topRight' | 'left' | 'center' | 'right' | 'bottomLeft' | 'bottom' | 'bottomRight'

const POSITION_LABELS: Record<Language, Record<PositionWord, string>> = {
  'zh-CN': {
    topLeft: '左上',
    top: '上方',
    topRight: '右上',
    left: '左侧',
    center: '画面中央',
    right: '右侧',
    bottomLeft: '左下',
    bottom: '下方',
    bottomRight: '右下',
  },
  en: {
    topLeft: 'top left',
    top: 'top center',
    topRight: 'top right',
    left: 'center left',
    center: 'center',
    right: 'center right',
    bottomLeft: 'bottom left',
    bottom: 'bottom center',
    bottomRight: 'bottom right',
  },
}

function describePosition(annotation: AnnotationRegion): PositionWord {
  const cx = (annotation.x1 + annotation.x2) / 2
  const cy = (annotation.y1 + annotation.y2) / 2
  const horizontal = cx < 1 / 3 ? 'Left' : cx < 2 / 3 ? 'Center' : 'Right'
  const vertical = cy < 1 / 3 ? 'top' : cy < 2 / 3 ? 'middle' : 'bottom'
  if (vertical === 'top') return horizontal === 'Left' ? 'topLeft' : horizontal === 'Center' ? 'top' : 'topRight'
  if (vertical === 'bottom') return horizontal === 'Left' ? 'bottomLeft' : horizontal === 'Center' ? 'bottom' : 'bottomRight'
  return horizontal === 'Left' ? 'left' : horizontal === 'Center' ? 'center' : 'right'
}

/** 把归一化坐标转成百分比区间描述，帮助模型定位要改的区域 */
export function describeAnnotationRange(annotation: AnnotationRegion, language: Language) {
  const left = Math.round(Math.min(annotation.x1, annotation.x2) * 100)
  const right = Math.round(Math.max(annotation.x1, annotation.x2) * 100)
  const top = Math.round(Math.min(annotation.y1, annotation.y2) * 100)
  const bottom = Math.round(Math.max(annotation.y1, annotation.y2) * 100)
  const position = POSITION_LABELS[language][describePosition(annotation)]
  if (language === 'en') {
    return `${position}; horizontal ${left}%–${right}%, vertical ${top}%–${bottom}%`
  }
  return `${position}，横向 ${left}%–${right}%，纵向 ${top}%–${bottom}%`
}

export function buildAnnotationEditPrompt(input: {
  annotations: AnnotationRegion[]
  globalNote?: string
  language?: Language
}): string {
  const language = input.language ?? 'zh-CN'
  const globalNote = (input.globalNote ?? '').trim()
  const items = input.annotations
    .map((annotation) => ({ annotation, text: annotation.text.trim() }))
    .filter((item) => item.text.length > 0)

  if (language === 'en') {
    const lines = [
      'Image 1 has red boxes, circles, arrows, and numbers drawn on it to mark the areas that need to be edited. These marks only indicate where to edit and are not part of the final image.',
      '',
      'Edit image 1 according to these instructions:',
      ...items.map((item, index) => `${index + 1}. Region ${index + 1} (${describeAnnotationRange(item.annotation, language)}): ${item.text}`),
    ]
    if (globalNote) {
      lines.push('', `Global: ${globalNote}`)
    }
    lines.push('', 'Keep all unmarked areas identical to image 1. Do not include any annotation lines, arrows, numbers, or labels in the result.')
    return lines.join('\n')
  }

  const lines = [
    '图1 是在原图上标注了需要修改的位置（红色框线、圆圈、箭头和编号只用来标明修改区域，不是最终画面内容）。',
    '',
    '请按以下修改意见编辑图1：',
    ...items.map((item, index) => `${index + 1}. 区域${index + 1}（${describeAnnotationRange(item.annotation, language)}）：${item.text}`),
  ]
  if (globalNote) {
    lines.push('', `全局要求：${globalNote}`)
  }
  lines.push('', '未标注的区域请保持与图1一致，不要在结果中保留任何标注线、箭头、编号或文字标注。')
  return lines.join('\n')
}
