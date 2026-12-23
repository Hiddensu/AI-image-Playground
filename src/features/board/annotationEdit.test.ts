import { describe, expect, it } from 'vitest'
import {
  buildAnnotationEditPrompt,
  describeAnnotationRange,
  isRegionUsable,
  normalizeRegion,
  type AnnotationRegion,
} from './annotationEdit'

function region(overrides: Partial<AnnotationRegion>): AnnotationRegion {
  return { id: 'a1', kind: 'rect', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3, text: '把背景换成纯白', ...overrides }
}

describe('annotationEdit', () => {
  it('normalizes rect/ellipse coordinates and keeps arrow direction', () => {
    expect(normalizeRegion('rect', 0.6, 0.7, 0.2, 0.1)).toEqual({ x1: 0.2, y1: 0.1, x2: 0.6, y2: 0.7 })
    expect(normalizeRegion('ellipse', -0.2, 1.4, 0.5, 0.5)).toEqual({ x1: 0, y1: 0.5, x2: 0.5, y2: 1 })
    expect(normalizeRegion('arrow', 0.8, 0.2, 0.3, 0.6)).toEqual({ x1: 0.8, y1: 0.2, x2: 0.3, y2: 0.6 })
  })

  it('rejects tiny drags but accepts usable regions', () => {
    expect(isRegionUsable('rect', 0.2, 0.2, 0.21, 0.21)).toBe(false)
    expect(isRegionUsable('rect', 0.2, 0.2, 0.25, 0.2)).toBe(false)
    expect(isRegionUsable('rect', 0.2, 0.2, 0.4, 0.3)).toBe(true)
    expect(isRegionUsable('arrow', 0.2, 0.2, 0.21, 0.21)).toBe(false)
    expect(isRegionUsable('arrow', 0.2, 0.2, 0.3, 0.25)).toBe(true)
  })

  it('describes region position and percentage range', () => {
    expect(describeAnnotationRange(region({ x1: 0.05, y1: 0.05, x2: 0.25, y2: 0.25 }), 'zh-CN')).toBe('左上，横向 5%–25%，纵向 5%–25%')
    expect(describeAnnotationRange(region({ x1: 0.4, y1: 0.4, x2: 0.6, y2: 0.6 }), 'en')).toBe('center; horizontal 40%–60%, vertical 40%–60%')
    expect(describeAnnotationRange(region({ x1: 0.7, y1: 0.7, x2: 0.9, y2: 0.9 }), 'zh-CN')).toBe('右下，横向 70%–90%，纵向 70%–90%')
  })

  it('builds a Chinese edit prompt from annotations and global note', () => {
    const prompt = buildAnnotationEditPrompt({
      annotations: [
        region({ id: 'a1', kind: 'rect', x1: 0.1, y1: 0.1, x2: 0.3, y2: 0.3, text: '把背景换成纯白' }),
        region({ id: 'a2', kind: 'arrow', x1: 0.6, y1: 0.7, x2: 0.9, y2: 0.9, text: '去掉右下角水印' }),
        region({ id: 'a3', kind: 'ellipse', text: '   ' }),
      ],
      globalNote: '保持主体不变',
      language: 'zh-CN',
    })
    expect(prompt).toContain('图1 是在原图上标注了需要修改的位置')
    expect(prompt).toContain('1. 区域1（左上，横向 10%–30%，纵向 10%–30%）：把背景换成纯白')
    expect(prompt).toContain('2. 区域2（右下，横向 60%–90%，纵向 70%–90%）：去掉右下角水印')
    expect(prompt).toContain('全局要求：保持主体不变')
    expect(prompt).toContain('未标注的区域请保持与图1一致')
    expect(prompt).not.toContain('区域3')
  })

  it('builds an English prompt and omits the global line when empty', () => {
    const prompt = buildAnnotationEditPrompt({
      annotations: [region({ kind: 'ellipse', x1: 0.35, y1: 0.35, x2: 0.65, y2: 0.65, text: 'remove the logo' })],
      language: 'en',
    })
    expect(prompt).toContain('Edit image 1 according to these instructions:')
    expect(prompt).toContain('1. Region 1 (center; horizontal 35%–65%, vertical 35%–65%): remove the logo')
    expect(prompt).toContain('Do not include any annotation lines, arrows, numbers, or labels in the result.')
    expect(prompt).not.toContain('Global:')
  })
})
